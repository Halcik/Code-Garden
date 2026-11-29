import asyncio
import json
import os
from types import SimpleNamespace
from unittest.mock import AsyncMock

import httpx
import pytest
from pydantic import ValidationError

from app.core.config import Settings
from app.schemas.task_test import TaskTestWrite
from app.services.judge0 import Judge0Error, Judge0Service
from app.services.solution_check import check_solution, invocation_submission, structural_passes, StructuralAnalysis
from app.services.structural_runner import analyze_structure
from app.services.test_comparison import invocation_matches, output_matches, values_equal


STRUCTURAL_CASES = [
    ("IMPORTS_MODULE", {"expected_value": "math"}, "import math as m"),
    ("IMPORTS_MODULE", {"expected_value": "random"}, "from random import randint"),
    ("IMPORTS_MODULE", {"expected_value": "os"}, "import os.path"),
    ("METHOD_EXISTS", {"class_name": "Player", "expected_value": "attack"}, "class Player:\n    async def attack(self): pass"),
    ("USES_INHERITANCE", {"class_name": "Dog", "expected_value": "Animal"}, "class Dog(Animal): pass"),
    ("USES_INHERITANCE", {"class_name": "Dog", "expected_value": "module.Animal"}, "class Dog(module.Animal[int]): pass"),
    ("USES_ELSE", {}, "if x: pass\nelse: pass"),
    ("USES_ELIF", {}, "if x: pass\nelif y: pass"),
    ("USES_TRY_EXCEPT", {}, "try: pass\nexcept ValueError: pass"),
    ("USES_TRY_EXCEPT", {}, "try: pass\nexcept* ValueError: pass"),
    ("USES_LIST_COMPREHENSION", {}, "s = [x for x in []]"),
    ("USES_LAMBDA", {}, "f = lambda x: x"),
    ("USES_MATCH", {}, "match x:\n    case 1: pass"),
    ("CALLS_FUNCTION", {"expected_value": "sort"}, "items.sort()"),
    ("CALLS_FUNCTION", {"expected_value": "sort"}, "make_items().sort()"),
]


@pytest.mark.parametrize("rule,fields,source", STRUCTURAL_CASES)
def test_new_structural_rules_and_forbidden_mode(rule, fields, source):
    for code, exists in [(source, True), ("# " + source.replace("\n", " "), False), (repr(source), False)]:
        analysis = StructuralAnalysis.model_validate(analyze_structure(code))
        for occurrence in ("REQUIRED", "FORBIDDEN"):
            config = TaskTestWrite(name="Rule", test_type="STRUCTURAL", config={"rule_type": rule, **fields, "occurrence": occurrence}).config
            assert structural_passes(analysis, config) == (exists if occurrence == "REQUIRED" else not exists)


@pytest.mark.parametrize("rule,fields,source", [
    ("USES_ELSE", {}, "for x in []: pass\nelse: pass"),
    ("USES_ELSE", {}, "if x: pass\nelif y: pass"),
    ("USES_ELIF", {}, "if x: pass\nelse:\n    if y: pass"),
    ("USES_TRY_EXCEPT", {}, "try: pass\nfinally: pass"),
    ("USES_LIST_COMPREHENSION", {}, "s = (x for x in [])"),
    ("METHOD_EXISTS", {"class_name": "Player", "expected_value": "attack"}, "class Enemy:\n    def attack(self): pass\nclass Player: pass"),
    ("METHOD_EXISTS", {"class_name": "Player", "expected_value": "attack"}, "class Player:\n    def other(self):\n        def attack(): pass"),
    ("USES_INHERITANCE", {"class_name": "Dog", "expected_value": "Animal"}, "class Cat(Animal): pass\nclass Dog: pass"),
    ("IMPORTS_MODULE", {"expected_value": "math"}, "import my_math"),
    ("IMPORTS_MODULE", {"expected_value": "math"}, "from .math import pi"),
])
def test_structural_rules_avoid_false_positives(rule, fields, source):
    assert not structural_passes(StructuralAnalysis.model_validate(analyze_structure(source)), {"rule_type": rule, **fields})


def test_syntax_error_does_not_pass_forbidden_rule():
    assert not structural_passes(StructuralAnalysis.model_validate(analyze_structure("def broken(:")),
                                 {"rule_type": "USES_FOR", "occurrence": "FORBIDDEN"})


@pytest.mark.parametrize("kind,config", [
    ("INPUT_OUTPUT", {"expected_output": ""}),
    ("OUTPUT_REGEX", {"expected_output": r"\d{4}-\d{2}-\d{2}\n?"}),
    ("OUTPUT_NUMBER", {"expected_output": "3.14", "absolute_tolerance": 0.01}),
    ("FUNCTION", {"function_name": "f", "arguments": [], "expected_exception": "ValueError"}),
    ("FUNCTION", {"function_name": "f", "arguments": [[3, 1]], "expected_arguments": [[1, 3]]}),
    ("OBJECT", {"class_name": "Player", "steps": [{"kind": "CALL", "name": "heal"}, {"kind": "ATTRIBUTE", "name": "hp", "expected_result": 10}]}),
])
def test_new_config_validates_and_preserves_optional_expectations(kind, config):
    assert TaskTestWrite(name="New", test_type=kind, config=config).config == {**config, **({"input_data": ""} if kind.startswith("OUTPUT") or kind == "INPUT_OUTPUT" else {})}


