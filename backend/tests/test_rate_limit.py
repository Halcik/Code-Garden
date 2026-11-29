from concurrent.futures import ProcessPoolExecutor, ThreadPoolExecutor
from datetime import timedelta
from multiprocessing import get_context
from threading import Barrier

import pytest
from fastapi import HTTPException
from sqlalchemy import create_engine, event, func, select, text, update
from sqlalchemy.exc import IntegrityError, SQLAlchemyError
from sqlalchemy.orm import Session

from app.core.rate_limit import AuthRateLimiter
from app.models.auth_rate_limit import AuthRateLimitBucket as Bucket


@pytest.fixture
def storage(db_engine):
    with db_engine.begin() as connection:
        connection.execute(text("UPDATE auth_rate_limit_buckets SET key_hash = NULL, events = '{}', expires_at = 'epoch'"))
    return db_engine


def attempt(limiter, key=("login", "student"), limit=10):
    try:
        limiter.check(key, limit)
        return 200
    except HTTPException as exc:
        assert exc.status_code == 429
        assert 1 <= int(exc.headers["Retry-After"]) <= 60
        return exc.status_code


def process_attempts(url):
    from fastapi.testclient import TestClient
    from app.api import auth
    from app.db.session import get_db
    from app.main import app
    engine = create_engine(url)
    def database():
        with Session(engine) as db:
            yield db
    def wrong_password(*args):
        raise HTTPException(401, "Invalid login or password")
    app.dependency_overrides[get_db] = database
    original = auth.authenticate_user
    auth.authenticate_user = wrong_password
    try:
        with TestClient(app) as client:
            outcomes = [client.post("/auth/login", json={"login": " Student ", "password": "WrongPassword123!"}).status_code for _ in range(6)]
        assert all(status in (401, 429) for status in outcomes)
        return [200 if status == 401 else status for status in outcomes]
    finally:
        auth.authenticate_user = original
        app.dependency_overrides.pop(get_db, None)
        engine.dispose()


def test_sliding_window_and_expiration(storage):
    limiter = AuthRateLimiter(storage)
    limiter.check("account", 2)
    limiter.check("account", 2)
    assert attempt(limiter, "account", 2) == 429
    with Session(storage) as db, db.begin():
        bucket = db.scalar(select(Bucket).where(Bucket.key_hash.is_not(None)))
        now = db.scalar(select(func.clock_timestamp()))
        bucket.events = [now - timedelta(seconds=61), now - timedelta(seconds=30)]
    # A sliding window releases just the old attempt, rather than resetting all attempts.
    limiter.check("account", 2)
    assert attempt(limiter, "account", 2) == 429
    with Session(storage) as db, db.begin():
        bucket = db.scalar(select(Bucket).where(Bucket.key_hash.is_not(None)))
        bucket.events = [now - timedelta(seconds=61)] * 2
        bucket.expires_at = now - timedelta(seconds=1)
    limiter.check("account", 2)
    with Session(storage) as db:
        bucket = db.scalar(select(Bucket).where(Bucket.key_hash.is_not(None)))
        assert len(bucket.events) == 1


def test_capacity_does_not_evict_active_limits_and_reuses_expired_keys(storage):
    limiter = AuthRateLimiter(storage, max_keys=1)
    limiter.check("account", 1)
    assert attempt(limiter, "other-account", 1) == 429
    assert attempt(limiter, "account", 1) == 429
    with Session(storage) as db, db.begin():
        bucket = db.get(Bucket, 0)
        now = db.scalar(select(func.clock_timestamp()))
        bucket.expires_at = now - timedelta(seconds=1)
        bucket.events = [now - timedelta(seconds=61)]
    limiter.check("other-account", 1)
    with Session(storage) as db:
        assert db.scalar(select(func.count()).select_from(Bucket)) == 10000
        assert len(db.get(Bucket, 0).events) == 1


def test_concurrent_first_attempts_share_the_same_budget(storage):
    barrier = Barrier(8)
    def send(_):
        barrier.wait(timeout=10)
        return attempt(AuthRateLimiter(storage), limit=5)
    with ThreadPoolExecutor(max_workers=8) as pool:
        outcomes = list(pool.map(send, range(8)))
    assert sorted(outcomes) == [200] * 5 + [429] * 3
    with Session(storage) as db:
        assert db.scalar(select(func.count()).select_from(Bucket).where(Bucket.key_hash.is_not(None))) == 1


