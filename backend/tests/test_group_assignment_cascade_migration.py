"""Exercise the data cleanup and both schema transitions on PostgreSQL."""
from uuid import uuid4

import pytest
from alembic.migration import MigrationContext
from alembic.operations import Operations
from sqlalchemy import inspect, text
from sqlalchemy.exc import IntegrityError

from test_assignment_sources_migration import migration


def test_group_assignment_cascade_upgrade_and_downgrade(db_engine):
    with db_engine.connect() as connection:
        transaction = connection.begin()
        try:
            schema = "migration_" + uuid4().hex
            connection.execute(text(f'CREATE SCHEMA "{schema}"'))
            connection.execute(text(f'SET LOCAL search_path TO "{schema}"'))
            for table in ("users", "tasks", "student_groups"):
                connection.execute(text(f"CREATE TABLE {table} (id integer PRIMARY KEY)"))
                connection.execute(text(f"INSERT INTO {table} VALUES (1), (2), (3)"))
            with Operations.context(MigrationContext.configure(connection)):
                migration("0015_task_assignments.py").upgrade()
                migration("0016_assignment_sources.py").upgrade()
                migration("0017_assignment_deadlines.py").upgrade()
                # Direct, two active groups, and two orphaned groups for the same pair.
                connection.execute(text("INSERT INTO task_assignments "
                    "(id, task_id, student_id, assigned_by_teacher_id, group_id, source_group_id, deadline) VALUES "
                    "(10,1,1,2,NULL,NULL,NULL), (11,1,1,2,1,1,'2030-01-01'), "
                    "(12,1,1,2,2,2,'2031-01-01'), (13,1,1,2,NULL,98,'2020-01-01'), "
                    "(14,1,1,2,NULL,99,'2021-01-01')"))
                before = connection.execute(text("SELECT id, task_id, student_id, assigned_by_teacher_id, group_id, created_at, deadline "
                    "FROM task_assignments WHERE id <= 12 ORDER BY id")).all()
                new = migration("0024_group_assignment_cascade.py")
                new.upgrade()
                assert connection.execute(text("SELECT id, task_id, student_id, assigned_by_teacher_id, group_id, created_at, deadline "
                    "FROM task_assignments ORDER BY id")).all() == before
                assert "source_group_id" not in {c["name"] for c in inspect(connection).get_columns("task_assignments", schema=schema)}
                for group in (None, 1, 2):
                    with connection.begin_nested() as nested:
                        with pytest.raises(IntegrityError):
                            connection.execute(text("INSERT INTO task_assignments "
                                "(id,task_id,student_id,assigned_by_teacher_id,group_id) VALUES (20,1,1,2,:group)"), {"group": group})
                        nested.rollback()
                # A raw SQL delete must revoke exactly that group's assignments.
                connection.execute(text("DELETE FROM student_groups WHERE id=1"))
                assert connection.execute(text("SELECT id FROM task_assignments ORDER BY id")).scalars().all() == [10, 12]
                assert connection.execute(text("SELECT min(deadline) FROM task_assignments")).scalar_one().year == 2031
                new.downgrade()
                assert connection.execute(text("SELECT id, group_id, source_group_id FROM task_assignments ORDER BY id")).all() == [(10, None, None), (12, 2, 2)]
                # Downgrade restores structure, never the orphaned/deleted assignments.
                connection.execute(text("DELETE FROM student_groups WHERE id=2"))
                new.upgrade()
                assert connection.execute(text("SELECT id FROM task_assignments")).scalars().all() == [10]
        finally:
            transaction.rollback()