@pytest.mark.parametrize("kind,config", [
    ("OUTPUT_REGEX", {"expected_output": "["}),
    ("OUTPUT_REGEX", {"expected_output": "(" * 1000 + ")" * 1000}),
    ("OUTPUT_NUMBER", {"expected_output": "nan"}),
    ("OUTPUT_NUMBER", {"expected_output": "inf"}),
    ("OUTPUT_NUMBER", {"expected_output": "1", "absolute_tolerance": -1}),
    ("FUNCTION", {"function_name": "f", "arguments": [], "expected_result": 1, "relative_tolerance": float("inf")}),
    ("FUNCTION", {"function_name": "f", "arguments": [], "expected_result": None, "expected_exception": "ValueError"}),
    ("FUNCTION", {"function_name": "f", "arguments": [], "keyword_arguments": []}),
    ("STRUCTURAL", {"rule_type": "METHOD_EXISTS", "expected_value": "attack"}),
    ("STRUCTURAL", {"rule_type": "USES_INHERITANCE", "expected_value": "Animal"}),
    ("STRUCTURAL", {"rule_type": "USES_FOR", "occurrence": "wrong"}),
    ("OBJECT", {"class_name": "Player", "steps": []}),
    ("OBJECT", {"class_name": "Player", "steps": [{"kind": "ATTRIBUTE", "name": "hp"}]}),
    ("OBJECT", {"class_name": "Player", "steps": [{"kind": "ATTRIBUTE", "name": "hp", "expected_result": 1, "arguments": [1]}]}),
])
def test_invalid_extensions_are_rejected(kind, config):
    with pytest.raises(ValidationError):
        TaskTestWrite(name="Invalid", test_type=kind, config=config)


@pytest.mark.parametrize("kind,actual,config,expected", [
    ("INPUT_OUTPUT", "", {"expected_output": ""}, True),
    ("INPUT_OUTPUT", "\n", {"expected_output": ""}, False),
    ("INPUT_OUTPUT", " ", {"expected_output": ""}, False),
    ("INPUT_OUTPUT", " \n", {"expected_output": "", "ignore_whitespace": True}, True),
    ("INPUT_OUTPUT", "x", {"expected_output": ""}, False),
    ("INPUT_OUTPUT", "TAK\n", {"expected_output": "tak", "ignore_case": True}, True),
    ("INPUT_OUTPUT", " a\t b\n", {"expected_output": "a b", "ignore_whitespace": True}, True),
    ("INPUT_OUTPUT", "ab", {"expected_output": "a b", "ignore_whitespace": True}, False),
    ("OUTPUT_CONTAINS", "CZEŚĆ JULIA!", {"expected_output": "Julia", "ignore_case": True}, True),
    ("OUTPUT_REGEX", "2026-11-29\n", {"expected_output": r"\d{4}-\d{2}-\d{2}\n?"}, True),
    ("OUTPUT_REGEX", "date: 2026-11-29", {"expected_output": r"\d{4}-\d{2}-\d{2}"}, False),
    ("OUTPUT_REGEX", "TAK", {"expected_output": "tak", "ignore_case": True}, True),
    ("OUTPUT_REGEX", " a\t b\n", {"expected_output": "a b", "ignore_whitespace": True}, True),
    ("OUTPUT_NUMBER", "3.14159\n", {"expected_output": "3.14", "absolute_tolerance": 0.01}, True),
    ("OUTPUT_NUMBER", "3.14159", {"expected_output": "3.14"}, False),
    ("OUTPUT_NUMBER", "1001", {"expected_output": "1000", "relative_tolerance": 0.01}, True),
    ("OUTPUT_NUMBER", "pole: 3.14", {"expected_output": "3.14"}, False),
    ("OUTPUT_NUMBER", "nan", {"expected_output": "3.14"}, False),
])
def test_output_extensions(kind, actual, config, expected):
    assert asyncio.run(output_matches(kind, actual, config)) == expected


def test_regex_deadline_is_enforced():
    with pytest.raises(Judge0Error) as error:
        asyncio.run(output_matches("OUTPUT_REGEX", "a" * 10000 + "!", {"expected_output": "(a+)+"}))
    assert error.value.status_code == 503


def test_numeric_tolerance_is_recursive_and_preserves_boolean_types():
    assert values_equal({"x": [3.14159]}, {"x": [3.14]}, {"absolute_tolerance": 0.01})
    assert not values_equal([True], [1], {"absolute_tolerance": 10})
    assert not values_equal([1, 2], [1], {"absolute_tolerance": 10})


