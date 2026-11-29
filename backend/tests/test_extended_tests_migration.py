from uuid import uuid4

import pytest
from alembic.migration import MigrationContext
from alembic.operations import Operations
from sqlalchemy import text
from sqlalchemy.exc import IntegrityError
from test_assignment_sources_migration import migration


def test_extended_type_constraint_upgrade_and_safe_downgrade(db_engine):
    module = migration("0023_extended_tests.py")
    with db_engine.connect() as connection:
        transaction = connection.begin()
        try:
            schema = "extended_tests_" + uuid4().hex
            connection.execute(text(f'CREATE SCHEMA "{schema}"'))
            connection.execute(text(f'SET LOCAL search_path TO "{schema}"'))
            connection.execute(text("CREATE TABLE task_tests (id int PRIMARY KEY, test_type varchar(20), "
                "CONSTRAINT ck_task_tests_type CHECK (test_type IN ('INPUT_OUTPUT','OUTPUT_CONTAINS','FUNCTION','STRUCTURAL')))"))
            connection.execute(text("INSERT INTO task_tests VALUES (1,'INPUT_OUTPUT'),(2,'OUTPUT_CONTAINS'),(3,'FUNCTION'),(4,'STRUCTURAL')"))
            with Operations.context(MigrationContext.configure(connection)):
                module.upgrade()
                connection.execute(text("INSERT INTO task_tests VALUES (5,'OUTPUT_REGEX'),(6,'OUTPUT_NUMBER'),(7,'OBJECT')"))
                assert connection.execute(text("SELECT count(*) FROM task_tests")).scalar_one() == 7
                with connection.begin_nested() as nested:
                    with pytest.raises(IntegrityError):
                        module.downgrade()
                    nested.rollback()
                connection.execute(text("DELETE FROM task_tests WHERE id>4"))
                module.downgrade()
                assert connection.execute(text("SELECT count(*) FROM task_tests")).scalar_one() == 4
                with connection.begin_nested() as nested:
                    with pytest.raises(IntegrityError):
                        connection.execute(text("INSERT INTO task_tests VALUES (5,'OBJECT')"))
                    nested.rollback()
        finally:
            transaction.rollback()
