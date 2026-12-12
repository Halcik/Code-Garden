"""Definition copying, attribution, authorization and history isolation on PostgreSQL."""
from datetime import datetime, timezone
from uuid import uuid4

import pytest
from sqlalchemy import event, func, select
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.core.security import create_access_token
from app.models.task import Task, TaskHint, TaskStatus, TaskTest
from app.models.task_assignment import TaskAssignment
from app.models.user import AccountStatus, TeacherApproval, User, UserRole


@pytest.fixture(scope="module")
def people(client, db_engine):
    ids = {}
    with Session(db_engine) as db:
        for name in ("owner", "teacher", "other", "student", "admin", "pending", "inactive"):
            role = UserRole.STUDENT if name == "student" else UserRole.ADMIN if name == "admin" else UserRole.TEACHER
            user = User(login="copy_" + name, email=name + "@copy.test", role=role, password_hash="unused",
                status=AccountStatus.INACTIVE if name == "inactive" else AccountStatus.ACTIVE,
                teacher_approval=(TeacherApproval.PENDING if name == "pending" else TeacherApproval.APPROVED) if role == UserRole.TEACHER else None)
            db.add(user); db.flush(); ids[name] = user.id
        db.commit()
    return ids


def login(client, people, who):
    client.cookies.clear()
    if who:
        client.cookies.set(get_settings().cookie_name, create_access_token(people[who]))


@pytest.fixture
def source(db_engine, people):
    with Session(db_engine) as db:
        task = Task(title="Copy " + uuid4().hex, description="## Description\n\n**Important**", instructions="- Solve\n- Print",
            theory="Use `f()`", starter_code="def f():\n    pass\n", topic="Copies", difficulty="HARD", task_type="FUNCTION",
            python_version="3.14", time_limit_seconds=1.5, memory_limit_mb=192, estimated_time_minutes=35,
            author_id=people["owner"], status=TaskStatus.READY, publication_round=4,
            publication_submitted_at=datetime.now(timezone.utc))
        task.tests = [TaskTest(name="Nested", test_type="FUNCTION", config={"function_name": "f", "arguments": [{"nested": [1, 2]}], "expected_result": 3}, is_hidden=False, position=2),
                      TaskTest(name="HIDDEN SECRET", test_type="INPUT_OUTPUT", config={"input_data": "SECRET", "expected_output": "SECRET"}, is_hidden=True, position=7)]
        task.hints = [TaskHint(title="First", content="Think\n    carefully", position=3), TaskHint(title="Second", content="Use a loop", position=8)]
        db.add(task); db.commit()
        return task.id


def definitions(db, task_id):
    tests = db.scalars(select(TaskTest).where(TaskTest.task_id == task_id).order_by(TaskTest.position, TaskTest.id)).all()
    hints = db.scalars(select(TaskHint).where(TaskHint.task_id == task_id).order_by(TaskHint.position, TaskHint.id)).all()
    return ([dict(name=t.name, test_type=t.test_type, config=t.config, is_hidden=t.is_hidden, position=t.position) for t in tests],
            [dict(title=h.title, content=h.content, position=h.position) for h in hints])


@pytest.mark.parametrize("status", list(TaskStatus))
def test_copy_own_task_in_any_state_resets_lifecycle_and_preserves_definitions(client, db_engine, people, source, status):
    with Session(db_engine) as db:
        original = db.get(Task, source); original.status = status; original.is_archived = True; db.commit()
        before = definitions(db, source)
        dates = (original.created_at, original.updated_at)
        expected = {key: getattr(original, key) for key in ("description", "instructions", "theory", "starter_code", "topic", "difficulty", "task_type", "python_version", "time_limit_seconds", "memory_limit_mb", "estimated_time_minutes")}
    login(client, people, "owner")
    response = client.post(f"/teacher/tasks/{source}/copy")
    assert response.status_code == 201, response.text
    copied = response.json()
    assert response.headers["cache-control"] == "no-store"
    assert copied["id"] != source and copied["author_id"] == people["owner"]
    assert copied["status"] == "DRAFT" and copied["is_archived"] is False
    assert copied["publication_round"] == 0 and copied["publication_submitted_at"] is None
    assert copied["source_task_id"] == source and copied["source_author_id"] == people["owner"]
    assert copied["source_author_login"] == "copy_owner"
    assert copied["title"].endswith(" (kopia)")
    assert {key: copied[key] for key in expected} == expected
    with Session(db_engine) as db:
        assert definitions(db, copied["id"]) == before
        assert (db.get(Task, source).created_at, db.get(Task, source).updated_at) == dates
        for model in (TaskTest, TaskHint):
            assert not set(db.scalars(select(model.id).where(model.task_id == source))) & set(db.scalars(select(model.id).where(model.task_id == copied["id"])))


