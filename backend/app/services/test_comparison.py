"""Comparison of data returned by Judge0; student source is never executed here."""
import asyncio
import json
import math
import sys

from app.services.judge0 import Judge0Error


def values_equal(actual, expected, config):
    if isinstance(actual, bool) or isinstance(expected, bool):
        return type(actual) is type(expected) and actual == expected
    if isinstance(actual, (int, float)) and isinstance(expected, (int, float)):
        if actual == expected:
            return True
        try:
            return math.isclose(actual, expected, abs_tol=config.get("absolute_tolerance", 0),
                                rel_tol=config.get("relative_tolerance", 0))
        except (OverflowError, ValueError):
            return False
    if isinstance(actual, list) and isinstance(expected, list):
        return len(actual) == len(expected) and all(values_equal(a, b, config) for a, b in zip(actual, expected))
    if isinstance(actual, dict) and isinstance(expected, dict):
        return actual.keys() == expected.keys() and all(values_equal(actual[key], expected[key], config) for key in actual)
    return actual == expected


def normalize_text(value, config):
    value = value.replace("\r\n", "\n")
    if config.get("ignore_whitespace"):
        value = " ".join(value.split())
    if config.get("ignore_case"):
        value = value.casefold()
    return value


async def regex_matches(pattern, output, ignore_case=False):
    # The standard regex engine has no timeout. Isolate matching of teacher
    # patterns and student output in a killable process with a fixed program.
    # This process only receives JSON strings, never executable student source.
    program = "import json,re,sys; p,s,i=json.load(sys.stdin); print(int(re.fullmatch(p,s,re.IGNORECASE if i else 0) is not None))"
    process = await asyncio.create_subprocess_exec(sys.executable, "-I", "-c", program,
        stdin=asyncio.subprocess.PIPE, stdout=asyncio.subprocess.PIPE, stderr=asyncio.subprocess.PIPE)
    try:
        stdout, _ = await asyncio.wait_for(process.communicate(json.dumps([pattern, output, ignore_case]).encode()), 1)
        if process.returncode or stdout.strip() not in {b"0", b"1"}:
            raise Judge0Error(503, "Regular expression could not be evaluated")
        return stdout.strip() == b"1"
    except TimeoutError:
        raise Judge0Error(503, "Regular expression exceeded evaluation time") from None
    finally:
        if process.returncode is None:
            process.kill()
            await process.wait()


async def output_matches(kind, actual, config):
    expected = config["expected_output"]
    if kind == "OUTPUT_NUMBER":
        try:
            number, target = float(actual.strip()), float(expected)
            return math.isfinite(number) and values_equal(number, target, config)
        except (ValueError, OverflowError):
            return False
    if kind == "OUTPUT_REGEX":
        # Whitespace normalization applies to the subject, never to regex syntax.
        subject = normalize_text(actual, {"ignore_whitespace": config.get("ignore_whitespace", False)})
        return await regex_matches(expected, subject, config.get("ignore_case", False))
    actual, expected = normalize_text(actual, config), normalize_text(expected, config)
    if kind == "OUTPUT_CONTAINS":
        return expected in actual
    if config["expected_output"] == "":
        return actual == ""
    return actual.rstrip("\n") == expected.rstrip("\n")


def invocation_matches(actual, config):
    if not isinstance(actual, dict):
        return False
    exception = config.get("expected_exception")
    if exception:
        types = actual.get("exception_types")
        return isinstance(types, list) and "exception" in actual and exception in types
    if "exception" in actual or "result" not in actual:
        return False
    if "expected_result" in config and not values_equal(actual["result"], config["expected_result"], config):
        return False
    for name in ("arguments", "keyword_arguments"):
        expected = config.get("expected_" + name)
        if expected is not None and not values_equal(actual.get(name), expected, config):
            return False
    return True