def test_independent_api_processes_and_restarts_share_storage(storage):
    url = storage.url.render_as_string(hide_password=False)
    with ProcessPoolExecutor(max_workers=2, mp_context=get_context("spawn")) as pool:
        results = list(pool.map(process_attempts, [url, url]))
    assert sorted(status for batch in results for status in batch) == [200] * 10 + [429] * 2
    assert attempt(AuthRateLimiter(storage)) == 429


def test_ten_thousand_keys_use_bounded_indexed_reads(storage):
    limiter = AuthRateLimiter(storage)
    limiter.check("hot", 2)
    with storage.begin() as connection:
        connection.execute(text("""UPDATE auth_rate_limit_buckets
            SET key_hash = md5(slot_id::text) || md5('scope' || slot_id::text),
                events = ARRAY[clock_timestamp()], expires_at = clock_timestamp() + interval '60 seconds'
            WHERE key_hash IS NULL"""))
        connection.execute(text("ANALYZE auth_rate_limit_buckets"))
    reads = []
    def capture(conn, cursor, statement, parameters, context, executemany):
        if statement.lstrip().startswith("SELECT"):
            reads.append((statement, cursor.rowcount))
    event.listen(storage, "after_cursor_execute", capture)
    try:
        limiter.check("hot", 2)
        assert attempt(limiter, "hot", 2) == 429
        assert attempt(limiter, "new-key", 2) == 429
    finally:
        event.remove(storage, "after_cursor_execute", capture)
    assert reads and all(0 <= count <= 1 for _, count in reads)
    assert not any("count(" in statement.lower() for statement, _ in reads)
    with Session(storage) as db:
        digest = db.scalar(select(Bucket.key_hash).where(Bucket.slot_id == 0))
        lookup = db.scalar(text("EXPLAIN (FORMAT JSON) SELECT * FROM auth_rate_limit_buckets WHERE key_hash = :digest"), {"digest": digest})
        free = db.scalar(text("""EXPLAIN (FORMAT JSON) SELECT * FROM auth_rate_limit_buckets
            WHERE expires_at <= :now ORDER BY expires_at, slot_id LIMIT 1"""), {"now": db.scalar(select(func.clock_timestamp()))})
        assert "Index Scan" in str(lookup)
        assert "ix_auth_rate_limit_expiry" in str(free)
        assert db.scalar(select(func.max(func.cardinality(Bucket.events)))) == 2


def test_storage_failure_never_falls_back_to_process_memory(storage, monkeypatch):
    def fail(*args):
        raise SQLAlchemyError("storage unavailable")
    monkeypatch.setattr("app.core.rate_limit.Session", fail)
    with pytest.raises(HTTPException) as error:
        AuthRateLimiter(storage).check("account", 1)
    assert error.value.status_code == 503
    assert error.value.headers["Retry-After"] == "5"


def test_database_enforces_storage_bounds(storage):
    with Session(storage) as db:
        with pytest.raises(IntegrityError):
            db.execute(text("INSERT INTO auth_rate_limit_buckets VALUES (10000, NULL, '{}', 'epoch')"))
            db.commit()
        db.rollback()
        with pytest.raises(IntegrityError):
            db.execute(update(Bucket).where(Bucket.slot_id == 0).values(events=[db.scalar(select(func.clock_timestamp()))] * 101))
            db.commit()


def test_routes_limit_before_password_work(client, storage, monkeypatch):
    from app.api import auth
    calls = []
    def reject_login(*args):
        calls.append(args)
        raise HTTPException(401, "Invalid login or password")
    monkeypatch.setattr(auth, "authenticate_user", reject_login)
    data = {"login": " Student ", "password": "WrongPassword123!"}
    for _ in range(10):
        assert client.post("/auth/login", json=data).status_code == 401
    response = client.post("/auth/login", json={**data, "login": "student"})
    assert response.status_code == 429
    assert "retry-after" in response.headers
    assert len(calls) == 10
    # Forwarding headers do not bypass the shared ASGI peer IP budget.
    for i in range(19):
        assert client.post("/auth/login", json={**data, "login": f"user{i}"}, headers={"X-Forwarded-For": str(i)}).status_code == 401
    assert client.post("/auth/register", json=data).status_code == 429


def test_logins_are_limited_across_different_ips(storage):
    limiter = AuthRateLimiter(storage)
    for ip in range(10):
        limiter.check(("ip", str(ip)), 30)
        limiter.check(("login", "same-login"), 10)
    assert attempt(AuthRateLimiter(storage), ("login", "same-login"), 10) == 429
    limiter.check(("login", "other-login"), 10)
