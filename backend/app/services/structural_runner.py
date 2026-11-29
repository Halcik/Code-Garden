"""Standalone, stdlib-only AST analyzer submitted to the task's Judge0 language.

The student's source is data on stdin, never imported or executed. Do not add
backend imports: this file must also run unchanged under Python 3.11–3.14.
"""
import ast
import json
import sys


def analyze_structure(source):
    facts = dict(syntax_valid=True, functions=[], classes=[], calls=[], variables=[], used_variables=[],
                 uses_for=False, uses_while=False, uses_if=False)
    try:
        tree = ast.parse(source)
    except (SyntaxError, ValueError, RecursionError):
        facts["syntax_valid"] = False
        return facts
    functions, classes, calls = set(), set(), set()
    variables, used_variables = set(), set()
    for node in ast.walk(tree):
        # Bindings and reads are independent syntactic facts, across all scopes.
        # Attributes (obj.x), comments, strings and del targets do not bind x.
        if isinstance(node, ast.Name):
            if isinstance(node.ctx, ast.Store):
                variables.add(node.id)
            elif isinstance(node.ctx, ast.Load):
                used_variables.add(node.id)
        elif isinstance(node, ast.arg):
            variables.add(node.arg)
        elif isinstance(node, (ast.Import, ast.ImportFrom)):
            for alias in node.names:
                if alias.name != "*":
                    variables.add(alias.asname or (alias.name.split(".")[0] if isinstance(node, ast.Import) else alias.name))
        elif isinstance(node, ast.ExceptHandler) and node.name:
            variables.add(node.name)
        elif isinstance(node, (ast.MatchAs, ast.MatchStar)) and node.name:
            variables.add(node.name)
        elif isinstance(node, ast.MatchMapping) and node.rest:
            variables.add(node.rest)
        elif isinstance(node, ast.AugAssign) and isinstance(node.target, ast.Name):
            # x += 1 reads x as well as storing it; AST marks the target Store.
            used_variables.add(node.target.id)
        if isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef)):
            functions.add(node.name)
        elif isinstance(node, ast.ClassDef):
            classes.add(node.name)
        elif isinstance(node, ast.Call):
            parts = []
            target = node.func
            while isinstance(target, ast.Attribute):
                parts.append(target.attr)
                target = target.value
            if isinstance(target, ast.Name):
                calls.add(".".join([target.id, *reversed(parts)]))
        elif isinstance(node, (ast.For, ast.AsyncFor)):
            facts["uses_for"] = True
        elif isinstance(node, ast.While):
            facts["uses_while"] = True
        elif isinstance(node, ast.If):
            facts["uses_if"] = True
    facts.update(functions=sorted(functions), classes=sorted(classes), calls=sorted(calls),
                 variables=sorted(variables), used_variables=sorted(used_variables))
    return facts


if __name__ == "__main__":
    print(json.dumps(analyze_structure(sys.stdin.read())))
