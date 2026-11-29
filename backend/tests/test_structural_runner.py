"""Stdlib-only runner regressions, also run in CI's Python version matrix."""
import sys

import pytest

from app.services.structural_runner import analyze_structure


def test_analysis_never_executes_source():
    facts = analyze_structure('raise RuntimeError("must never run")\nwhile True: pass\n')
    assert facts["syntax_valid"] and facts["uses_while"]


def test_complete_ast_facts_and_dotted_call():
    facts = analyze_structure('''
class Example:
    async def method(self):
        async for value in values:
            if value:
                math.sqrt(value)
def function():
    while False:
        print("ignored")
''')
    assert facts == dict(syntax_valid=True, functions=["function", "method"], classes=["Example"],
                         calls=["math.sqrt", "print"], variables=["self", "value"],
                         used_variables=["math", "print", "value", "values"],
                         modules=[], methods=["Example.method"], inheritance=[], call_names=["print", "sqrt"],
                         uses_for=True, uses_while=True, uses_if=True, uses_else=False, uses_elif=False,
                         uses_try_except=False, uses_list_comprehension=False, uses_lambda=False, uses_match=False)


@pytest.mark.parametrize("source,exists,used", [
    ("x = 1", True, False),
    ("x = 1\nprint(x)", True, True),
    ("print(x)", False, True),
    ("x = 1\nx = 2", True, False),
    ("x: int", True, False),
    ("x, y = 1, 2", True, False),
    ("x = y = 1", True, False),
    ("x, *rest = [1, 2]", True, False),
    ("if (x := 1): pass", True, False),
    ("x = 0\nx += 1", True, True),
    ("for x in []: pass", True, False),
    ("[x for x in []]", True, True),
    ("with open('file') as x: pass", True, False),
    ("def f(x, /, *args, **kwargs): return x", True, True),
    ("f = lambda x: 1", True, False),
    ("import math as x", True, False),
    ("from math import pi as x\nprint(x)", True, True),
    ("try: pass\nexcept Exception as x: pass", True, False),
    ("match data:\n    case {'x': x}: print(x)", True, True),
    ("match data:\n    case [*x]: pass", True, False),
    ("match data:\n    case {**x}: pass", True, False),
    ("x = 1\ndel x", True, False),
    ("del x", False, False),
    ("# x = 1; print(x)\ntext = 'x'", False, False),
    ("obj.x = 1\nprint(obj.x)", False, False),
    ("xx = 1\nprint(xx)", False, False),
    ("X = 1\nprint(X)", False, False),
    ("def x(): pass", False, False),
    ("class x: pass", False, False),
    ("global x", False, False),
    ("x = 1\ns = f'{x}'", True, True),
    ("if False:\n    x = 1\n    print(x)", True, True),
])
def test_variable_bindings_and_reads(source, exists, used):
    facts = analyze_structure(source)
    assert facts["syntax_valid"]
    assert ("x" in facts["variables"]) == exists
    assert ("x" in facts["used_variables"]) == used


def test_invalid_syntax_has_no_variable_facts():
    facts = analyze_structure("x = 1\nprint(x)\ndef broken(:")
    assert not facts["syntax_valid"]
    assert facts["variables"] == facts["used_variables"] == []


def test_comments_strings_and_invalid_syntax():
    facts = analyze_structure('# def fake(): pass\n"for x in y: print(x)"\n')
    assert not facts["functions"] and not facts["uses_for"] and not facts["calls"]
    assert analyze_structure("def broken(:")["syntax_valid"] is False


def test_python_314_template_string_grammar_without_evaluating_interpolation():
    # t-strings were introduced in 3.14. Neither the undefined name nor the
    # function call inside the interpolation may be evaluated by this analyzer.
    source = 'def render():\n    return t"Hello {undefined_name()}"\n'
    facts = analyze_structure(source)
    if sys.version_info >= (3, 14):
        assert facts["syntax_valid"]
        assert facts["functions"] == ["render"]
        assert facts["calls"] == ["undefined_name"]
    else:
        assert facts["syntax_valid"] is False
