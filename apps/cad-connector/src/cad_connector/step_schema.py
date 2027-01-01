import difflib
import re
from collections.abc import Iterator, Mapping, Sequence
from typing import Any

GUID = re.compile(r"^[0-9a-fA-F]{8}(-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12}$")
REFERENCE = "resultOf"
WORDS = {
    "object": "an object",
    "array": "a list",
    "string": "a text",
    "number": "a number",
    "integer": "a whole number",
    "boolean": "true or false",
    "null": "null",
}


def is_reference(value: Any) -> bool:
    return isinstance(value, dict) and list(value) == [REFERENCE]


def holds_reference(value: Any) -> bool:
    if is_reference(value):
        return True
    inner = value.values() if isinstance(value, dict) else value if isinstance(value, list) else ()
    return any(map(holds_reference, inner))


def params_of(schema: Mapping) -> Mapping:
    """The parameters a command takes, by name."""
    params = resolved(schema.get("properties", {}).get("params", {}), schema.get("$defs", {}))
    return {name: one for name, one in params.get("properties", {}).items() if one.get("not") != {}}


def requiring(schema: dict, fields: Mapping[str, Sequence[str]]) -> dict:
    kinds = schema.get("$defs", {})
    required = {kind: [*kinds[kind].get("required", ()), *names] for kind, names in fields.items()}
    told = {kind: kinds[kind] | {"required": names} for kind, names in required.items()}
    return schema | {"$defs": kinds | told} if fields else schema


def withholding(schema: dict, fields: Mapping[str, Mapping[str, str]]) -> dict:
    kinds = dict(schema.get("$defs", {}))
    for kind, reasons in fields.items():
        if choices := kinds[kind].get("enum"):
            left = [one for one in choices if one not in reasons]
            kinds[kind] = kinds[kind] | {"enum": left, "description": " ".join(dict.fromkeys(reasons.values()))}
            continue
        never = {name: {"not": {}, "description": reason} for name, reason in reasons.items()}
        kinds[kind] = kinds[kind] | {"properties": kinds[kind]["properties"] | never}
    return schema | {"$defs": kinds} if fields else schema


def describing(schema: dict, fields: Mapping[str, Mapping[str, str]]) -> dict:
    kinds = dict(schema.get("$defs", {}))
    for kind, said in fields.items():
        there = kinds[kind]["properties"]
        told = {name: there[name] | {"description": text} for name, text in said.items()}
        kinds[kind] = kinds[kind] | {"properties": there | told}
    return schema | {"$defs": kinds} if fields else schema


def params_problem(schema: Mapping, params: dict) -> str | None:
    """The first way in which a step's params do not fit the whole schema of its command."""
    wanted = schema.get("properties", {}).get("params")
    if wanted is None:
        return f"it takes no parameters, but was given {', '.join(params)}" if params else None
    return next(_problems(wanted, params, "", schema.get("$defs", {})), None)


def _problems(schema: Mapping, value: Any, path: str, definitions: Mapping) -> Iterator[str]:
    schema = resolved(schema, definitions)
    if schema.get("not") == {}:
        yield f"{_at(path)}: {schema['description'].rstrip('.')}"
        return
    if is_reference(value):
        if _has_choices(schema, definitions):
            yield f"{_at(path)} must be written out, not taken from a step"
        return
    if choices := schema.get("anyOf") or schema.get("oneOf"):
        yield from _choice_problems(choices, value, path, definitions)
        if "properties" not in schema:
            return
    kind = schema.get("type")
    if kind in WORDS and not _is_a(kind, value):
        yield f"{_at(path)} must be {WORDS[kind]}"
        return
    if "const" in schema and value != schema["const"]:
        yield f"{_at(path)} must be {schema['const']}"
    elif "enum" in schema and value not in schema["enum"]:
        yield f"{_at(path)} must be one of {', '.join(map(str, schema['enum']))}"
    elif isinstance(value, dict):
        yield from _object_problems(schema, value, path, definitions)
    elif isinstance(value, list):
        yield from _length_problems(schema, value, path)
        for at, one in enumerate(value):
            yield from _problems(schema.get("items", {}), one, f"{path}[{at}]", definitions)
    elif isinstance(value, str):
        if schema.get("format") == "uuid" and not GUID.match(value):
            yield f"{_at(path)} must be a GUID"
    elif isinstance(value, int | float) and not isinstance(value, bool):
        yield from _bound_problems(schema, value, path)


def _has_choices(schema: Mapping, definitions: Mapping) -> bool:
    return any("enum" in resolved(one, definitions) for one in (schema, *schema.get("anyOf", ())))


def _choice_problems(choices: list, value: Any, path: str, definitions: Mapping) -> Iterator[str]:
    found = [list(_problems(one, value, path, definitions)) for one in choices]
    if not all(found):
        return
    given = set(value) if isinstance(value, dict) else set()
    kinds = [resolved(one, definitions) for one in choices]
    told = [at for at, one in enumerate(kinds) if one.get("type") != "null"]
    best = max(told, key=lambda at: len(given & set(kinds[at].get("properties", {}))))
    yield from found[best]


def _object_problems(schema: Mapping, value: dict, path: str, definitions: Mapping) -> Iterator[str]:
    fields = schema.get("properties", {})
    if schema.get("additionalProperties") is False:
        for name in value:
            if name not in fields:
                yield _unknown_field(name, path, list(fields))
    for name in schema.get("required", ()):
        if name not in value:
            yield f"{_at(_join(path, name))} is missing"
    for name, inner in value.items():
        if name in fields:
            yield from _problems(fields[name], inner, _join(path, name), definitions)


def _unknown_field(name: str, path: str, allowed: list[str]) -> str:
    near = difflib.get_close_matches(name, allowed, 1, 0.6)
    meant = f" Did you mean {near[0]}?" if near else ""
    return f"{_at(_join(path, name))} is not a field here.{meant} Allowed: {', '.join(allowed) or 'none'}"


def _length_problems(schema: Mapping, value: list, path: str) -> Iterator[str]:
    if len(value) < schema.get("minItems", 0):
        yield f"{_at(path)} needs at least {schema['minItems']} entries"
    if "maxItems" in schema and len(value) > schema["maxItems"]:
        yield f"{_at(path)} takes at most {schema['maxItems']} entries"


def _bound_problems(schema: Mapping, value: float, path: str) -> Iterator[str]:
    if "minimum" in schema and value < schema["minimum"]:
        yield f"{_at(path)} must be at least {schema['minimum']}"
    if "maximum" in schema and value > schema["maximum"]:
        yield f"{_at(path)} must be at most {schema['maximum']}"
    if "exclusiveMinimum" in schema and value <= schema["exclusiveMinimum"]:
        yield f"{_at(path)} must be more than {schema['exclusiveMinimum']}"


def _is_a(kind: str, value: Any) -> bool:
    if kind == "null":
        return value is None
    if kind == "boolean":
        return isinstance(value, bool)
    if kind in ("number", "integer"):
        whole = isinstance(value, int) or (isinstance(value, float) and value.is_integer())
        return not isinstance(value, bool) and (whole or (kind == "number" and isinstance(value, float)))
    return isinstance(value, {"object": dict, "array": list, "string": str}[kind])


def resolved(schema: Mapping, definitions: Mapping) -> Mapping:
    while "$ref" in schema:
        schema = definitions[schema["$ref"].removeprefix("#/$defs/")]
    return schema


def _join(path: str, name: str) -> str:
    return f"{path}.{name}" if path else name


def _at(path: str) -> str:
    return path or "params"
