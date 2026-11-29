from types import SimpleNamespace
from unittest.mock import AsyncMock

import pytest

from app.api.student import get_judge0_service
from app.main import app
from app.services.structural_runner import analyze_structure
import json
from test_execution_integration import actors, create, login


@pytest.mark.parametrize("source,passed", [("x = 1", 1), ("x = 1\nprint(x)", 2), ("# x = 1\nprint('x')", 0)])
def test_variable_rules_check_and_submission_roundtrip(client, actors, source, passed):
    login(client, actors, "TEACHER")
    task = create(client)
    base = f"/teacher/tasks/{task['id']}"
    for rule, name, hidden in [("VARIABLE_EXISTS", "x", False), ("VARIABLE_USED", "x", False),
                               ("VARIABLE_USED", "SECRET_variable", True)]:
        response = client.post(base + "/tests", json={"name": rule, "test_type": "STRUCTURAL",
            "config": {"rule_type": rule, "expected_value": name}, "is_hidden": hidden})
        assert response.status_code == 201, response.text
        assert response.json()["config"] == {"rule_type": rule, "expected_value": name}
    runner = SimpleNamespace(execution_deadline=lambda cpu: 10,
        run_code=AsyncMock(return_value={"status": "completed", "stdout": json.dumps(analyze_structure(source))}))
    app.dependency_overrides[get_judge0_service] = lambda: runner
    try:
        login(client, actors, "STUDENT")
        path = f"/student/tasks/{task['id']}"
        response = client.post(path + "/check", json={"source_code": source})
        assert response.status_code == 200, response.text
        assert response.json()["passed"] == passed
        assert response.json()["total"] == 3
        assert "details" not in response.json()["results"][2]
        assert "SECRET" not in response.text
        runner.run_code.assert_awaited_once()
        assert runner.run_code.await_args.kwargs["stdin"] == source
        draft = client.get(path + "/draft").json()
        assert draft["last_check"] == response.json()
        response = client.post(path + "/submissions", json={"revision": draft["revision"]})
        assert response.status_code == 201, response.text
        assert "SECRET" not in response.text
        submission_id = response.json()["submission"]["id"]
        login(client, actors, "TEACHER")
        response = client.get(f"/teacher/submissions/{submission_id}")
        assert response.status_code == 200, response.text
        snapshots = response.json()["test_results"]
        assert [test["definition"]["config"]["rule_type"] for test in snapshots] == ["VARIABLE_EXISTS", "VARIABLE_USED", "VARIABLE_USED"]
        assert sum(test["result"]["status"] == "passed" for test in snapshots) == passed
        assert snapshots[2]["definition"]["config"]["expected_value"] == "SECRET_variable"
    finally:
        app.dependency_overrides.pop(get_judge0_service, None)


def test_contains_roundtrip_check_submission_and_teacher_snapshot(client, actors):
    login(client, actors, "TEACHER")
    task = create(client)
    base = f"/teacher/tasks/{task['id']}"
    for hidden in (False, True):
        response = client.post(base + "/tests", json={"name": "SECRET" if hidden else "Powitanie",
            "test_type": "OUTPUT_CONTAINS", "is_hidden": hidden,
            "config": {"input_data": "SECRET" if hidden else "Julia", "expected_output": "Julia"}})
        assert response.status_code == 201, response.text
        assert response.json()["test_type"] == "OUTPUT_CONTAINS"
        assert client.patch(base + f"/tests/{response.json()['id']}", json={"config": {
            "input_data": "SECRET" if hidden else "Julia", "expected_output": "Julia"}}).status_code == 200
    runner = SimpleNamespace(execution_deadline=lambda cpu: 10,
        run_code=AsyncMock(return_value={"status": "completed", "stdout": "Cześć Julia!"}))
    app.dependency_overrides[get_judge0_service] = lambda: runner
    try:
        login(client, actors, "STUDENT")
        path = f"/student/tasks/{task['id']}"
        response = client.post(path + "/check", json={"source_code": "print('Cześć Julia!')"})
        assert response.status_code == 200, response.text
        assert response.json()["all_passed"]
        assert response.json()["passed"] == 2
        assert response.json()["results"][0]["details"]["actual_output"] == "Cześć Julia!"
        assert "details" not in response.json()["results"][1]
        assert "SECRET" not in response.text
        draft = client.get(path + "/draft").json()
        assert draft["last_check"] == response.json()
        response = client.post(path + "/submissions", json={"revision": draft["revision"]})
        assert response.status_code == 201, response.text
        assert "SECRET" not in response.text
        submission_id = response.json()["submission"]["id"]
        login(client, actors, "TEACHER")
        response = client.get(f"/teacher/submissions/{submission_id}")
        assert response.status_code == 200, response.text
        snapshots = response.json()["test_results"]
        assert len(snapshots) == 2
        assert all(test["definition"]["test_type"] == "OUTPUT_CONTAINS" for test in snapshots)
        assert all(test["result"]["status"] == "passed" for test in snapshots)
        assert snapshots[1]["result"]["details"]["config"]["input_data"] == "SECRET"
    finally:
        app.dependency_overrides.pop(get_judge0_service, None)


@pytest.mark.parametrize("state", ["READY", "DRAFT", "archived"])
def test_check_visibility_and_teacher_reorder(client, actors, state):
    login(client, actors, "TEACHER")
    task = create(client)
    base = f"/teacher/tasks/{task['id']}"
    ids = []
    for name, hidden in [("first", False), ("SECRET name", True)]:
        response = client.post(base + "/tests", json={"name": name, "test_type": "INPUT_OUTPUT",
            "config": {"input_data": name, "expected_output": name}, "is_hidden": hidden})
        assert response.status_code == 201
        ids.append(response.json()["id"])
    assert client.patch(base + "/tests/reorder", json={"test_ids": ids[::-1]}).status_code == 200
    if state == "DRAFT":
        assert client.patch(base, json={"status": "DRAFT"}).status_code == 200
    elif state == "archived":
        assert client.patch(base + "/archive").status_code == 200
    runner = SimpleNamespace(execution_deadline=lambda cpu: 10,
        run_code=AsyncMock(side_effect=[{"status": "completed", "stdout": "SECRET name"}, {"status": "completed", "stdout": "first"}]))
    app.dependency_overrides[get_judge0_service] = lambda: runner
    try:
        login(client, actors, "STUDENT")
        response = client.post(f"/student/tasks/{task['id']}/check", json={"source_code": "print(input())"})
        if state != "READY":
            assert response.status_code == 404
            runner.run_code.assert_not_called()
        else:
            assert response.status_code == 200
            data = response.json()
            assert data["all_passed"] and data["passed"] == data["total"] == 2
            assert [r["is_public"] for r in data["results"]] == [False, True]
            assert [call.kwargs["stdin"] for call in runner.run_code.await_args_list] == ["SECRET name", "first"]
            assert "SECRET" not in response.text
    finally:
        app.dependency_overrides.pop(get_judge0_service, None)
