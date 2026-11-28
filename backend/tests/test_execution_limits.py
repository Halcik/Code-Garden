"""Real PostgreSQL admission tests; independent connections and API processes."""
from concurrent.futures import ProcessPoolExecutor, ThreadPoolExecutor
import asyncio
from datetime import timedelta
from multiprocessing import get_context
from threading import Barrier, Event
from types import SimpleNamespace
from uuid import UUID

import pytest
from fastapi import HTTPException
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, delete, func, select, update
from sqlalchemy.orm import Session
from sqlalchemy.exc import SQLAlchemyError

from app.api.execution_limits import execution_admission, get_execution_limiter
from app.core.config import get_settings
from app.core.security import create_access_token
from app.db.session import get_db
from app.main import app
from app.models.execution_request import ExecutionRequest
from app.models.task_assignment import TaskAssignment
from app.models.user import User, UserRole
from app.services.execution_limits import ADMISSION_LOCK, ExecutionLimiter
from app.services.execution_context import mark_pending_job
from app.services.judge0 import Judge0Error
from test_solution_submissions import work
from test_execution_integration import actors


def process_acquire(url, user_id, policy):
    engine = create_engine(url)
    try:
        token = ExecutionLimiter(engine, SimpleNamespace(**policy)).acquire(user_id, "run")
        return 200, str(token)
    except HTTPException as exc:
        return exc.status_code, exc.headers
    finally:
        engine.dispose()


@pytest.fixture
def policy(client, db_engine, monkeypatch):
    cfg = get_settings().model_copy(update={"execution_requests_per_window": 100,
        "execution_submissions_per_window": 20})
    previous = app.dependency_overrides.pop(get_execution_limiter, None)
    monkeypatch.setattr("app.api.execution_limits.get_settings", lambda: cfg)
    with Session(db_engine) as db:
        db.execute(delete(ExecutionRequest)); db.commit()
    yield cfg
    with Session(db_engine) as db:
        db.execute(delete(ExecutionRequest)); db.commit()
    if previous is not None:
        app.dependency_overrides[get_execution_limiter] = previous


def assert_throttled(response):
    assert response.status_code == 429, response.text
    assert 1 <= int(response.headers["retry-after"]) <= 60
    assert response.headers["cache-control"] == "no-store"


def payload(client, path, operation):
    draft = client.get(path + "/draft").json()
    if operation == "run":
        return {"source_code": draft["source_code"]}
    if operation == "check":
        return {"source_code": draft["source_code"], "revision": draft["revision"]}
    return {"revision": draft["revision"]}


@pytest.mark.parametrize("operation", ["run", "check", "submissions"])
def test_each_endpoint_limits_before_judge0_and_before_draft_mutation(client, work, policy, operation):
    path, _, runner = work
    policy.execution_requests_per_window = policy.execution_submissions_per_window = 2
    body = payload(client, path, operation)
    for _ in range(2):
        response = client.post(path + "/" + operation, json=body)
        assert response.status_code == (201 if operation == "submissions" else 200), response.text
    calls = runner.run_code.await_count
    draft = client.get(path + "/draft").json()
    rejected = client.post(path + "/" + operation, json=body, headers={"Origin": get_settings().cors_origins[0]})
    assert_throttled(rejected)
    assert "retry-after" in rejected.headers["access-control-expose-headers"].lower()
    assert runner.run_code.await_count == calls
    assert client.get(path + "/draft").json() == draft


def test_shared_rate_window_and_stricter_submission_budget(client, work, policy):
    path, _, runner = work
    policy.execution_requests_per_window = 3
    policy.execution_submissions_per_window = 1
    assert client.post(path + "/submissions", json=payload(client, path, "submissions")).status_code == 201
    assert_throttled(client.post(path + "/submissions", json=payload(client, path, "submissions")))
    assert client.post(path + "/run", json=payload(client, path, "run")).status_code == 200
    assert client.post(path + "/check", json=payload(client, path, "check")).status_code == 200
    calls = runner.run_code.await_count
    assert_throttled(client.post(path + "/run", json=payload(client, path, "run")))
    assert runner.run_code.await_count == calls


