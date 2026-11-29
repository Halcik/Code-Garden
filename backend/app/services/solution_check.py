"""Evaluate stored KAN-27 definitions. Student code runs only inside Judge0."""
import asyncio
import base64
import io
import json
import secrets
import zipfile
from functools import lru_cache
from pathlib import Path

from pydantic import BaseModel, ConfigDict

from app.schemas.execution import RunResponse
from app.schemas.solution_check import CheckResponse, PublicTestDetails, TestResult
from app.schemas.task_test import TaskTestWrite
from app.services.judge0 import Judge0Error
from app.services.test_comparison import invocation_matches, output_matches


def normalize_output(value: str) -> str:
    # Preserve spaces and internal blank lines. Only platform line endings and
    # trailing newlines differ from a teacher's single-line expected output.
    return value.replace("\r\n", "\n").rstrip("\n")


def json_equal(actual, expected):
    # JSON booleans are not numbers (Python otherwise considers True == 1).
    if isinstance(actual, bool) or isinstance(expected, bool):
        return type(actual) is type(expected) and actual == expected
    if isinstance(actual, list) and isinstance(expected, list):
        return len(actual) == len(expected) and all(json_equal(a, b) for a, b in zip(actual, expected))
    if isinstance(actual, dict) and isinstance(expected, dict):
        return actual.keys() == expected.keys() and all(json_equal(actual[key], expected[key]) for key in actual)
    return actual == expected


def invalid_constant(value):
    raise ValueError("Non-finite JSON value")


class StructuralAnalysis(BaseModel):
    model_config = ConfigDict(strict=True, extra="forbid")
    syntax_valid: bool
    functions: list[str]
    classes: list[str]
    calls: list[str]
    variables: list[str]
    used_variables: list[str]
    modules: list[str]
    methods: list[str]
    inheritance: list[str]
    call_names: list[str]
    uses_for: bool
    uses_while: bool
    uses_if: bool
    uses_else: bool
    uses_elif: bool
    uses_try_except: bool
    uses_list_comprehension: bool
    uses_lambda: bool
    uses_match: bool


@lru_cache(maxsize=1)
def structural_runner_source():
    return Path(__file__).with_name("structural_runner.py").read_text(encoding="utf-8")


def structural_passes(analysis, config):
    if not analysis.syntax_valid:
        return False
    rule, value = config["rule_type"], config.get("expected_value")
    found = {"FUNCTION_EXISTS": value in analysis.functions, "CLASS_EXISTS": value in analysis.classes,
            "CALLS_FUNCTION": value in analysis.calls or value in analysis.call_names,
            "VARIABLE_EXISTS": value in analysis.variables, "VARIABLE_USED": value in analysis.used_variables,
            "IMPORTS_MODULE": any(module == value or module.startswith(str(value) + ".") for module in analysis.modules),
            "METHOD_EXISTS": f"{config.get('class_name')}.{value}" in analysis.methods,
            "USES_INHERITANCE": f"{config.get('class_name')}:{value}" in analysis.inheritance,
            "USES_ELSE": analysis.uses_else, "USES_ELIF": analysis.uses_elif,
            "USES_TRY_EXCEPT": analysis.uses_try_except, "USES_LIST_COMPREHENSION": analysis.uses_list_comprehension,
            "USES_LAMBDA": analysis.uses_lambda, "USES_MATCH": analysis.uses_match,
            "USES_FOR": analysis.uses_for,
            "USES_WHILE": analysis.uses_while, "USES_IF": analysis.uses_if}[rule]
    return not found if config.get("occurrence") == "FORBIDDEN" else found


async def analyze_in_task_interpreter(task, source, service):
    execution = RunResponse.model_validate(await service.run_code(source_code=structural_runner_source(),
        stdin=source, python_version=task.python_version, time_limit_seconds=task.time_limit_seconds,
        memory_limit_mb=task.memory_limit_mb))
    # SyntaxError is reported by the analyzer as JSON, with a completed execution.
    # An analyzer crash or timeout is a technical failure, not a student failure.
    if execution.status != "completed":
        raise Judge0Error(504 if execution.status == "time_limit_exceeded" else 502,
                          "Structural analysis could not be completed")
    try:
        return StructuralAnalysis.model_validate(json.loads(execution.stdout or ""))
    except (ValueError, RecursionError):
        raise Judge0Error(502, "Invalid structural analysis response") from None


def function_submission(source, config, marker):
    archive = io.BytesIO()
    with zipfile.ZipFile(archive, "w", zipfile.ZIP_DEFLATED) as files:
        files.writestr("solution.py", source)
    # No expected value or other test definition is shipped to the sandbox.
    # Arguments for this one invocation are necessarily available to the program.
    runner = f'''import json, runpy, sys
def _check():
    loads, dumps = json.loads, json.dumps
    output = sys.stdout
    name, arguments = loads(sys.stdin.read())
    namespace = runpy.run_path("solution.py", run_name="__student__")
    result = namespace[name](*arguments)
    output.write("\\n" + {marker!r} + dumps(result, allow_nan=False) + "\\n")
_check()
'''
    return dict(source_code=runner, stdin=json.dumps([config["function_name"], config["arguments"]]),
                additional_files=base64.b64encode(archive.getvalue()).decode())


