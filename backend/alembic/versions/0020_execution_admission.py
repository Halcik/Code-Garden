"""Shared execution rate limits and bounded concurrent admissions."""
from alembic import op
import sqlalchemy as sa

revision = "0020"
down_revision = "0019"
branch_labels = None
depends_on = None


def upgrade():
    op.create_table("execution_requests",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column("user_id", sa.Integer(), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
        sa.Column("operation", sa.String(16), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.clock_timestamp()),
        sa.Column("active_until", sa.DateTime(timezone=True), nullable=False),
        sa.CheckConstraint("operation IN ('run', 'check', 'submissions')", name="ck_execution_requests_operation"))
    op.create_index("ix_execution_requests_user_created", "execution_requests", ["user_id", "created_at"])
    op.create_index("ix_execution_requests_active_until", "execution_requests", ["active_until"])


def downgrade():
    op.drop_table("execution_requests")
