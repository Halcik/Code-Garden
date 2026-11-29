from datetime import timedelta
from hashlib import sha256
import json
from math import ceil

from fastapi import Depends, HTTPException, Request
from sqlalchemy import func, select, text
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session

from app.db.session import get_db
from app.models.auth_rate_limit import AuthRateLimitBucket


def reject(retry):
    raise HTTPException(429, "Too many requests", headers={"Retry-After": str(max(1, ceil(retry))),
                                                         "Cache-Control": "no-store"})


class AuthRateLimiter:
    """Shared sliding windows in a fixed PostgreSQL pool of at most 10,000 keys."""

    def __init__(self, bind, window=60, max_keys=10000):
        if not 1 <= max_keys <= 10000 or window <= 0:
            raise ValueError("Invalid authentication limiter capacity or window")
        self.bind, self.window, self.max_keys = bind, window, max_keys

    def check(self, key, limit):
        if not 1 <= limit <= 100:
            raise ValueError("Authentication limits must be between 1 and 100")
        # Store no raw login/IP. Include the scope in the digest.
        digest = sha256(json.dumps(key, separators=(",", ":")).encode()).hexdigest()
        lock_id = int.from_bytes(bytes.fromhex(digest[:16]), "big", signed=True)
        try:
            with Session(self.bind) as db, db.begin():
                db.execute(text("SET TRANSACTION ISOLATION LEVEL READ COMMITTED"))
                db.execute(text("SET LOCAL statement_timeout = '2s'"))
                db.execute(text("SET LOCAL lock_timeout = '1s'"))
                # Serialize the same key across processes, including first allocation.
                db.execute(select(func.pg_advisory_xact_lock(lock_id)))
                now = db.scalar(select(func.clock_timestamp()))
                bucket = db.scalar(select(AuthRateLimitBucket).where(AuthRateLimitBucket.key_hash == digest)
                                   .with_for_update())
                if bucket is None:
                    free = select(AuthRateLimitBucket).where(AuthRateLimitBucket.expires_at <= now)
                    if self.max_keys < 10000:
                        free = free.where(AuthRateLimitBucket.slot_id < self.max_keys)
                    bucket = db.scalar(free.order_by(AuthRateLimitBucket.expires_at, AuthRateLimitBucket.slot_id)
                                       .limit(1).with_for_update(skip_locked=True))
                    if bucket is None:
                        earliest = select(AuthRateLimitBucket.expires_at)
                        if self.max_keys < 10000:
                            earliest = earliest.where(AuthRateLimitBucket.slot_id < self.max_keys)
                        expiry = db.scalar(earliest.order_by(AuthRateLimitBucket.expires_at, AuthRateLimitBucket.slot_id).limit(1))
                        reject((expiry - now).total_seconds() if expiry else self.window)
                    # Reuse expired keys without evicting an active limit.
                    bucket.key_hash, bucket.events = digest, []
                cutoff = now - timedelta(seconds=self.window)
                events = [event for event in bucket.events if event > cutoff]
                if len(events) >= limit:
                    reject((events[0] - cutoff).total_seconds())
                bucket.events = [*events, now]
                bucket.expires_at = now + timedelta(seconds=self.window)
        except SQLAlchemyError:
            # A storage outage must never silently remove authentication protection.
            raise HTTPException(503, "Authentication rate limiter is unavailable.",
                headers={"Retry-After": "5", "Cache-Control": "no-store"}) from None


def get_auth_limiter(db: Session = Depends(get_db)):
    return AuthRateLimiter(db.get_bind())


def check_auth_ip(request: Request, limiter=Depends(get_auth_limiter)):
    # Do not trust client-supplied forwarding headers.
    ip = request.client.host if request.client else "unknown"
    limiter.check(("ip", ip), 30)


def check_login_attempt(login: str, limiter):
    limiter.check(("login", login), 10)