def invocation_submission(source, config, marker, kind):
    archive = io.BytesIO()
    with zipfile.ZipFile(archive, "w", zipfile.ZIP_DEFLATED) as files:
        files.writestr("solution.py", source)
    data = {"kind": kind, "marker": marker, "name": config["function_name" if kind == "FUNCTION" else "class_name"],
            "arguments": config.get("arguments", []), "keyword_arguments": config.get("keyword_arguments", {}),
            "capture_result": "expected_result" in config}
    if kind == "OBJECT":
        data["steps"] = [{**{key: value for key, value in step.items()
                          if key in {"kind", "name", "arguments", "keyword_arguments"}},
                          "capture_result": "expected_result" in step} for step in config["steps"]]
    return dict(source_code=Path(__file__).with_name("invocation_runner.py").read_text(encoding="utf-8"),
                stdin=json.dumps(data), additional_files=base64.b64encode(archive.getvalue()).decode())


async def check_solution(task, tests, source, service, *, include_hidden_details=False):
    # Validate stored definitions before any execution; malformed teacher data is
    # an infrastructure/configuration error, never a failed student solution.
    try:
        definitions = [(item, TaskTestWrite.model_validate(dict(name=item.name, test_type=item.test_type,
                        config=item.config, is_hidden=item.is_hidden))) for item in tests]
    except ValueError:
        raise Judge0Error(503, "Invalid stored test configuration") from None
    results = []
    analysis = None
    executions = sum(definition.test_type != "STRUCTURAL" for _, definition in definitions)
    executions += any(definition.test_type == "STRUCTURAL" for _, definition in definitions)
    # Sequential execution respects teacher order. The outer deadline covers the
    # full per-test wall/queue budget, capped at five minutes for the whole check.
    budget = min(300, 5 + executions * service.execution_deadline(task.time_limit_seconds))
    try:
        async with asyncio.timeout(budget):
            for number, (item, definition) in enumerate(definitions, 1):
                config = definition.config
                details = PublicTestDetails(name=definition.name, config=config) if include_hidden_details or not definition.is_hidden else None
                passed = False
                if definition.test_type == "STRUCTURAL":
                    if analysis is None:
                        analysis = await analyze_in_task_interpreter(task, source, service)
                    passed = structural_passes(analysis, config)
                    if details and not analysis.syntax_valid:
                        details.message = "Nie można przeanalizować struktury kodu. Sprawdź składnię Pythona."
                else:
                    marker = secrets.token_hex(24)
                    kind = definition.test_type
                    advanced = kind == "OBJECT" or (kind == "FUNCTION" and any(key in config for key in (
                        "keyword_arguments", "expected_exception", "expected_arguments", "expected_keyword_arguments",
                        "absolute_tolerance", "relative_tolerance")))
                    if advanced:
                        submission = invocation_submission(source, config, marker, kind)
                    elif kind == "FUNCTION":
                        submission = function_submission(source, config, marker)
                    else:
                        submission = dict(source_code=source, stdin=config["input_data"])
                    execution = RunResponse.model_validate(await service.run_code(**submission,
                        python_version=task.python_version, time_limit_seconds=task.time_limit_seconds,
                        memory_limit_mb=task.memory_limit_mb))
                    if kind in {"INPUT_OUTPUT", "OUTPUT_CONTAINS", "OUTPUT_REGEX", "OUTPUT_NUMBER"}:
                        passed = execution.status == "completed" and await output_matches(kind, execution.stdout or "", config)
                        if details:
                            details.actual_output = execution.stdout or ""
                            details.execution = execution
                    else:
                        if execution.status == "completed":
                            try:
                                encoded = (execution.stdout or "").rsplit("\n" + marker, 1)[1]
                                actual = json.loads(encoded, parse_constant=invalid_constant)
                                if kind == "OBJECT":
                                    passed = isinstance(actual, list) and len(actual) == len(config["steps"]) and all(
                                        invocation_matches(value, step) for value, step in zip(actual, config["steps"]))
                                elif advanced:
                                    passed = invocation_matches(actual, config)
                                else:
                                    passed = json_equal(actual, config["expected_result"])
                                if details:
                                    details.actual_result = actual
                                    details.has_actual_result = True
                            except (IndexError, ValueError, RecursionError):
                                if details:
                                    details.message = "Test obiektu nie zwrócił poprawnego wyniku JSON." if kind == "OBJECT" else "Funkcja nie zwróciła poprawnej wartości JSON."
                        if details:
                            # Only public arguments exist in this sandbox. Do not
                            # display protocol output as the student's stdout.
                            details.execution = execution.model_copy(update={"stdout": None})
                results.append(TestResult(number=number, position=item.position, test_type=definition.test_type,
                    is_public=not definition.is_hidden, status="passed" if passed else "failed", details=details))
    except TimeoutError:
        raise Judge0Error(504, "Timed out checking solution") from None
    passed_count = sum(result.status == "passed" for result in results)
    return CheckResponse(passed=passed_count, total=len(results), all_passed=bool(results) and passed_count == len(results), results=results)
