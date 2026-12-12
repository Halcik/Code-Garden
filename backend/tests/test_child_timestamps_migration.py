"""Removing child timestamps preserves definitions, links and solution history."""
from uuid import uuid4

from alembic.migration import MigrationContext
from alembic.operations import Operations
from sqlalchemy import inspect, text

from test_assignment_sources_migration import migration


def test_remove_child_timestamps_preserves_data_and_supports_downgrade(db_engine):
    module = migration("0025_remove_child_timestamps.py")
    with db_engine.connect() as connection:
        transaction = connection.begin()
        try:
            schema = "child_dates_" + uuid4().hex
            connection.execute(text(f'CREATE SCHEMA "{schema}"'))
            connection.execute(text(f'SET LOCAL search_path TO "{schema}"'))
            connection.execute(text("CREATE TABLE users (id integer PRIMARY KEY)"))
            connection.execute(text("INSERT INTO users VALUES (1), (2)"))
            connection.execute(text("CREATE TABLE tasks (id integer PRIMARY KEY, "
                "created_at timestamptz NOT NULL DEFAULT '2001-01-01', updated_at timestamptz NOT NULL DEFAULT '2002-01-01')"))
            connection.execute(text("INSERT INTO tasks (id) VALUES (1)"))
            with Operations.context(MigrationContext.configure(connection)):
                for filename in ("0007_task_tests.py", "0008_task_hints.py", "0010_solution_submissions.py",
                                 "0011_submission_review.py", "0022_output_contains.py", "0023_extended_tests.py"):
                    migration(filename).upgrade()
                connection.execute(text("INSERT INTO task_tests (id,task_id,name,test_type,config,is_hidden,position,created_at,updated_at) VALUES "
                    "(10,1,'Hidden','OBJECT','{\"class_name\":\"Player\",\"steps\":[{\"kind\":\"ATTRIBUTE\",\"name\":\"score\",\"expected_result\": 0}]}',true,2,'2000-01-01','2000-02-01'), "
                    "(11,1,'Public','INPUT_OUTPUT','{\"input_data\":\"hello\",\"expected_output\":\"hello\"}',false,1,'2000-03-01','2000-04-01')"))
                connection.execute(text("INSERT INTO task_hints (id,task_id,title,content,position,created_at,updated_at) VALUES "
                    "(20,1,'Direction','Think first',2,'2000-01-01','2000-02-01'), "
                    "(21,1,'Detail',:content,1,'2000-03-01','2000-04-01')"), {"content": "Treść podpowiedzi\n    print('hello')"})
                connection.execute(text("INSERT INTO solution_drafts (id,student_id,task_id,source_code) VALUES (1,1,1,'saved')"))
                connection.execute(text("INSERT INTO draft_used_hints (draft_id,hint_id,revealed_at) VALUES (1,20,'2003-01-01')"))
                connection.execute(text("INSERT INTO submissions (id,student_id,task_id,version,source_code,summary,submitted_at) "
                    "VALUES (1,1,1,1,'submitted','{}','2004-01-01')"))
                connection.execute(text("INSERT INTO submission_used_hints (submission_id,hint_id,reveal_order,revealed_at) VALUES (1,20,1,'2003-01-01')"))
                connection.execute(text("INSERT INTO solution_test_results (submission_id,number,definition,student_result) VALUES (1,1,'{\"id\": 10}','{}')"))
                connection.execute(text("INSERT INTO submission_reviews (submission_id,decision,feedback,reviewed_by,reviewed_at) VALUES (1,'ACCEPTED','Good',2,'2005-01-01')"))
                children = ("task_tests", "task_hints")
                tables = (*children, "tasks", "solution_drafts", "draft_used_hints", "submissions",
                          "submission_used_hints", "solution_test_results", "submission_reviews")

                def data(table):
                    expression = "to_jsonb(t) - 'created_at' - 'updated_at'" if table in children else "to_jsonb(t)"
                    return connection.execute(text(f"SELECT {expression} FROM {table} t ORDER BY id")).scalars().all()

                before = {table: data(table) for table in tables}
                metadata = {table: (inspect(connection).get_foreign_keys(table, schema=schema),
                                    inspect(connection).get_indexes(table, schema=schema),
                                    inspect(connection).get_check_constraints(table, schema=schema)) for table in children}
                module.upgrade()
                for table in children:
                    inspector = inspect(connection)
                    assert not {"created_at", "updated_at"} & {c["name"] for c in inspector.get_columns(table, schema=schema)}
                    assert (inspector.get_foreign_keys(table, schema=schema), inspector.get_indexes(table, schema=schema),
                            inspector.get_check_constraints(table, schema=schema)) == metadata[table]
                assert {table: data(table) for table in tables} == before
                module.downgrade()
                for table in children:
                    columns = {c["name"]: c for c in inspect(connection).get_columns(table, schema=schema)}
                    for column in ("created_at", "updated_at"):
                        assert columns[column]["nullable"] is False
                        assert connection.execute(text(f"SELECT min({column}) >= transaction_timestamp() FROM {table}")).scalar_one()
                assert {table: data(table) for table in tables} == before
                module.upgrade()
                assert {table: data(table) for table in tables} == before
        finally:
            transaction.rollback()
