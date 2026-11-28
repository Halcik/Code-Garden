"""Bounded, shared authentication sliding windows."""
from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision = "0021"
down_revision = "0020"
branch_labels = None
depends_on = None


def upgrade():
    op.create_table("auth_rate_limit_buckets",
        sa.Column("slot_id", sa.Integer(), primary_key=True, autoincrement=False),
        sa.Column("key_hash", sa.String(64), nullable=True, unique=True),
        sa.Column("events", postgresql.ARRAY(sa.DateTime(timezone=True)), nullable=False),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=False),
        sa.CheckConstraint("slot_id >= 0 AND slot_id < 10000", name="ck_auth_rate_limit_slot"),
        sa.CheckConstraint("cardinality(events) <= 100", name="ck_auth_rate_limit_events"))
    op.create_index("ix_auth_rate_limit_expiry", "auth_rate_limit_buckets", ["expires_at", "slot_id"])
    op.execute("""INSERT INTO auth_rate_limit_buckets (slot_id, key_hash, events, expires_at)
        SELECT slot_id, NULL, '{}'::timestamptz[], 'epoch'::timestamptz
        FROM generate_series(0, 9999) AS slot_id""")


def downgrade():
    op.drop_table("auth_rate_limit_buckets")
