"""Dropping the duplicate teacher preserves invitations and supports rollback."""
import importlib.util
from pathlib import Path
from uuid import uuid4

from alembic.migration import MigrationContext
from alembic.operations import Operations
from sqlalchemy import inspect, text


def migration(filename):
    path = Path(__file__).resolve().parents[1] / "alembic/versions" / filename
    spec = importlib.util.spec_from_file_location(filename, path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def test_invitation_teacher_upgrade_and_downgrade_preserve_rows(db_engine):
    old = migration("0014_group_invitations.py")
    new = migration("0019_group_invitation_teacher.py")
    with db_engine.connect() as connection:
        transaction = connection.begin()
        try:
            schema = "migration_" + uuid4().hex
            connection.execute(text(f'CREATE SCHEMA "{schema}"'))
            connection.execute(text(f'SET LOCAL search_path TO "{schema}"'))
            connection.execute(text("CREATE TABLE users (id integer PRIMARY KEY)"))
            connection.execute(text("INSERT INTO users VALUES (1), (2), (3)"))
            connection.execute(text("CREATE TABLE student_groups (id integer PRIMARY KEY, teacher_id integer NOT NULL REFERENCES users(id))"))
            connection.execute(text("INSERT INTO student_groups VALUES (1, 1)"))
            with Operations.context(MigrationContext.configure(connection)):
                old.upgrade()
                # Even an inconsistent legacy teacher must not prevent migration.
                connection.execute(text("""INSERT INTO group_invitations
                    (id, group_id, student_id, invited_by_teacher_id, status)
                    VALUES (10, 1, 3, 2, 'PENDING'), (11, 1, 3, 1, 'ACCEPTED'), (12, 1, 3, 2, 'REJECTED')"""))
                select_rows = text("SELECT id, group_id, student_id, status, created_at FROM group_invitations ORDER BY id")
                before = connection.execute(select_rows).all()
                new.upgrade()
                assert connection.execute(select_rows).all() == before
                inspector = inspect(connection)
                assert "invited_by_teacher_id" not in {col["name"] for col in inspector.get_columns("group_invitations", schema=schema)}
                assert {tuple(fk["constrained_columns"]) for fk in inspector.get_foreign_keys("group_invitations", schema=schema)} == {("group_id",), ("student_id",)}
                # Creating an invitation no longer needs a duplicate teacher ID.
                connection.execute(text("INSERT INTO group_invitations (id, group_id, student_id) VALUES (13, 1, 2)"))
                new.downgrade()
                assert connection.execute(select_rows).all()[:3] == before
                assert connection.execute(text("SELECT invited_by_teacher_id FROM group_invitations ORDER BY id")).scalars().all() == [1, 1, 1, 1]
                restored = inspect(connection)
                assert not next(col for col in restored.get_columns("group_invitations", schema=schema) if col["name"] == "invited_by_teacher_id")["nullable"]
                fk = next(fk for fk in restored.get_foreign_keys("group_invitations", schema=schema) if fk["constrained_columns"] == ["invited_by_teacher_id"])
                assert fk["referred_table"] == "users" and fk["options"]["ondelete"] == "RESTRICT"
                new.upgrade()
                assert connection.execute(text("SELECT count(*) FROM group_invitations")).scalar_one() == 4
        finally:
            transaction.rollback()
