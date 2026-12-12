"""Attribution upgrade preserves existing tasks and downgrade protects copy origins."""
from uuid import uuid4

import pytest
from alembic.migration import MigrationContext
from alembic.operations import Operations
from sqlalchemy import inspect, text
from sqlalchemy.exc import IntegrityError

from test_assignment_sources_migration import migration


def test_task_copy_origin_upgrade_constraints_and_safe_downgrade(db_engine):
    module = migration("0026_task_copy_origin.py")
    with db_engine.connect() as connection:
        transaction = connection.begin()
        try:
            schema = "copy_origin_" + uuid4().hex
            connection.execute(text(f'CREATE SCHEMA "{schema}"'))
            connection.execute(text(f'SET LOCAL search_path TO "{schema}"'))
            connection.execute(text("CREATE TABLE users (id integer PRIMARY KEY)"))
            connection.execute(text("INSERT INTO users VALUES (1), (2)"))
            connection.execute(text("CREATE TABLE tasks (id integer PRIMARY KEY, title text, author_id integer REFERENCES users(id), "
                "status text, created_at timestamptz NOT NULL DEFAULT '2000-01-01', updated_at timestamptz NOT NULL DEFAULT '2001-01-01')"))
            connection.execute(text("INSERT INTO tasks (id,title,author_id,status) VALUES (1,'Original',1,'PUBLISHED'),(2,'Private',2,'DRAFT')"))
            before = connection.execute(text("SELECT * FROM tasks ORDER BY id")).all()
            with Operations.context(MigrationContext.configure(connection)):
                module.upgrade()
                assert connection.execute(text("SELECT id,title,author_id,status,created_at,updated_at FROM tasks ORDER BY id")).all() == before
                assert connection.execute(text("SELECT source_task_id FROM tasks ORDER BY id")).scalars().all() == [None, None]
                assert "source_author_id" not in {c["name"] for c in inspect(connection).get_columns("tasks", schema=schema)}
                connection.execute(text("INSERT INTO tasks (id,title,author_id,status,source_task_id) VALUES (3,'Copy',2,'DRAFT',1),(4,'Copy of copy',2,'DRAFT',1)"))
                for sql in (
                    "DELETE FROM tasks WHERE id=1",
                    "INSERT INTO tasks (id,source_task_id) VALUES (5,5)",
                    "INSERT INTO tasks (id,source_task_id) VALUES (5,999)",
                ):
                    with connection.begin_nested() as nested:
                        with pytest.raises(IntegrityError):
                            connection.execute(text(sql))
                        nested.rollback()
                with pytest.raises(RuntimeError, match="Cannot downgrade"):
                    module.downgrade()
                connection.execute(text("DELETE FROM tasks WHERE id IN (3,4)"))
                module.downgrade()
                assert connection.execute(text("SELECT * FROM tasks ORDER BY id")).all() == before
                assert not {"source_task_id", "source_author_id"} & {c["name"] for c in inspect(connection).get_columns("tasks", schema=schema)}
                module.upgrade()
                assert connection.execute(text("SELECT id,title,author_id,status,created_at,updated_at FROM tasks ORDER BY id")).all() == before
        finally:
            transaction.rollback()
