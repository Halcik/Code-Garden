"""Copy only task definitions and retain attribution across generations."""
from copy import deepcopy

from fastapi import HTTPException
from sqlalchemy import and_, or_, select
from sqlalchemy.orm import Session

from app.models.task import Task, TaskHint, TaskStatus, TaskTest


def copy_task(db: Session, task_id: int, teacher_id: int) -> Task:
    # Child edits and publication changes lock the same parent row.
    source = db.scalar(select(Task).where(Task.id == task_id, or_(Task.author_id == teacher_id,
        and_(Task.status == TaskStatus.PUBLISHED, Task.is_archived.is_(False)))).with_for_update())
    if source is None:
        raise HTTPException(404, "Task unavailable for copying", headers={"Cache-Control": "no-store"})
    suffix = " (kopia)"
    fields = ("description", "instructions", "theory", "starter_code", "topic", "difficulty", "task_type",
              "estimated_time_minutes", "python_version", "time_limit_seconds", "memory_limit_mb")
    copied = Task(**{key: getattr(source, key) for key in fields},
        title=source.title[:200 - len(suffix)] + suffix, author_id=teacher_id,
        status=TaskStatus.DRAFT, is_archived=False, publication_round=0, publication_submitted_at=None,
        source_task_id=source.source_task_id or source.id)
    tests = db.scalars(select(TaskTest).where(TaskTest.task_id == source.id).order_by(TaskTest.position, TaskTest.id))
    copied.tests = [TaskTest(name=t.name, test_type=t.test_type, config=deepcopy(t.config),
        is_hidden=t.is_hidden, position=t.position) for t in tests]
    hints = db.scalars(select(TaskHint).where(TaskHint.task_id == source.id).order_by(TaskHint.position, TaskHint.id))
    copied.hints = [TaskHint(title=h.title, content=h.content, position=h.position) for h in hints]
    db.add(copied)
    db.commit()
    db.refresh(copied)
    return copied
