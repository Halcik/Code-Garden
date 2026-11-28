"""Persistence around the existing checker; never execute student code here."""
from datetime import datetime, timezone
from hashlib import sha256
from fastapi import HTTPException
from sqlalchemy import select, delete
from sqlalchemy.dialects.postgresql import insert
from app.models.solution import SolutionDraft, DraftUsedHint, Submission, SubmissionUsedHint, SolutionTestResult
from app.schemas.solution import DraftWrite
from pydantic import ValidationError
from app.models.review import SubmissionReview
from app.services.reviews import public_review, review_map


def code_hash(source):
    return sha256(source.encode("utf-8")).hexdigest()


def draft_for(db, student_id, task):
    existing = db.scalar(select(SolutionDraft).where(SolutionDraft.student_id == student_id,
                                                    SolutionDraft.task_id == task.id))
    if existing is not None:
        return existing
    try:
        DraftWrite(source_code=task.starter_code or "")
    except ValidationError:
        raise HTTPException(422, "Starter code exceeds the source code limit") from None
    db.execute(insert(SolutionDraft).values(student_id=student_id, task_id=task.id,
        source_code=task.starter_code or "").on_conflict_do_nothing(index_elements=["student_id", "task_id"]))
    db.commit()
    return db.scalar(select(SolutionDraft).where(SolutionDraft.student_id == student_id,
        SolutionDraft.task_id == task.id).execution_options(populate_existing=True))


def locked_draft(db, draft_id):
    return db.scalar(select(SolutionDraft).where(SolutionDraft.id == draft_id).with_for_update()
                     .execution_options(populate_existing=True))


def ensure_current_draft(draft, revision, source):
    if draft.revision != revision or draft.source_code != source:
        raise HTTPException(409, "Draft changed. Save and retry.", headers={"Cache-Control": "no-store"})


def save_code(db, draft, source, revision=None):
    draft = locked_draft(db, draft.id)
    if revision is not None and revision != draft.revision:
        raise HTTPException(409, "Draft changed. Reload before saving.")
    if source != draft.source_code:
        draft.source_code = source
        draft.revision += 1
    db.commit()
    return draft


def used_hints(db, draft_id):
    return list(db.scalars(select(DraftUsedHint).where(DraftUsedHint.draft_id == draft_id)
                          .order_by(DraftUsedHint.revealed_at, DraftUsedHint.id)))


def summary(result):
    return dict(passed_tests=result.passed, failed_tests=result.total-result.passed,
                total_tests=result.total, all_passed=result.all_passed)


def store_results(db, tests, result, **owner):
    for test, output in zip(tests, result.results, strict=True):
        full_result = output.model_dump(mode="json", exclude_none=True)
        student_result = {k: v for k, v in full_result.items() if k != "details" or output.is_public}
        definition = dict(id=test.id, name=test.name, test_type=test.test_type,
                          config=test.config, is_hidden=test.is_hidden, position=test.position)
        # Private execution data stays in the existing immutable JSON snapshot.
        if "submission_id" in owner:
            definition["teacher_result"] = full_result
        db.add(SolutionTestResult(**owner, number=output.number,
                                 definition=definition, student_result=student_result))


def store_check(db, draft, tests, result, source):
    draft.checked_hash = code_hash(source)
    draft.checked_at = datetime.now(timezone.utc)
    draft.check_summary = summary(result)
    db.execute(delete(SolutionTestResult).where(SolutionTestResult.draft_id == draft.id))
    store_results(db, tests, result, draft_id=draft.id)


def public_check(db, draft):
    if draft.check_summary is None:
        return None
    rows = db.scalars(select(SolutionTestResult).where(SolutionTestResult.draft_id == draft.id)
                      .order_by(SolutionTestResult.number))
    return dict(passed=draft.check_summary["passed_tests"], total=draft.check_summary["total_tests"],
                all_passed=draft.check_summary["all_passed"], results=[r.student_result for r in rows])


def public_submission(row, review=None):
    return dict(id=row.id, version=row.version, submitted_at=row.submitted_at,
                reviewer_teacher_id=row.reviewer_teacher_id, is_catalog_submission=row.is_catalog_submission,
                review=public_review(review),
                **{key: value for key, value in row.summary.items() if key != "total_hints"})


def public_draft(db, draft):
    latest = db.scalar(select(Submission).where(Submission.student_id == draft.student_id,
        Submission.task_id == draft.task_id).order_by(Submission.version.desc()).limit(1))
    reviews = review_map(db, [latest.id] if latest else [])
    feedback_row = db.execute(select(Submission.version, SubmissionReview).join(
        SubmissionReview, SubmissionReview.submission_id == Submission.id).where(
        Submission.student_id == draft.student_id, Submission.task_id == draft.task_id,
        SubmissionReview.feedback != "").order_by(Submission.version.desc()).limit(1)).first()
    return dict(id=draft.id, source_code=draft.source_code, revision=draft.revision,
        created_at=draft.created_at, updated_at=draft.updated_at, check_count=draft.check_count,
        checked_at=draft.checked_at, checked_hash=draft.checked_hash,
        check_is_current=draft.checked_hash == code_hash(draft.source_code), last_check=public_check(db, draft),
        used_hints=[dict(hint_id=h.hint_id, revealed_at=h.revealed_at) for h in used_hints(db, draft.id)],
        latest_submission=public_submission(latest, reviews.get(latest.id)) if latest else None,
        latest_feedback=dict(version=feedback_row[0], **public_review(feedback_row[1])) if feedback_row else None)
