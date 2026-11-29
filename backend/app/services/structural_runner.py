"""Standalone, stdlib-only AST analyzer submitted to the task's Judge0 language.

The student's source is data on stdin, never imported or executed. Do not add
backend imports: this file must also run unchanged under Python 3.11–3.14.
"""
import ast
import json
import sys


def dotted_name(node):
    if isinstance(node, ast.Name):
        return node.id
    if isinstance(node, ast.Attribute):
        prefix = dotted_name(node.value)
        return prefix + "." + node.attr if prefix else None
    if isinstance(node, ast.Subscript):
        return dotted_name(node.value)
    return None


def analyze_structure(source):
    facts = dict(syntax_valid=True, functions=[], classes=[], calls=[], variables=[], used_variables=[],
                 modules=[], methods=[], inheritance=[], call_names=[],
                 uses_for=False, uses_while=False, uses_if=False, uses_else=False, uses_elif=False,
                 uses_try_except=False, uses_list_comprehension=False, uses_lambda=False, uses_match=False)
    try:
        tree = ast.parse(source)
    except (SyntaxError, ValueError, RecursionError):
        facts["syntax_valid"] = False
        return facts
    functions, classes, calls = set(), set(), set()
    variables, used_variables = set(), set()
    modules, methods, inheritance, call_names = set(), set(), set(), set()
    for node in ast.walk(tree):
        if isinstance(node, ast.Import):
            modules.update(alias.name for alias in node.names)
        elif isinstance(node, ast.ImportFrom) and node.module and not node.level:
            modules.add(node.module)
        elif isinstance(node, ast.ClassDef):
            methods.update(node.name + "." + child.name for child in node.body
                           if isinstance(child, (ast.FunctionDef, ast.AsyncFunctionDef)))
            inheritance.update(node.name + ":" + name for base in node.bases
                               if (name := dotted_name(base)))
        elif isinstance(node, ast.If) and node.orelse:
            # elif is an If at the same indentation in orelse; a nested if in
            # an explicit else has greater indentation and is not an elif.
            is_elif = isinstance(node.orelse[0], ast.If) and node.orelse[0].col_offset == node.col_offset
            facts["uses_elif"] |= is_elif
            facts["uses_else"] |= not is_elif
        elif isinstance(node, (ast.Try, ast.TryStar)) and node.handlers:
            facts["uses_try_except"] = True
        elif isinstance(node, ast.ListComp):
            facts["uses_list_comprehension"] = True
        elif isinstance(node, ast.Lambda):
            facts["uses_lambda"] = True
        elif isinstance(node, ast.Match):
            facts["uses_match"] = True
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
            if isinstance(node.func, ast.Attribute):
                call_names.add(node.func.attr)
            elif isinstance(node.func, ast.Name):
                call_names.add(node.func.id)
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
                 variables=sorted(variables), used_variables=sorted(used_variables),
                 modules=sorted(modules), methods=sorted(methods), inheritance=sorted(inheritance),
                 call_names=sorted(call_names))
    return facts


if __name__ == "__main__":
    print(json.dumps(analyze_structure(sys.stdin.read())))
