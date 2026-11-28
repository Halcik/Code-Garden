import os
import secrets
import subprocess
import sys
from pathlib import Path

import pytest

os.environ.setdefault("JWT_SECRET", secrets.token_urlsafe(48))
os.environ.setdefault("DATABASE_URL", "postgresql+psycopg://unused:unused@localhost/unused")


@pytest.fixture(scope="module")
def db_engine():
    from sqlalchemy import create_engine, text
    from sqlalchemy.engine import make_url

    url = os.environ.get("TEST_DATABASE_URL")
    if not url:
        pytest.skip("Set TEST_DATABASE_URL to a disposable PostgreSQL database ending in _test")
    parsed = make_url(url)
    if not parsed.database or not parsed.database.endswith("_test") or parsed.get_backend_name() != "postgresql":
        pytest.fail("TEST_DATABASE_URL must point to a disposable PostgreSQL database ending in _test")
    subprocess.run([sys.executable, "-m", "alembic", "upgrade", "head"],
                   cwd=Path(__file__).resolve().parents[1],
                   env={**os.environ, "DATABASE_URL": url}, check=True)
    engine = create_engine(url)
    with engine.begin() as connection:
        connection.execute(text("UPDATE auth_rate_limit_buckets SET key_hash = NULL, events = '{}', expires_at = 'epoch'"))
        connection.execute(text("TRUNCATE execution_requests, publication_reviews, task_assignments, group_invitations, group_invitation_codes, group_students, student_groups, teacher_student_notes, submission_reviews, solution_test_results, submission_used_hints, submissions, draft_used_hints, solution_drafts, task_hints, task_tests, tasks, users RESTART IDENTITY"))
    yield engine
    engine.dispose()


@pytest.fixture(scope="module")
def client(db_engine, unrelated_tests_do_not_consume_execution_budgets):
    from fastapi.testclient import TestClient
    from sqlalchemy.orm import Session
    from app.db.session import get_db
    from app.main import app

    def override_db():
        with Session(db_engine) as session:
            yield session

    app.dependency_overrides[get_db] = override_db
    try:
        with TestClient(app) as test_client:
            yield test_client
    finally:
        app.dependency_overrides.pop(get_db, None)


@pytest.fixture(scope="module")
def unrelated_tests_do_not_consume_execution_budgets():
    # Opt in through API client fixtures only: standalone parser tests must not
    # import FastAPI or any of its dependencies. Limiter tests restore the real
    # dependency and exercise PostgreSQL instead of consuming this test budget.
    from app.api.execution_limits import get_execution_limiter
    from app.main import app
    class Unlimited:
        def acquire(self, user_id, operation):
            return None
        def release(self, token):
            pass
    previous = app.dependency_overrides.get(get_execution_limiter)
    app.dependency_overrides[get_execution_limiter] = lambda: Unlimited()
    yield
    if previous is None:
        app.dependency_overrides.pop(get_execution_limiter, None)
    else:
        app.dependency_overrides[get_execution_limiter] = previous
