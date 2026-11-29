"""The new constraint preserves legacy definitions and supports contains tests."""
from uuid import uuid4

import pytest
from alembic.migration import MigrationContext
from alembic.operations import Operations
from sqlalchemy import text
from sqlalchemy.exc import IntegrityError

from test_assignment_sources_migration import migration


def test_output_contains_constraint_upgrade_and_downgrade(db_engine):
    module = migration("0022_output_contains.py")
    with db_engine.connect() as connection:
        transaction = connection.begin()
        try:
            schema = "contains_migration_" + uuid4().hex
            connection.execute(text(f'CREATE SCHEMA "{schema}"'))
            connection.execute(text(f'SET LOCAL search_path TO "{schema}"'))
            connection.execute(text("CREATE TABLE task_tests (id integer PRIMARY KEY, test_type varchar(20), "
                "CONSTRAINT ck_task_tests_type CHECK (test_type IN ('INPUT_OUTPUT','FUNCTION','STRUCTURAL')))"))
            connection.execute(text("INSERT INTO task_tests VALUES (1,'INPUT_OUTPUT'),(2,'FUNCTION'),(3,'STRUCTURAL')"))
            with Operations.context(MigrationContext.configure(connection)):
                module.upgrade()
                connection.execute(text("INSERT INTO task_tests VALUES (4,'OUTPUT_CONTAINS')"))
                assert connection.execute(text("SELECT count(*) FROM task_tests")).scalar_one() == 4
                with connection.begin_nested() as nested:
                    with pytest.raises(IntegrityError):
                        module.downgrade()
                    nested.rollback()
                connection.execute(text("DELETE FROM task_tests WHERE id=4"))
                module.downgrade()
                assert connection.execute(text("SELECT test_type FROM task_tests ORDER BY id")).scalars().all() == ["INPUT_OUTPUT", "FUNCTION", "STRUCTURAL"]
                with connection.begin_nested() as nested:
                    with pytest.raises(IntegrityError):
                        connection.execute(text("INSERT INTO task_tests VALUES (5,'OUTPUT_CONTAINS')"))
                    nested.rollback()
        finally:
            transaction.rollback()
