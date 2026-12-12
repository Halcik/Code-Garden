"""Remove timestamps from task tests and hints.

Downgrade restores columns with the transaction time, not historical values.
"""
from alembic import op
import sqlalchemy as sa

revision = "0025"
down_revision = "0024"
branch_labels = None
depends_on = None


def upgrade():
    for table in ("task_tests", "task_hints"):
        op.drop_column(table, "created_at")
        op.drop_column(table, "updated_at")


def downgrade():
    # Historical dates were discarded by upgrade and cannot be recovered.
    for table in ("task_tests", "task_hints"):
        for column in ("created_at", "updated_at"):
            op.add_column(table, sa.Column(column, sa.DateTime(timezone=True),
                nullable=False, server_default=sa.func.now()))