@pytest.mark.parametrize("status", list(TaskStatus))
@pytest.mark.parametrize("archived", [False, True])
def test_foreign_copy_requires_active_publication(client, db_engine, people, source, status, archived):
    with Session(db_engine) as db:
        task = db.get(Task, source); task.status = status; task.is_archived = archived; db.commit()
        before = db.scalar(select(func.count()).select_from(Task))
    login(client, people, "teacher")
    response = client.post(f"/teacher/tasks/{source}/copy")
    allowed = status == TaskStatus.PUBLISHED and not archived
    assert response.status_code == (201 if allowed else 404), response.text
    with Session(db_engine) as db:
        assert db.scalar(select(func.count()).select_from(Task)) == before + int(allowed)
    if allowed:
        assert response.json()["author_id"] == people["teacher"]
        assert response.json()["source_author_id"] == people["owner"]
        assert client.get(f"/teacher/tasks/{response.json()['id']}").status_code == 200


@pytest.mark.parametrize("who,expected", [(None, 401), ("student", 403), ("admin", 403), ("pending", 403), ("inactive", 403)])
def test_copy_rbac(client, people, source, who, expected):
    login(client, people, who)
    assert client.post(f"/teacher/tasks/{source}/copy").status_code == expected


def test_copy_origin_is_server_owned_and_origin_is_checked(client, people, source):
    login(client, people, "owner")
    path = f"/teacher/tasks/{source}/copy"
    assert client.post(path, headers={"Origin": "https://untrusted.example"}).status_code == 403
    assert client.post(path, json={"author_id": people["teacher"], "status": "PUBLISHED"}).status_code == 422
    assert client.post("/teacher/tasks/2147483647/copy").status_code == 404
    copied = client.post(path).json()["id"]
    for fields in ({"source_task_id": None}, {"source_author_id": people["teacher"]}, {"author_id": people["teacher"]}):
        assert client.patch(f"/teacher/tasks/{copied}", json=fields).status_code == 422


def test_repeated_copy_preserves_root_and_definitions_are_independent(client, db_engine, people, source):
    with Session(db_engine) as db:
        db.get(Task, source).status = TaskStatus.PUBLISHED; db.commit()
        original_definitions = definitions(db, source)
    login(client, people, "teacher")
    first = client.post(f"/teacher/tasks/{source}/copy").json()["id"]
    tests = client.get(f"/teacher/tasks/{first}/tests").json()
    hints = client.get(f"/teacher/tasks/{first}/hints").json()
    assert client.patch(f"/teacher/tasks/{first}/tests/{tests[0]['id']}", json={"config": {"function_name": "f", "arguments": [{"nested": [99]}], "expected_result": 7}}).status_code == 200
    assert client.patch(f"/teacher/tasks/{first}/hints/{hints[0]['id']}", json={"content": "Changed hint"}).status_code == 200
    assert client.patch(f"/teacher/tasks/{first}", json={"description": "Changed description"}).status_code == 200
    # Original can later become private; copying one's own derivative stays allowed.
    with Session(db_engine) as db:
        db.get(Task, source).status = TaskStatus.DRAFT; db.commit()
        assert definitions(db, source) == original_definitions
    second = client.post(f"/teacher/tasks/{first}/copy")
    assert second.status_code == 201
    assert second.json()["source_task_id"] == source and second.json()["source_author_id"] == people["owner"]
    assert second.json()["description"] == "Changed description"
    with Session(db_engine) as db:
        assert definitions(db, second.json()["id"]) == definitions(db, first)
        assert definitions(db, source) == original_definitions
    login(client, people, "owner")
    assert client.get(f"/teacher/tasks/{first}").status_code == 404


