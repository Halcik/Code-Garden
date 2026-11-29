"""Output regex, numeric output and object tests."""
from alembic import op

revision = "0023"
down_revision = "0022"
branch_labels = None
depends_on = None


def upgrade():
    op.drop_constraint("ck_task_tests_type", "task_tests", type_="check")
    op.create_check_constraint("ck_task_tests_type", "task_tests",
        "test_type IN ('INPUT_OUTPUT', 'OUTPUT_CONTAINS', 'OUTPUT_REGEX', 'OUTPUT_NUMBER', 'FUNCTION', 'STRUCTURAL', 'OBJECT')")


def downgrade():
    # Reject downgrade with active new definitions instead of silently changing them.
    op.drop_constraint("ck_task_tests_type", "task_tests", type_="check")
    op.create_check_constraint("ck_task_tests_type", "task_tests",
        "test_type IN ('INPUT_OUTPUT', 'OUTPUT_CONTAINS', 'FUNCTION', 'STRUCTURAL')")
