import json
from types import SimpleNamespace
from unittest.mock import AsyncMock

from app.api.student import get_judge0_service
from app.main import app
from app.services.solution_check import structural_runner_source
from app.services.structural_runner import analyze_structure
from test_execution_integration import actors, create, login
from test_extended_tests import RUNTIME_CASES, STRUCTURAL_CASES


def test_extended_configs_create_edit_and_reload(client, actors):
    login(client, actors, "TEACHER")
    task = create(client)
    path = f"/teacher/tasks/{task['id']}/tests"
    cases = [(kind, config) for kind, _, config in RUNTIME_CASES]
    cases += [("STRUCTURAL", {"rule_type": rule, **fields, "occurrence": "FORBIDDEN"}) for rule, fields, _ in STRUCTURAL_CASES]
    for index, (kind, config) in enumerate(cases):
        response = client.post(path, json={"name": f"Case {index}", "test_type": kind, "config": config})
        assert response.status_code == 201, response.text
        saved = response.json()
        for key, value in config.items():
            assert saved["config"][key] == value
        patched = client.patch(f"{path}/{saved['id']}", json={"is_hidden": True})
        assert patched.status_code == 200, patched.text
        assert patched.json()["config"] == saved["config"]
    response = client.get(path)
    assert response.status_code == 200
    assert len(response.json()) == len(cases)
    assert all(item["is_hidden"] for item in response.json())


def test_mixed_extensions_persist_checks_and_submission_snapshots(client, actors):
    login(client, actors, "TEACHER")
    task = create(client)
    base = f"/teacher/tasks/{task['id']}"
    cases = [
        ("OUTPUT_REGEX", {"expected_output": r"\d\.\d{2}\n"}, False),
        ("OUTPUT_NUMBER", {"expected_output": "3.14159", "absolute_tolerance": 0.01}, False),
        ("FUNCTION", {"function_name": "f", "arguments": [[2, 1]], "expected_arguments": [[1, 2]]}, False),
        ("STRUCTURAL", {"rule_type": "USES_LAMBDA", "occurrence": "FORBIDDEN"}, False),
        ("OBJECT", {"class_name": "Player", "steps": [{"kind": "CALL", "name": "heal", "arguments": [3]},
                                                      {"kind": "ATTRIBUTE", "name": "hp", "expected_result": 8}]}, True),
    ]
    for kind, config, hidden in cases:
        response = client.post(base + "/tests", json={"name": "SECRET" if hidden else kind,
            "test_type": kind, "config": config, "is_hidden": hidden})
        assert response.status_code == 201, response.text

    async def execute(**kwargs):
        if kwargs["source_code"] == structural_runner_source():
            return {"status": "completed", "stdout": json.dumps(analyze_structure(kwargs["stdin"]))}
        if "additional_files" not in kwargs:
            return {"status": "completed", "stdout": "3.14\n"}
        data = json.loads(kwargs["stdin"])
        assert "expected_result" not in kwargs["stdin"]
        actual = ({"result": None, "arguments": [[1, 2]], "keyword_arguments": {}} if data["kind"] == "FUNCTION"
                  else [{"result": None}, {"result": 8}])
        return {"status": "completed", "stdout": "\n" + data["marker"] + json.dumps(actual) + "\n"}

    runner = SimpleNamespace(execution_deadline=lambda cpu: 10, run_code=AsyncMock(side_effect=execute))
    app.dependency_overrides[get_judge0_service] = lambda: runner
    try:
        login(client, actors, "STUDENT")
        path = f"/student/tasks/{task['id']}"
        response = client.post(path + "/check", json={"source_code": "# test source"})
        assert response.status_code == 200, response.text
        assert response.json()["all_passed"]
        assert response.json()["total"] == len(cases)
        assert "SECRET" not in response.text
        assert "details" not in response.json()["results"][-1]
        draft = client.get(path + "/draft").json()
        assert draft["last_check"] == response.json()
        response = client.post(path + "/submissions", json={"revision": draft["revision"]})
        assert response.status_code == 201, response.text
        assert "SECRET" not in response.text
        submission_id = response.json()["submission"]["id"]
        login(client, actors, "TEACHER")
        response = client.get(f"/teacher/submissions/{submission_id}")
        assert response.status_code == 200, response.text
        results = response.json()["test_results"]
        assert [item["definition"]["test_type"] for item in results] == [kind for kind, _, _ in cases]
        assert all(item["result"]["status"] == "passed" for item in results)
        assert results[-1]["result"]["details"]["actual_result"] == [{"result": None}, {"result": 8}]
    finally:
        app.dependency_overrides.pop(get_judge0_service, None)