@pytest.mark.parametrize("operation", ["run", "check", "submissions"])
@pytest.mark.parametrize("scope", ["user", "global"])
def test_inflight_request_blocks_parallel_admissions(client, work, actors, db_engine, policy, operation, scope):
    path, task_id, runner = work
    body = payload(client, path, operation)
    policy.execution_global_concurrency = 1
    blocked_user = actors["STUDENT"]
    if scope == "global":
        with Session(db_engine) as db:
            other = User(login=f"limited_{task_id}", role=UserRole.STUDENT, password_hash="unused")
            db.add(other); db.flush(); blocked_user = other.id
            db.add(TaskAssignment(task_id=task_id, student_id=other.id, assigned_by_teacher_id=actors["TEACHER"]))
            db.commit()
    entered, release = Event(), Event()
    async def run(**kwargs):
        entered.set()
        assert release.wait(10)
        return {"status": "completed", "stdout": "ok"}
    runner.run_code.side_effect = run
    def execute():
        with TestClient(app) as sender:
            sender.cookies.set(get_settings().cookie_name, create_access_token(actors["STUDENT"]))
            return sender.post(path + "/" + operation, json=body)
    with ThreadPoolExecutor(max_workers=1) as pool:
        pending = pool.submit(execute)
        try:
            assert entered.wait(10)
            with TestClient(app) as blocked:
                blocked.cookies.set(get_settings().cookie_name, create_access_token(blocked_user))
                calls = runner.run_code.await_count
                for endpoint in ("run", "check", "submissions"):
                    result = blocked.post(path + "/" + endpoint, json=payload(blocked, path, endpoint))
                    assert_throttled(result)
                    assert ("this user" if scope == "user" else "capacity") in result.json()["detail"]
                assert runner.run_code.await_count == calls
        finally:
            release.set()
        assert pending.result(timeout=10).status_code == (201 if operation == "submissions" else 200)
    runner.run_code.side_effect = None
    assert client.post(path + "/run", json=body if operation == "run" else payload(client, path, "run")).status_code == 200


def test_window_expiry_cleanup_and_retry_after_use_database_time(db_engine, actors, policy):
    policy.execution_requests_per_window = 1
    first = ExecutionLimiter(db_engine, policy)
    second = ExecutionLimiter(db_engine, policy)
    token = first.acquire(actors["STUDENT"], "run")
    first.release(token)
    with pytest.raises(HTTPException) as rejected:
        second.acquire(actors["STUDENT"], "check")
    assert rejected.value.status_code == 429
    assert 1 <= int(rejected.value.headers["Retry-After"]) <= policy.execution_window_seconds
    with Session(db_engine) as db:
        db.execute(update(ExecutionRequest).values(created_at=func.clock_timestamp() - timedelta(seconds=61)))
        db.commit()
    second.acquire(actors["STUDENT"], "check")
    with Session(db_engine) as db:
        assert db.scalar(select(func.count()).select_from(ExecutionRequest)) == 1


def test_global_capacity_under_parallel_load_with_independent_connections(db_engine, actors, policy):
    with Session(db_engine) as db:
        users = [User(login=f"load_{i}", role=UserRole.STUDENT, password_hash="unused") for i in range(16)]
        db.add_all(users); db.flush(); ids = [user.id for user in users]; db.commit()
    first = ExecutionLimiter(db_engine, policy)
    first.acquire(actors["STUDENT"], "run")
    barrier = Barrier(len(ids))
    def attempt(user_id):
        # A separate engine/pool models workers with no shared Python state.
        engine = create_engine(db_engine.url)
        try:
            barrier.wait(timeout=10)
            ExecutionLimiter(engine, policy).acquire(user_id, "check")
            return 200
        except HTTPException as exc:
            return exc.status_code
        finally:
            engine.dispose()
    with ThreadPoolExecutor(max_workers=len(ids)) as pool:
        statuses = list(pool.map(attempt, ids))
    assert statuses.count(200) == 1 and statuses.count(429) == 15
    with Session(db_engine) as db:
        assert db.scalar(select(func.count()).select_from(ExecutionRequest).where(
            ExecutionRequest.active_until > func.clock_timestamp())) == policy.execution_global_concurrency


def test_budget_is_shared_across_real_processes(db_engine, actors, policy):
    limiter = ExecutionLimiter(db_engine, policy)
    token = limiter.acquire(actors["STUDENT"], "run")
    config = {key: value for key, value in policy.model_dump().items() if key.startswith("execution_")}
    url = db_engine.url.render_as_string(hide_password=False)
    with ProcessPoolExecutor(max_workers=1, mp_context=get_context("spawn")) as pool:
        status, headers = pool.submit(process_acquire, url, actors["STUDENT"], config).result(timeout=30)
        assert status == 429 and int(headers["Retry-After"]) > 0
        limiter.release(token)
        status, token = pool.submit(process_acquire, url, actors["STUDENT"], config).result(timeout=30)
        assert status == 200
        limiter.release(UUID(token))


