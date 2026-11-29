"""Derive invitation teacher from its group instead of storing a duplicate."""
from alembic import op
import sqlalchemy as sa

revision = "0019"
down_revision = "0018"
branch_labels = None
depends_on = None


def upgrade():
    op.drop_constraint("group_invitations_invited_by_teacher_id_fkey", "group_invitations", type_="foreignkey")
    op.drop_column("group_invitations", "invited_by_teacher_id")


def downgrade():
    # Historical sender identity is no longer stored. Restore the current owner,
    # which is the authoritative teacher under the one-teacher-per-group model.
    op.add_column("group_invitations", sa.Column("invited_by_teacher_id", sa.Integer(), nullable=True))
    op.execute("""UPDATE group_invitations AS invitation
        SET invited_by_teacher_id = student_group.teacher_id
        FROM student_groups AS student_group
        WHERE invitation.group_id = student_group.id""")
    op.alter_column("group_invitations", "invited_by_teacher_id", nullable=False)
    op.create_foreign_key("group_invitations_invited_by_teacher_id_fkey", "group_invitations", "users",
                          ["invited_by_teacher_id"], ["id"], ondelete="RESTRICT")
