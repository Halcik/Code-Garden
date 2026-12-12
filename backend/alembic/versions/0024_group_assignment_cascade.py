"""Revoke group assignments on deletion.

Downgrade restores the schema, but cannot recover deleted historical assignments.
"""
from alembic import op
import sqlalchemy as sa

revision = "0024"
down_revision = "0023"
branch_labels = None
depends_on = None


def upgrade():
    # Prevent concurrent group deletion / assignment writes during the transition.
    op.execute("LOCK TABLE student_groups, task_assignments IN ACCESS EXCLUSIVE MODE")
    op.execute("DELETE FROM task_assignments WHERE group_id IS NULL AND source_group_id IS NOT NULL")
    op.drop_constraint("ck_task_assignments_source_group", "task_assignments", type_="check")
    op.drop_constraint("uq_task_assignments_source", "task_assignments", type_="unique")
    op.drop_constraint("task_assignments_group_id_fkey", "task_assignments", type_="foreignkey")
    op.create_foreign_key("task_assignments_group_id_fkey", "task_assignments", "student_groups",
                          ["group_id"], ["id"], ondelete="CASCADE")
    op.create_unique_constraint("uq_task_assignments_origin", "task_assignments",
        ["task_id", "student_id", "assigned_by_teacher_id", "group_id"], postgresql_nulls_not_distinct=True)
    op.drop_column("task_assignments", "source_group_id")


def downgrade():
    # Data deleted by upgrade or subsequent group deletion is irrecoverable.
    op.execute("LOCK TABLE student_groups, task_assignments IN ACCESS EXCLUSIVE MODE")
    op.add_column("task_assignments", sa.Column("source_group_id", sa.Integer(), nullable=True))
    op.execute("UPDATE task_assignments SET source_group_id = group_id")
    op.drop_constraint("uq_task_assignments_origin", "task_assignments", type_="unique")
    op.drop_constraint("task_assignments_group_id_fkey", "task_assignments", type_="foreignkey")
    op.create_foreign_key("task_assignments_group_id_fkey", "task_assignments", "student_groups",
                          ["group_id"], ["id"], ondelete="SET NULL")
    op.create_unique_constraint("uq_task_assignments_source", "task_assignments",
        ["task_id", "student_id", "assigned_by_teacher_id", "source_group_id"], postgresql_nulls_not_distinct=True)
    op.create_check_constraint("ck_task_assignments_source_group", "task_assignments",
        "(source_group_id IS NULL AND group_id IS NULL) OR "
        "(source_group_id IS NOT NULL AND source_group_id > 0 AND (group_id IS NULL OR group_id = source_group_id))")
