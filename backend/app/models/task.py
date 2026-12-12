import enum
from datetime import datetime
from typing import Optional

from sqlalchemy import Boolean, CheckConstraint, DateTime, Enum, ForeignKey, Float, Integer, String, Text, func
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import Base
from app.models.user import User


class TaskDifficulty(str, enum.Enum):
    EASY = "EASY"
    MEDIUM = "MEDIUM"
    HARD = "HARD"


class TaskType(str, enum.Enum):
    STANDARD = "STANDARD"
    FUNCTION = "FUNCTION"
    STRUCTURAL = "STRUCTURAL"


class TaskStatus(str, enum.Enum):
    DRAFT = "DRAFT"
    READY = "READY"
    PENDING_TEACHER_REVIEW = "PENDING_TEACHER_REVIEW"
    CHANGES_REQUESTED_BY_TEACHER = "CHANGES_REQUESTED_BY_TEACHER"
    PENDING_ADMIN_REVIEW = "PENDING_ADMIN_REVIEW"
    CHANGES_REQUESTED_BY_ADMIN = "CHANGES_REQUESTED_BY_ADMIN"
    PUBLISHED = "PUBLISHED"


class Task(Base):
    __tablename__ = "tasks"
    __table_args__ = (
        CheckConstraint("time_limit_seconds > 0 AND time_limit_seconds <= 15", name="ck_tasks_cpu_limit"),
        CheckConstraint("memory_limit_mb > 0 AND memory_limit_mb <= 512", name="ck_tasks_memory_limit"),
        CheckConstraint("estimated_time_minutes > 0", name="ck_tasks_positive_time"),
        CheckConstraint("length(trim(title)) > 0", name="ck_tasks_title"),
        CheckConstraint("length(trim(topic)) > 0", name="ck_tasks_topic"),
        CheckConstraint("source_task_id IS NULL OR source_task_id != id", name="ck_tasks_copy_not_self"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    publication_round: Mapped[int] = mapped_column(Integer, nullable=False, default=0, server_default="0")
    publication_submitted_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True))
    title: Mapped[str] = mapped_column(String(200), nullable=False)
    description: Mapped[str] = mapped_column(Text, nullable=False, default="", server_default="")
    theory: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    instructions: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    starter_code: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    python_version: Mapped[str] = mapped_column(String(20), nullable=False, default="3.13", server_default="3.13")
    time_limit_seconds: Mapped[float] = mapped_column(Float, nullable=False, default=2, server_default="2")
    memory_limit_mb: Mapped[int] = mapped_column(Integer, nullable=False, default=256, server_default="256")
    topic: Mapped[str] = mapped_column(String(100), nullable=False)
    difficulty: Mapped[TaskDifficulty] = mapped_column(Enum(TaskDifficulty, name="task_difficulty"), nullable=False)
    task_type: Mapped[TaskType] = mapped_column(Enum(TaskType, name="task_type"), nullable=False)
    status: Mapped[TaskStatus] = mapped_column(Enum(TaskStatus, name="task_status"), nullable=False,
                                              default=TaskStatus.DRAFT, server_default="DRAFT")
    estimated_time_minutes: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)
    is_archived: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False, server_default="false")
    author_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="RESTRICT"), nullable=False, index=True)
    # Original task, also for copies of copies; its author supplies attribution.
    source_task_id: Mapped[int | None] = mapped_column(ForeignKey("tasks.id", ondelete="RESTRICT"), index=True)
    tests: Mapped[list["TaskTest"]] = relationship(back_populates="task", cascade="all, delete-orphan", order_by="TaskTest.position")
    hints: Mapped[list["TaskHint"]] = relationship(back_populates="task", cascade="all, delete-orphan", order_by="TaskHint.position")
    author: Mapped[User] = relationship(back_populates="tasks")
    source_task: Mapped[Optional["Task"]] = relationship(remote_side=[id], foreign_keys=[source_task_id])
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), nullable=False)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(),
                                               onupdate=func.now(), nullable=False)

    @property
    def source_author_id(self) -> int | None:
        return self.source_task.author_id if self.source_task is not None else None

    @property
    def source_author_login(self) -> str | None:
        return self.source_task.author.login if self.source_task is not None else None


class TaskTest(Base):
    __tablename__ = "task_tests"
    __table_args__ = (
        CheckConstraint("position > 0", name="ck_task_tests_position"),
        CheckConstraint("length(trim(name)) > 0", name="ck_task_tests_name"),
        CheckConstraint("test_type IN ('INPUT_OUTPUT', 'OUTPUT_CONTAINS', 'OUTPUT_REGEX', 'OUTPUT_NUMBER', 'FUNCTION', 'STRUCTURAL', 'OBJECT')", name="ck_task_tests_type"),
    )
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    task_id: Mapped[int] = mapped_column(ForeignKey("tasks.id", ondelete="CASCADE"), index=True)
    name: Mapped[str] = mapped_column(String(200))
    test_type: Mapped[str] = mapped_column(String(20))
    config: Mapped[dict] = mapped_column(JSONB, nullable=False)
    is_hidden: Mapped[bool] = mapped_column(Boolean, default=False, server_default="false")
    position: Mapped[int] = mapped_column(Integer)
    task: Mapped[Task] = relationship(back_populates="tests")


class TaskHint(Base):
    __tablename__ = "task_hints"
    __table_args__ = (
        CheckConstraint("position > 0", name="ck_task_hints_position"),
        CheckConstraint("length(trim(title)) > 0", name="ck_task_hints_title"),
        CheckConstraint("length(trim(content)) > 0", name="ck_task_hints_content"),
    )
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    task_id: Mapped[int] = mapped_column(ForeignKey("tasks.id", ondelete="CASCADE"), index=True)
    title: Mapped[str] = mapped_column(String(200))
    content: Mapped[str] = mapped_column(Text)
    position: Mapped[int] = mapped_column(Integer)
    task: Mapped[Task] = relationship(back_populates="hints")
