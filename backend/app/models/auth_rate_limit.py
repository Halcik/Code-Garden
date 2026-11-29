from datetime import datetime

from sqlalchemy import CheckConstraint, DateTime, Index, Integer, String
from sqlalchemy.dialects.postgresql import ARRAY
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base


class AuthRateLimitBucket(Base):
    __tablename__ = "auth_rate_limit_buckets"
    __table_args__ = (
        CheckConstraint("slot_id >= 0 AND slot_id < 10000", name="ck_auth_rate_limit_slot"),
        CheckConstraint("cardinality(events) <= 100", name="ck_auth_rate_limit_events"),
        Index("ix_auth_rate_limit_expiry", "expires_at", "slot_id"),
    )
    slot_id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=False)
    key_hash: Mapped[str | None] = mapped_column(String(64), unique=True)
    events: Mapped[list[datetime]] = mapped_column(ARRAY(DateTime(timezone=True)))
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
