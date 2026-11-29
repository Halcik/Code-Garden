"""Standalone Judge0 runner. Only invocation data, never expectations, is sent here."""
import json
import runpy
import sys


def capture(call, capture_result=True):
    try:
        value = call()
        return {"result": value if capture_result else None}
    except Exception as error:
        return {"exception": type(error).__name__, "exception_types": [cls.__name__ for cls in type(error).__mro__]}


def main():
    loads, dumps = json.loads, json.dumps
    output = sys.stdout
    data = loads(sys.stdin.read())
    namespace = runpy.run_path("solution.py", run_name="__student__")
    args, kwargs = data.get("arguments", []), data.get("keyword_arguments", {})
    if data["kind"] == "FUNCTION":
        result = capture(lambda: namespace[data["name"]](*args, **kwargs), data["capture_result"])
        result.update(arguments=args, keyword_arguments=kwargs)
    else:
        obj = namespace[data["name"]](*args, **kwargs)
        result = []
        for step in data["steps"]:
            if step["kind"] == "ATTRIBUTE":
                value = capture(lambda: getattr(obj, step["name"]))
            else:
                value = capture(lambda: getattr(obj, step["name"])(*step.get("arguments", []), **step.get("keyword_arguments", {})), step["capture_result"])
            # Snapshot mutable return values before the next step changes them.
            result.append(loads(dumps(value, allow_nan=False)))
    output.write("\n" + data["marker"] + dumps(result, allow_nan=False) + "\n")


if __name__ == "__main__":
    main()
