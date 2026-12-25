from __future__ import annotations

import functools
import json
import re
from collections import Counter
from collections.abc import Iterator
from pathlib import Path
from typing import Any

PROMPTED_OPERATIONS_PATH = Path(__file__).with_name("prompted_operations.json")

INPUTS_HEAD = (
    "The whole input of the operations you call most, as `name?: type (meaning)`, `?` for a field you may leave out; "
    "any other field is refused. Call them at once. Every other operation comes from search_operations with its input "
    "beside it: call it with the input shown. Use describe-operation only for a field you do not understand, or with "
    "`variant` where search lists only the choices, and for all of them in one step."
)

SHARED_HEAD = "The same in every operation that lists them:"

NULL = "null"

MEANING_CHARS = 150

WORTH_SHARING = 60

_SENTENCE = re.compile(r"(?:\([^)]*\)|e\.g\.|[^.;(]|[.;](?=\S))+(?:[.;]|$)")


def _operations() -> list[dict[str, Any]]:
    return json.loads(PROMPTED_OPERATIONS_PATH.read_text(encoding="utf-8"))["operations"]


def _type(schema: dict[str, Any]) -> str:
    if "const" in schema:
        return json.dumps(schema["const"])
    if "enum" in schema:
        return "|".join(json.dumps(value) for value in schema["enum"] if value != "")
    if "anyOf" in schema:
        return "|".join(kind for kind in map(_type, schema["anyOf"]) if kind != NULL)
    if schema.get("type") == "array":
        most = f", at most {schema['maxItems']}" if "maxItems" in schema else ""
        return f"{_type(schema['items'])}[]{most}"
    return str(schema.get("type", "any"))


def _range(schema: dict[str, Any]) -> str:
    if "minimum" in schema and "maximum" in schema:
        return f" {schema['minimum']} to {schema['maximum']}"
    return ""


def _default(schema: dict[str, Any]) -> str:
    default = schema.get("default")
    return f" = {json.dumps(default)}" if default else ""


def _meaning(schema: dict[str, Any]) -> str:
    said = ""
    for sentence in _SENTENCE.findall(str(schema.get("description") or "")):
        if said and len(said) + len(sentence) > MEANING_CHARS:
            break
        said += sentence
    return f" ({said.strip().rstrip('.;')})" if said else ""


def _field(name: str, schema: dict[str, Any], required: bool) -> str:
    optional = "" if required else "?"
    return f"{name}{optional}: {_type(schema)}{_range(schema)}{_default(schema)}{_meaning(schema)}"


def _fields(operation: dict[str, Any]) -> Iterator[tuple[str, str]]:
    schema = operation["inputSchema"]
    required = schema.get("required") or ()
    for name, field in sorted(schema["properties"].items(), key=lambda entry: entry[0] not in required):
        yield name, _field(name, field, name in required)


@functools.cache
def prompted_inputs() -> str:
    operations = _operations()
    listed = Counter(line for operation in operations for _, line in _fields(operation))
    shared = [line for line, count in listed.items() if count > 1 and len(line) > WORTH_SHARING]
    lines = [INPUTS_HEAD, "", SHARED_HEAD, *(f"- {line}" for line in shared)]
    for operation in operations:
        own = [line for _, line in _fields(operation) if line not in shared]
        named = [name for name, line in _fields(operation) if line in shared]
        lines += ["", f"{operation['name']}: {operation['summary']}", *(f"- {line}" for line in own)]
        lines += [f"- and {', '.join(named)}"] if named else []
    return "\n".join(lines)
