"""Retain the original task for independently editable copies."""
from alembic import op
import sqlalchemy as sa

revision = "0026"
down_revision = "0025"
branch_labels = None
depends_on = None


def upgrade():
    op.add_column("tasks", sa.Column("source_task_id", sa.Integer(), nullable=True))
    op.create_foreign_key("tasks_source_task_id_fkey", "tasks", "tasks", ["source_task_id"], ["id"], ondelete="RESTRICT")
    op.create_index("ix_tasks_source_task_id", "tasks", ["source_task_id"])
    op.create_check_constraint("ck_tasks_copy_not_self", "tasks", "source_task_id IS NULL OR source_task_id != id")


def downgrade():
    op.execute("LOCK TABLE tasks IN ACCESS EXCLUSIVE MODE")
    if op.get_bind().execute(sa.text("SELECT 1 FROM tasks WHERE source_task_id IS NOT NULL LIMIT 1")).first():
        raise RuntimeError("Cannot downgrade: task copies retain original attribution")
    op.drop_constraint("ck_tasks_copy_not_self", "tasks", type_="check")
    op.drop_constraint("tasks_source_task_id_fkey", "tasks", type_="foreignkey")
    op.drop_index("ix_tasks_source_task_id", table_name="tasks")
    op.drop_column("tasks", "source_task_id")
