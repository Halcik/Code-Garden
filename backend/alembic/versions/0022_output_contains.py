"""Allow literal stdout substring tests."""
from alembic import op

revision = "0022"
down_revision = "0021"
branch_labels = None
depends_on = None


def upgrade():
    op.drop_constraint("ck_task_tests_type", "task_tests", type_="check")
    op.create_check_constraint("ck_task_tests_type", "task_tests",
        "test_type IN ('INPUT_OUTPUT', 'OUTPUT_CONTAINS', 'FUNCTION', 'STRUCTURAL')")


def downgrade():
    # Existing substring definitions must be removed or changed before downgrade;
    # the old constraint rejects them rather than silently changing their meaning.
    op.drop_constraint("ck_task_tests_type", "task_tests", type_="check")
    op.create_check_constraint("ck_task_tests_type", "task_tests",
        "test_type IN ('INPUT_OUTPUT', 'FUNCTION', 'STRUCTURAL')")
