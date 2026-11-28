"""Shared admission history and expiring execution slots, never student code."""
from datetime import datetime
from uuid import UUID

from sqlalchemy import CheckConstraint, DateTime, ForeignKey, Index, String, Uuid, func
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base


class ExecutionRequest(Base):
    __tablename__ = "execution_requests"
    __table_args__ = (
        CheckConstraint("operation IN ('run', 'check', 'submissions')", name="ck_execution_requests_operation"),
        Index("ix_execution_requests_user_created", "user_id", "created_at"),
        Index("ix_execution_requests_active_until", "active_until"),
    )
    id: Mapped[UUID] = mapped_column(Uuid, primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    operation: Mapped[str] = mapped_column(String(16))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.clock_timestamp())
    active_until: Mapped[datetime] = mapped_column(DateTime(timezone=True))