@pytest.mark.parametrize("actual,config,passed", [
    ({"result": 3.14159}, {"expected_result": 3.14, "absolute_tolerance": 0.01}, True),
    ({"result": 4}, {"expected_result": 3.14, "absolute_tolerance": 0.01}, False),
    ({"exception": "TypeError", "exception_types": ["TypeError", "Exception"]}, {"expected_exception": "ValueError"}, False),
    ({"exception": "CustomError", "exception_types": ["CustomError", "ValueError", "Exception"]}, {"expected_exception": "ValueError"}, True),
    ({"result": None}, {"expected_exception": "ValueError"}, False),
    ({"exception": "ValueError", "exception_types": None}, {"expected_exception": "ValueError"}, False),
    ({"result": None, "exception_types": ["ValueError"]}, {"expected_exception": "ValueError"}, False),
    ({"exception": "ValueError"}, {"expected_result": None}, False),
    ({"result": None, "arguments": [[2, 1]]}, {"expected_arguments": [[1, 2]]}, False),
    ({"result": None, "arguments": [[1, 2]]}, {"expected_arguments": [[1, 2]]}, True),
    ({"result": None, "keyword_arguments": {"x": [1]}}, {"expected_keyword_arguments": {"x": [1, 2]}}, False),
    ([], {"expected_result": None}, False),
])
def test_invocation_expectations_fail_on_wrong_results(actual, config, passed):
    assert invocation_matches(actual, config) == passed


def test_invocations_never_send_expectations_to_sandbox():
    config = {"class_name": "Player", "arguments": [], "steps": [{"kind": "CALL", "name": "heal", "expected_result": "SECRET", "absolute_tolerance": 0.1}]}
    submission = invocation_submission("class Player: pass", config, "marker", "OBJECT")
    assert "SECRET" not in submission["stdin"]
    assert "expected_result" not in submission["stdin"]
    assert json.loads(submission["stdin"])["steps"][0]["capture_result"]


RUNTIME_CASES = [
    ("FUNCTION", "def f(*, name): return 'Cześć ' + name", {"function_name": "f", "arguments": [], "keyword_arguments": {"name": "Adam"}, "expected_result": "Cześć Adam"}),
    ("FUNCTION", "def f(): return {'pi': [3.14159]}", {"function_name": "f", "arguments": [], "expected_result": {"pi": [3.14]}, "absolute_tolerance": 0.01}),
    ("FUNCTION", "def f(x): raise ValueError('bad')", {"function_name": "f", "arguments": [-1], "expected_exception": "ValueError"}),
    ("FUNCTION", "def f(x): x.sort(); return object()", {"function_name": "f", "arguments": [[3, 1, 2]], "expected_arguments": [[1, 2, 3]]}),
    ("FUNCTION", "def f(*, x): x.append(2)", {"function_name": "f", "arguments": [], "keyword_arguments": {"x": [1]}, "expected_result": None, "expected_keyword_arguments": {"x": [1, 2]}}),
    ("OBJECT", "class Player:\n    def __init__(self, *, hp): self.hp = hp\n    def heal(self, amount): self.hp += amount; return self\n    def reject(self): raise ValueError()",
     {"class_name": "Player", "keyword_arguments": {"hp": 5}, "steps": [
         {"kind": "ATTRIBUTE", "name": "hp", "expected_result": 5},
         {"kind": "CALL", "name": "heal", "arguments": [3]},
         {"kind": "ATTRIBUTE", "name": "hp", "expected_result": 8},
         {"kind": "CALL", "name": "reject", "expected_exception": "ValueError"}]}),
    ("OUTPUT_REGEX", "print('2026-11-29')", {"expected_output": r"\d{4}-\d{2}-\d{2}\n?"}),
    ("OUTPUT_NUMBER", "print(22/7)", {"expected_output": "3.14", "absolute_tolerance": 0.01}),
    ("INPUT_OUTPUT", "pass", {"expected_output": ""}),
]


@pytest.mark.parametrize("kind,source,config", RUNTIME_CASES)
@pytest.mark.parametrize("hidden", [False, True])
def test_extensions_in_real_judge0(kind, source, config, hidden):
    url = os.environ.get("TEST_JUDGE0_URL")
    if not url:
        pytest.skip("Set TEST_JUDGE0_URL to a running self-hosted Judge0")
    languages = httpx.get(url.rstrip("/") + "/languages", timeout=10).raise_for_status().json()
    language_id = next(row["id"] for row in languages if row["name"].startswith("Python 3.13 "))
    settings = Settings(database_url="postgresql+psycopg://unused:unused@localhost/unused", jwt_secret="test-only-" + "x" * 48,
                        judge0_url=url, judge0_python_languages={"3.13": language_id})
    task = SimpleNamespace(python_version="3.13", time_limit_seconds=2, memory_limit_mb=256)
    test = SimpleNamespace(name="SECRET" if hidden else "Example", test_type=kind, config=config, is_hidden=hidden, position=1)
    result = asyncio.run(check_solution(task, [test], source, Judge0Service(settings)))
    assert result.all_passed, result.model_dump()
    assert (result.results[0].details is None) == hidden
    if hidden:
        assert "SECRET" not in result.model_dump_json(exclude_none=True)
