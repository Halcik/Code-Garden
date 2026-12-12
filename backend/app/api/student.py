from typing import Literal
from copy import deepcopy
from types import SimpleNamespace

from fastapi import APIRouter, Depends, HTTPException, Query, Response
from sqlalchemy import select, func
from sqlalchemy.orm import Session, load_only

from app.api.dependencies import check_origin, require_role, get_current_user
from app.api.execution_limits import execution_admission
from app.db.session import get_db
from app.core.config import get_settings
from app.schemas.execution import RunRequest, RunResponse
from app.services.judge0 import Judge0Service, Judge0Error
from app.models.task_assignment import TaskAssignment
from app.models.task import Task, TaskDifficulty, TaskHint, TaskStatus, TaskType, TaskTest
from app.schemas.solution_check import CheckRequest, CheckResponse
from app.services.solution_check import check_solution
from app.models.user import UserRole, User
from app.models.solution import SolutionDraft, DraftUsedHint, Submission, SubmissionUsedHint, SolutionTestResult
from app.services.reviews import review_map
from app.schemas.solution import DraftWrite, SubmitRequest
from app.services import solutions
from sqlalchemy.dialects.postgresql import insert
from pydantic import ValidationError
from app.schemas.task import StudentTaskDetail, StudentTaskList
from app.schemas.task_hint import StudentHintResponse, StudentHintSummary
from app.services.task_catalog import task_filters, task_page
from app.services.student_task_access import STUDENT_AVAILABLE_STATUSES, TASK_UNDER_REVISION

router = APIRouter(prefix="/student", tags=["student tasks"],
                   dependencies=[Depends(require_role(UserRole.STUDENT))])


def visible_student_tasks(student_id: int | None = None):
    filters = [Task.status == TaskStatus.PUBLISHED, Task.is_archived.is_(False)]
    if student_id is None:
        return filters
    assigned = select(TaskAssignment.id).where(
        TaskAssignment.task_id == Task.id, TaskAssignment.student_id == student_id).exists()
    return [Task.is_archived.is_(False), Task.status != TaskStatus.DRAFT, assigned]


