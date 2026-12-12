"""All child mutations keep the task change token and API representation correct."""
from datetime import datetime

import pytest
from fastapi import HTTPException, Response
from sqlalchemy.orm import Session

from app.api.student import recheck_execution_task
from app.models.solution import SolutionDraft
from app.models.task import Task
from test_execution_integration import actors, create, login


@pytest.mark.parametrize("kind", ["tests", "hints"])
def test_child_mutations_update_task_token_and_serialize_without_dates(client, db_engine, actors, kind):
    login(client, actors, "TEACHER")
    task = create(client)
    base = f"/teacher/tasks/{task['id']}"
    path = f"{base}/{kind}"
    payload = ({"name": "Example", "test_type": "INPUT_OUTPUT", "config": {"expected_output": "ok"}, "is_hidden": True}
               if kind == "tests" else {"title": "Direction", "content": "Think"})
    first = client.post(path, json=payload).json()
    login(client, actors, "STUDENT")
    draft = client.get(f"/student/tasks/{task['id']}/draft").json()
    login(client, actors, "TEACHER")
    expected_fields = {"id", "task_id", "position", *payload}

    def assert_shape(item):
        assert set(item) == expected_fields

    def mutate(method, suffix, body=None):
        with Session(db_engine) as db:
            parent = db.get(Task, task["id"])
            state = (parent.updated_at, parent.publication_round)
            row = db.get(SolutionDraft, draft["id"])
            row.checked_hash = "a" * 64
            db.commit()
        response = client.request(method, path + suffix, json=body)
        assert response.status_code in (200, 201, 204), response.text
        with Session(db_engine) as db:
            parent = db.get(Task, task["id"])
            assert parent.updated_at > state[0]
            assert parent.created_at == datetime.fromisoformat(task["created_at"])
            assert db.get(SolutionDraft, draft["id"]).checked_hash is None
            # This is the same check performed after remote run/check/submit.
            with pytest.raises(HTTPException) as changed:
                recheck_execution_task(db, task["id"], Response(), actors["STUDENT"], state)
            assert changed.value.status_code == 409 and changed.value.detail == {"code": "task_changed"}
        items = client.get(path).json()
        for item in items:
            assert_shape(item)
        detail = client.get(f"/publication/tasks/{task['id']}").json()
        for item in detail[kind]:
            assert_shape(item)
        assert "created_at" in detail["task"] and "updated_at" in detail["task"]
        return response

    assert_shape(first)
    second = mutate("POST", "", payload).json()
    patch = {"config": {"input_data": "", "expected_output": "updated"}, "is_hidden": False} if kind == "tests" else {"content": "Updated"}
    changed = mutate("PATCH", f"/{first['id']}", patch).json()
    assert all(changed[key] == value for key, value in patch.items())
    order = [second["id"], first["id"]]
    reordered = mutate("PATCH", "/reorder", {"test_ids" if kind == "tests" else "hint_ids": order}).json()
    assert [item["id"] for item in reordered] == order
    mutate("DELETE", f"/{first['id']}")
    remaining = client.get(path).json()
    assert len(remaining) == 1 and remaining[0]["id"] == second["id"] and remaining[0]["position"] == 1
