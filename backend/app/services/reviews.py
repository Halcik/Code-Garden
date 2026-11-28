from sqlalchemy import select
from app.models.review import SubmissionReview
from app.models.solution import Submission
from app.models.user import User, UserRole


def can_view_student_notes(db, teacher_id, student_id):
    # A claimed review on any task grants this teacher's student-level notes.
    return db.scalar(select(Submission.id).join(User, User.id == Submission.student_id).where(
        Submission.reviewer_teacher_id == teacher_id, Submission.student_id == student_id,
        User.role == UserRole.STUDENT).limit(1)) is not None


def public_review(review=None):
    # Deliberately excludes reviewer identity and all private-note data.
    return dict(status=review.decision if review else "PENDING",
                feedback=review.feedback if review else "", reviewed_at=review.reviewed_at if review else None)


def review_map(db, ids):
    if not ids:
        return {}
    return {r.submission_id: r for r in db.scalars(select(SubmissionReview).where(SubmissionReview.submission_id.in_(ids)))}