def test_copy_does_not_transfer_work_assignments_or_review_history(client, db_engine, people, source):
    from app.models.solution import SolutionDraft, Submission, DraftUsedHint, SubmissionUsedHint, SolutionTestResult
    from app.models.review import SubmissionReview
    from app.models.publication import PublicationReview
    with Session(db_engine) as db:
        draft = SolutionDraft(task_id=source, student_id=people["student"], source_code="saved")
        submission = Submission(task_id=source, student_id=people["student"], version=1, source_code="submitted", summary={})
        db.add_all([draft, submission]); db.flush()
        hint_id = db.scalar(select(TaskHint.id).where(TaskHint.task_id == source).limit(1))
        db.add_all([TaskAssignment(task_id=source, student_id=people["student"], assigned_by_teacher_id=people["owner"]),
            DraftUsedHint(draft_id=draft.id, hint_id=hint_id),
            SubmissionUsedHint(submission_id=submission.id, hint_id=hint_id, reveal_order=1, revealed_at=datetime.now(timezone.utc)),
            SolutionTestResult(submission_id=submission.id, number=1, definition={}, student_result={}),
            SubmissionReview(submission_id=submission.id, decision="ACCEPTED", feedback="Good", reviewed_by=people["owner"]),
            PublicationReview(task_id=source, reviewer_id=people["other"], stage="TEACHER", publication_round=4, decision="ACCEPTED", comment="Good")])
        db.commit()
        history = (DraftUsedHint, SubmissionUsedHint, SolutionTestResult, SubmissionReview)
        before = [db.scalar(select(func.count()).select_from(model)) for model in history]
    login(client, people, "owner")
    copied = client.post(f"/teacher/tasks/{source}/copy").json()["id"]
    with Session(db_engine) as db:
        for model in (TaskAssignment, SolutionDraft, Submission, PublicationReview):
            assert db.scalar(select(func.count()).select_from(model).where(model.task_id == copied)) == 0
        assert [db.scalar(select(func.count()).select_from(model)) for model in history] == before
    assert client.patch(f"/teacher/tasks/{copied}", json={"status": "READY"}).status_code == 200
    from app.models.group import StudentGroup
    with Session(db_engine) as db:
        db.add(StudentGroup(name="Copy recipients", teacher_id=people["owner"], students=[db.get(User, people["student"])])); db.commit()
    assert client.post(f"/teacher/tasks/{copied}/assignments", json={"student_id": people["student"]}).status_code == 201
    assert client.post(f"/teacher/tasks/{copied}/publication").status_code == 200


def test_hidden_definitions_remain_teacher_only(client, db_engine, people, source):
    login(client, people, "owner")
    copied = client.post(f"/teacher/tasks/{source}/copy").json()["id"]
    assert client.patch(f"/teacher/tasks/{copied}", json={"status": "READY"}).status_code == 200
    with Session(db_engine) as db:
        db.add(TaskAssignment(task_id=copied, student_id=people["student"], assigned_by_teacher_id=people["owner"])); db.commit()
    login(client, people, "student")
    for path in (f"/student/tasks/{copied}", "/student/tasks?view=assigned"):
        response = client.get(path)
        assert response.status_code == 200 and "HIDDEN SECRET" not in response.text and "SECRET" not in response.text
        assert "source_author_login" not in response.text
    assert client.get(f"/teacher/tasks/{copied}/tests").status_code == 403


def test_copy_rolls_back_on_child_insert_failure(client, db_engine, people, source):
    from app.services.task_copy import copy_task
    with Session(db_engine) as db:
        before = db.scalar(select(func.count()).select_from(Task))
        def fail(mapper, connection, target):
            raise RuntimeError("Injected child insert failure")
        event.listen(TaskTest, "before_insert", fail)
        try:
            with pytest.raises(RuntimeError, match="Injected"):
                copy_task(db, source, people["owner"])
        finally:
            event.remove(TaskTest, "before_insert", fail)
            db.rollback()
        assert db.scalar(select(func.count()).select_from(Task)) == before


def test_copy_with_maximum_title_length_and_no_children(client, db_engine, people, source):
    with Session(db_engine) as db:
        original = db.get(Task, source)
        original.title = "A" * 200; original.theory = None; original.starter_code = None
        original.tests.clear(); original.hints.clear(); db.commit()
    login(client, people, "owner")
    copied = client.post(f"/teacher/tasks/{source}/copy")
    assert copied.status_code == 201 and len(copied.json()["title"]) == 200
    assert copied.json()["theory"] is None and copied.json()["starter_code"] is None
    with Session(db_engine) as db:
        assert definitions(db, copied.json()["id"]) == ([], [])


def test_assignment_management_grant_does_not_allow_copying_private_source(client, db_engine, people, source):
    with Session(db_engine) as db:
        db.add(TaskAssignment(task_id=source, student_id=people["student"], assigned_by_teacher_id=people["teacher"])); db.commit()
    login(client, people, "teacher")
    assert client.get(f"/teacher/tasks/{source}/assignments").status_code == 200
    assert client.post(f"/teacher/tasks/{source}/copy").status_code == 404