def test_technical_failure_retains_slot_until_lease_expiry(client, work, db_engine, policy):
    path, _, runner = work
    async def timeout(**kwargs):
        mark_pending_job(True)
        raise Judge0Error(504, "timeout")
    runner.run_code.side_effect = timeout
    assert client.post(path + "/run", json=payload(client, path, "run")).status_code == 504
    runner.run_code.side_effect = None
    assert_throttled(client.post(path + "/run", json=payload(client, path, "run")))
    with Session(db_engine) as db:
        db.execute(update(ExecutionRequest).values(active_until=func.clock_timestamp() - timedelta(seconds=1)))
        db.commit()
    assert client.post(path + "/run", json=payload(client, path, "run")).status_code == 200


def test_validation_error_does_not_leak_concurrency_slot(client, work, policy):
    path, _, runner = work
    assert client.post(path + "/run", json={"source_code": "x", "tests": []}).status_code == 422
    runner.run_code.assert_not_called()
    assert client.post(path + "/run", json=payload(client, path, "run")).status_code == 200


def test_failure_before_judge0_submission_does_not_reserve_capacity(client, work, policy):
    path, _, runner = work
    runner.run_code.side_effect = Judge0Error(503, "Unconfigured language")
    assert client.post(path + "/run", json=payload(client, path, "run")).status_code == 503
    runner.run_code.side_effect = None
    assert client.post(path + "/run", json=payload(client, path, "run")).status_code == 200


def test_admission_lock_contention_rejects_without_waiting(db_engine, actors, policy):
    with db_engine.begin() as connection:
        connection.execute(select(func.pg_advisory_xact_lock(ADMISSION_LOCK)))
        with pytest.raises(HTTPException) as rejected:
            ExecutionLimiter(db_engine, policy).acquire(actors["STUDENT"], "run")
        assert rejected.value.status_code == 429 and rejected.value.headers["Retry-After"] == "1"


def test_unavailable_shared_store_fails_closed_before_judge0(client, work, db_engine, policy):
    path, _, runner = work
    # Simulates a worker missing the limiter migration: no fallback to memory.
    wrong_schema = create_engine(db_engine.url, connect_args={"options": "-csearch_path=missing_execution_store"})
    app.dependency_overrides[get_execution_limiter] = lambda: ExecutionLimiter(wrong_schema, policy)
    try:
        response = client.post(path + "/run", json=payload(client, path, "run"))
        assert response.status_code == 503 and response.headers["retry-after"] == "5"
        runner.run_code.assert_not_called()
    finally:
        wrong_schema.dispose()


@pytest.mark.parametrize("pending_job", [False, True])
def test_cancelled_request_releases_only_when_no_remote_job_is_pending(db_engine, actors, policy, pending_job):
    limiter = ExecutionLimiter(db_engine, policy)
    async def cancel_request():
        with Session(db_engine) as db:
            scope = execution_admission("run")(user=SimpleNamespace(id=actors["STUDENT"]), limiter=limiter, db=db)
            await anext(scope)
            mark_pending_job(pending_job)
            with pytest.raises(asyncio.CancelledError):
                await scope.athrow(asyncio.CancelledError())
    asyncio.run(cancel_request())
    if pending_job:
        with pytest.raises(HTTPException) as rejected:
            limiter.acquire(actors["STUDENT"], "check")
        assert rejected.value.status_code == 429
    else:
        limiter.acquire(actors["STUDENT"], "check")


def test_api_admission_and_release_work_with_a_single_pooled_connection(client, work, db_engine, policy):
    path, _, _ = work
    body = payload(client, path, "run")
    single = create_engine(db_engine.url, pool_size=1, max_overflow=0, pool_timeout=.2)
    previous = app.dependency_overrides[get_db]
    def one_connection():
        with Session(single) as db:
            yield db
    app.dependency_overrides[get_db] = one_connection
    try:
        for _ in range(2):
            response = client.post(path + "/run", json=body)
            assert response.status_code == 200, response.text
    finally:
        app.dependency_overrides[get_db] = previous
        single.dispose()


@pytest.mark.parametrize("failure_at", [1, 2])
def test_read_cleanup_failure_fails_closed_or_preserves_completed_reply(client, work, db_engine, policy, failure_at):
    path, _, runner = work
    body = payload(client, path, "run")
    previous = app.dependency_overrides[get_db]
    class FailingCleanup(Session):
        cleanups = 0
        def rollback(self):
            self.cleanups += 1
            if self.cleanups == failure_at:
                raise SQLAlchemyError("simulated connection failure")
            return super().rollback()
    def failing_db():
        with FailingCleanup(db_engine) as db:
            yield db
    app.dependency_overrides[get_db] = failing_db
    try:
        result = client.post(path + "/run", json=body)
        assert result.status_code == (503 if failure_at == 1 else 200), result.text
        if failure_at == 1:
            runner.run_code.assert_not_called()
            assert result.headers["retry-after"] == "5"
        else:
            runner.run_code.assert_awaited_once()
    finally:
        app.dependency_overrides[get_db] = previous
