"""PostgreSQL admission gate shared by every API worker using this database."""
from datetime import timedelta
import logging
from math import ceil
from uuid import uuid4

from fastapi import HTTPException
from sqlalchemy import delete, func, select, text, update
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session

from app.models.execution_request import ExecutionRequest

logger = logging.getLogger(__name__)
# Transaction-scoped: serialize admission only, never remote execution.
ADMISSION_LOCK = 684707076501


def reject(detail, retry):
    raise HTTPException(429, detail, headers={"Retry-After": str(max(1, ceil(retry))), "Cache-Control": "no-store"})


class ExecutionLimiter:
    def __init__(self, bind, settings):
        self.bind, self.settings = bind, settings

    def acquire(self, user_id, operation):
        if operation not in {"run", "check", "submissions"}:
            raise ValueError("Unknown execution operation")
        cfg = self.settings
        try:
            with Session(self.bind) as db, db.begin():
                db.execute(text("SET TRANSACTION ISOLATION LEVEL READ COMMITTED"))
                db.execute(text("SET LOCAL statement_timeout = '2s'"))
                if not db.scalar(select(func.pg_try_advisory_xact_lock(ADMISSION_LOCK))):
                    reject("Execution admission is busy. Retry shortly.", 1)
                now = db.scalar(select(func.clock_timestamp()))
                cutoff = now - timedelta(seconds=cfg.execution_window_seconds)
                db.execute(delete(ExecutionRequest).where(ExecutionRequest.created_at <= cutoff,
                    ExecutionRequest.active_until <= now))
                recent = [ExecutionRequest.user_id == user_id, ExecutionRequest.created_at > cutoff]
                count, oldest = db.execute(select(func.count(), func.min(ExecutionRequest.created_at))
                    .where(*recent)).one()
                if count >= cfg.execution_requests_per_window:
                    reject("Execution request rate exceeded.", (oldest - cutoff).total_seconds())
                if operation == "submissions":
                    count, oldest = db.execute(select(func.count(), func.min(ExecutionRequest.created_at))
                        .where(*recent, ExecutionRequest.operation == "submissions")).one()
                    if count >= cfg.execution_submissions_per_window:
                        reject("Submission rate exceeded.", (oldest - cutoff).total_seconds())
                active = ExecutionRequest.active_until > now
                for filters, limit, message in [
                    ([active, ExecutionRequest.user_id == user_id], cfg.execution_user_concurrency,
                     "Another execution is already running for this user."),
                    ([active], cfg.execution_global_concurrency, "Execution capacity is full."),
                ]:
                    count, earliest = db.execute(select(func.count(), func.min(ExecutionRequest.active_until))
                        .where(*filters)).one()
                    if count >= limit:
                        reject(message, min(5, (earliest - now).total_seconds()))
                token = uuid4()
                db.add(ExecutionRequest(id=token, user_id=user_id, operation=operation,
                    created_at=now, active_until=now + timedelta(seconds=cfg.execution_lease_seconds)))
            return token
        except SQLAlchemyError:
            raise HTTPException(503, "Execution admission is unavailable.",
                headers={"Retry-After": "5", "Cache-Control": "no-store"}) from None

    def release(self, token):
        try:
            with Session(self.bind) as db, db.begin():
                db.execute(text("SET LOCAL statement_timeout = '2s'"))
                db.execute(update(ExecutionRequest).where(ExecutionRequest.id == token)
                    .values(active_until=func.clock_timestamp()))
        except SQLAlchemyError:
            # Do not turn a successfully committed submission into a failed reply.
            logger.warning("Execution slot release failed; its lease will expire.")