@router.get("/submissions")
def student_submission_history(response: Response, limit: int = Query(24, ge=1, le=100),
        offset: int = Query(0, ge=0), db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    # History is an ownership grant only. It never calls draft_for or grants work access.
    response.headers["Cache-Control"] = "no-store"
    rows = db.execute(select(Submission, Task.title).join(Task).options(load_only(
        Submission.id, Submission.task_id, Submission.version, Submission.submitted_at,
        Submission.summary, Submission.reviewer_teacher_id, Submission.is_catalog_submission))
        .where(Submission.student_id == user.id)
        .order_by(Submission.submitted_at.desc(), Submission.id.desc()).limit(limit).offset(offset)).all()
    reviews = review_map(db, [row.id for row, _ in rows])
    return dict(items=[dict(**solutions.public_submission(row, reviews.get(row.id)),
                           task_id=row.task_id, title=title) for row, title in rows],
                total=db.scalar(select(func.count()).select_from(Submission).where(Submission.student_id == user.id)),
                limit=limit, offset=offset)


@router.get("/submissions/{submission_id}")
def student_submission_detail(submission_id: int, response: Response,
        db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    response.headers["Cache-Control"] = "no-store"
    row = db.scalar(select(Submission).where(Submission.id == submission_id, Submission.student_id == user.id))
    if row is None:
        raise HTTPException(404, "Submission not found")
    reviews = review_map(db, [row.id])
    results = db.scalars(select(SolutionTestResult).where(SolutionTestResult.submission_id == row.id)
        .order_by(SolutionTestResult.number)).all()
    hints = db.scalars(select(SubmissionUsedHint).where(SubmissionUsedHint.submission_id == row.id)
        .order_by(SubmissionUsedHint.reveal_order)).all()
    return dict(**solutions.public_submission(row, reviews.get(row.id)), task_id=row.task_id,
        source_code=row.source_code, test_results=[r.student_result for r in results],
        used_hints=[dict(hint_id=h.hint_id, reveal_order=h.reveal_order, revealed_at=h.revealed_at) for h in hints])


@router.get("/tasks", response_model=StudentTaskList)
def list_student_tasks(
    response: Response,
    user: User = Depends(get_current_user),
    view: Literal["assigned", "catalog"] = "assigned",
    progress_status: Literal["NOT_STARTED", "IN_PROGRESS", "COMPLETED"] | None = None,
    overdue: bool = False,
    search: str | None = Query(None, max_length=200),
    topic: str | None = Query(None, max_length=100),
    difficulty: TaskDifficulty | None = None,
    task_type: TaskType | None = None,
    sort_by: Literal["created_at", "updated_at", "title"] = "created_at",
    sort_order: Literal["asc", "desc"] = "desc",
    limit: int = Query(24, ge=1, le=100),
    offset: int = Query(0, ge=0),
    db: Session = Depends(get_db),
):
    response.headers["Cache-Control"] = "no-store"
    content_filters = task_filters(search=search, topic=topic, difficulty=difficulty, task_type=task_type)
    assignment_filters = [*visible_student_tasks(user.id), *content_filters]
    filters = assignment_filters if view == "assigned" else [*visible_student_tasks(), *content_filters]
    return task_page(db, filters, sort_by=sort_by, sort_order=sort_order, limit=limit, offset=offset,
                     student_id=user.id, progress_status=progress_status,
                     overdue=overdue, assignment_deadlines=view == "assigned",
                     overdue_count_filters=assignment_filters)


@router.get("/tasks/{task_id}", response_model=StudentTaskDetail)
def get_student_task(task_id: int, response: Response, db: Session = Depends(get_db),
                     user: User = Depends(get_current_user)):
    return available_student_task(db, task_id, response, user.id)


def available_student_task(db: Session, task_id: int, response: Response, student_id: int):
    response.headers["Cache-Control"] = "no-store"
    # Published catalogue tasks may be practised without a teacher assignment.
    # Drafts, submissions and revealed hints remain scoped to the current user.
    assigned = select(TaskAssignment.id).where(TaskAssignment.task_id == Task.id,
        TaskAssignment.student_id == student_id).exists()
    # Serialize short reads/writes with teacher edits and publication transitions.
    # populate_existing matters when rechecking after Judge0 in the same session.
    task = db.scalar(select(Task).where(Task.id == task_id, Task.is_archived.is_(False),
        Task.status != TaskStatus.DRAFT, (Task.status == TaskStatus.PUBLISHED) | assigned)
        .with_for_update(read=True).execution_options(populate_existing=True))
    if task is None:
        raise HTTPException(404, "Task not found", headers={"Cache-Control": "no-store"})
    if task.status not in STUDENT_AVAILABLE_STATUSES:
        raise HTTPException(409, detail={"code": TASK_UNDER_REVISION}, headers={"Cache-Control": "no-store"})
    return task


def recheck_execution_task(db, task_id, response, student_id, task_state):
    task = available_student_task(db, task_id, response, student_id)
    if (task.updated_at, task.publication_round) != task_state:
        raise HTTPException(409, detail={"code": "task_changed"}, headers={"Cache-Control": "no-store"})


@router.get("/tasks/{task_id}/hints", response_model=StudentHintSummary)
def student_hint_summary(task_id: int, response: Response, db: Session = Depends(get_db),
                         user: User = Depends(get_current_user)):
    available_student_task(db, task_id, response, user.id)
    hints = list(db.scalars(select(TaskHint).where(TaskHint.task_id == task_id).order_by(TaskHint.position, TaskHint.id)))
    used = set(db.scalars(select(DraftUsedHint.hint_id).join(SolutionDraft).where(
        SolutionDraft.student_id == user.id, SolutionDraft.task_id == task_id)))
    return dict(total=len(hints), revealed=[dict(number=n, title=h.title, content=h.content)
        for n, h in enumerate(hints, 1) if h.id in used])


@router.get("/tasks/{task_id}/hints/{number}", response_model=StudentHintResponse)
def get_student_hint(task_id: int, number: int, response: Response, db: Session = Depends(get_db),
                     user: User = Depends(get_current_user)):
    available_student_task(db, task_id, response, user.id)
    if number < 1:
        raise HTTPException(404, "Hint not found", headers={"Cache-Control": "no-store"})
    # Select one hint by its ordinal in the teacher's current order (positions can have gaps).
    hint = db.scalar(select(TaskHint).where(TaskHint.task_id == task_id)
                     .order_by(TaskHint.position, TaskHint.id).offset(number - 1).limit(1))
    if hint is None:
        raise HTTPException(404, "Hint not found", headers={"Cache-Control": "no-store"})
    # Reading must never bypass explicit reveal or create usage as a GET side effect.
    used = db.scalar(select(DraftUsedHint.id).join(SolutionDraft).where(
        SolutionDraft.student_id == user.id, SolutionDraft.task_id == task_id,
        DraftUsedHint.hint_id == hint.id))
    if used is None:
        raise HTTPException(404, "Hint not found", headers={"Cache-Control": "no-store"})
    return {"number": number, "title": hint.title, "content": hint.content}


def get_judge0_service():
    return Judge0Service(get_settings())


def captured_runtime(task):
    return SimpleNamespace(**{key: getattr(task, key) for key in
        ("python_version", "time_limit_seconds", "memory_limit_mb")})


def captured_tests(db, task_id):
    # Copy definitions before releasing the transaction: teacher edits cannot
    # change the definitions midway through a check or its historical snapshot.
    return [SimpleNamespace(**{key: deepcopy(getattr(t, key)) for key in
        ("id", "name", "test_type", "config", "is_hidden", "position")})
        for t in db.scalars(select(TaskTest).where(TaskTest.task_id == task_id)
                          .order_by(TaskTest.position, TaskTest.id))]


@router.get("/tasks/{task_id}/draft")
def get_draft(task_id: int, response: Response, db: Session = Depends(get_db),
              user: User = Depends(get_current_user)):
    task = available_student_task(db, task_id, response, user.id)
    return solutions.public_draft(db, solutions.draft_for(db, user.id, task))


@router.put("/tasks/{task_id}/draft", dependencies=[Depends(check_origin)])
def put_draft(task_id: int, payload: DraftWrite, response: Response, db: Session = Depends(get_db),
              user: User = Depends(get_current_user)):
    task = available_student_task(db, task_id, response, user.id)
    draft = solutions.draft_for(db, user.id, task)
    draft = solutions.save_code(db, draft, payload.source_code, payload.revision)
    return solutions.public_draft(db, draft)


@router.post("/tasks/{task_id}/hints/{number}/reveal", response_model=StudentHintResponse,
             dependencies=[Depends(check_origin)])
def reveal_hint(task_id: int, number: int, response: Response, db: Session = Depends(get_db),
                user: User = Depends(get_current_user)):
    task = available_student_task(db, task_id, response, user.id)
    hint = db.scalar(select(TaskHint).where(TaskHint.task_id == task_id)
        .order_by(TaskHint.position, TaskHint.id).offset(max(0, number - 1)).limit(1))
    if number < 1 or hint is None:
        raise HTTPException(404, "Hint not found")
    draft = solutions.draft_for(db, user.id, task)
    db.execute(insert(DraftUsedHint).values(draft_id=draft.id, hint_id=hint.id)
        .on_conflict_do_nothing(index_elements=["draft_id", "hint_id"]))
    db.commit()
    return dict(number=number, title=hint.title, content=hint.content)


@router.get("/tasks/{task_id}/revealed-hints")
def revealed_hints(task_id: int, response: Response, db: Session = Depends(get_db),
                   user: User = Depends(get_current_user)):
    task = available_student_task(db, task_id, response, user.id)
    draft = solutions.draft_for(db, user.id, task)
    used = {h.hint_id for h in solutions.used_hints(db, draft.id)}
    hints = db.scalars(select(TaskHint).where(TaskHint.task_id == task_id).order_by(TaskHint.position, TaskHint.id))
    return [dict(number=n, title=h.title, content=h.content) for n, h in enumerate(hints, 1) if h.id in used]


@router.post("/tasks/{task_id}/check", response_model=CheckResponse, response_model_exclude_none=True,
             dependencies=[Depends(check_origin), Depends(execution_admission("check"))])
async def check_student_solution(task_id: int, payload: CheckRequest, response: Response,
        db: Session = Depends(get_db), service: Judge0Service = Depends(get_judge0_service),
        user: User = Depends(get_current_user)):
    task = available_student_task(db, task_id, response, user.id)
    task_state, student_id = (task.updated_at, task.publication_round), user.id
    tests = captured_tests(db, task_id)
    runtime = captured_runtime(task)
    draft = solutions.draft_for(db, user.id, task)
    if payload.revision is None:
        # Legacy contract: save the supplied code first, then check that revision.
        draft = solutions.save_code(db, draft, payload.source_code)
    draft = solutions.locked_draft(db, draft.id)
    revision = draft.revision if payload.revision is None else payload.revision
    solutions.ensure_current_draft(draft, revision, payload.source_code)
    # Count each check attempt; completion only replaces the newest check.
    draft.check_count += 1
    check_number, draft_id = draft.check_count, draft.id
    db.commit()
    try:
        result = await check_solution(runtime, tests, payload.source_code, service)
    except Judge0Error as exc:
        raise HTTPException(exc.status_code, exc.message, headers={"Cache-Control": "no-store"}) from None
    try:
        recheck_execution_task(db, task_id, response, student_id, task_state)
        draft = solutions.locked_draft(db, draft_id)
        solutions.ensure_current_draft(draft, revision, payload.source_code)
        if draft.check_count == check_number:
            solutions.store_check(db, draft, tests, result, payload.source_code)
        db.commit()
    except Exception:
        db.rollback()
        raise
    return result


@router.post("/tasks/{task_id}/submissions", status_code=201,
             dependencies=[Depends(check_origin), Depends(execution_admission("submissions"))])
async def submit_solution(task_id: int, payload: SubmitRequest, response: Response,
        db: Session = Depends(get_db), service: Judge0Service = Depends(get_judge0_service),
        user: User = Depends(get_current_user)):
    task = available_student_task(db, task_id, response, user.id)
    task_state = (task.updated_at, task.publication_round)
    tests = captured_tests(db, task_id)
    runtime = captured_runtime(task)
    draft = solutions.draft_for(db, user.id, task)
    if payload.revision != draft.revision:
        raise HTTPException(409, "Draft changed. Save and retry.")
    source, draft_id, student_id = draft.source_code, draft.id, user.id
    next_version = draft.next_version
    check_number = draft.check_count
    try:
        CheckRequest(source_code=source)
    except ValidationError:
        raise HTTPException(422, "Source code must contain between 1 byte and 100 KB") from None
    hints = [dict(hint_id=h.hint_id, revealed_at=h.revealed_at, reveal_order=n)
             for n, h in enumerate(solutions.used_hints(db, draft_id), 1)]
    total_hints = len(list(db.scalars(select(TaskHint.id).where(TaskHint.task_id == task_id))))
    # Do not keep a row lock or database transaction open during remote execution.
    db.commit()
    try:
        result = await check_solution(runtime, tests, source, service, include_hidden_details=True)
    except Judge0Error as exc:
        raise HTTPException(exc.status_code, exc.message, headers={"Cache-Control": "no-store"}) from None
    try:
        recheck_execution_task(db, task_id, response, student_id, task_state)
        draft = solutions.locked_draft(db, draft_id)
        solutions.ensure_current_draft(draft, payload.revision, source)
        if draft.next_version != next_version:
            raise HTTPException(409, "Another submission was saved. Refresh before submitting again.")
        assigned = db.scalar(select(TaskAssignment.id).where(TaskAssignment.student_id == student_id,
            TaskAssignment.task_id == task_id).limit(1)) is not None
        submission = Submission(student_id=student_id, task_id=task_id, version=draft.next_version,
                                reviewer_teacher_id=draft.reviewer_teacher_id, is_catalog_submission=not assigned,
                                source_code=source, summary={**solutions.summary(result), "total_hints": total_hints})
        draft.next_version += 1
        draft.check_count += 1
        db.add(submission)
        db.flush()
        for hint in hints:
            db.add(SubmissionUsedHint(submission_id=submission.id, **hint))
        solutions.store_results(db, tests, result, submission_id=submission.id)
        if draft.check_count == check_number + 1:
            solutions.store_check(db, draft, tests, result, source)
        db.commit()
    except Exception:
        db.rollback()
        raise
    return dict(submission=solutions.public_submission(submission), draft=solutions.public_draft(db, draft))


@router.post("/tasks/{task_id}/run", response_model=RunResponse,
             dependencies=[Depends(check_origin), Depends(execution_admission("run"))])
async def run_student_code(task_id: int, payload: RunRequest, response: Response,
                           db: Session = Depends(get_db), service: Judge0Service = Depends(get_judge0_service),
                           user: User = Depends(get_current_user)):
    task = available_student_task(db, task_id, response, user.id)
    task_state, student_id = (task.updated_at, task.publication_round), user.id
    runtime = captured_runtime(task)
    db.commit()
    try:
        result = await service.run_code(source_code=payload.source_code, stdin=payload.stdin,
                                      python_version=runtime.python_version, time_limit_seconds=runtime.time_limit_seconds,
                                      memory_limit_mb=runtime.memory_limit_mb)
        recheck_execution_task(db, task_id, response, student_id, task_state)
        return result
    except Judge0Error as exc:
        raise HTTPException(exc.status_code, exc.message, headers={"Cache-Control": "no-store"}) from None
