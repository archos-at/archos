from __future__ import annotations

import json
import re
from collections.abc import Mapping
from typing import Any

from pydantic import BaseModel

MAX_DEPTH = 3

MAX_ENUM_SHOWN = 6

_IDENTIFIER = re.compile(r"^[A-Za-z_$][\w$]*$")


def _schema_of(tool: Any) -> dict[str, Any]:
    schema = getattr(tool, "args_schema", None)
    if isinstance(schema, type) and issubclass(schema, BaseModel):
        return schema.model_json_schema()
    if isinstance(schema, Mapping):
        return dict(schema)
    return {"type": "object", "properties": {}}


def _key(name: str) -> str:
    return name if _IDENTIFIER.match(name) else json.dumps(name)


def _literal(value: Any) -> str:
    return json.dumps(value, ensure_ascii=False)


def _base(value: Any) -> str:
    if isinstance(value, bool):
        return "boolean"
    if isinstance(value, int | float):
        return "number"
    return "null" if value is None else "string"


class _Writer:
    def __init__(self, root: Mapping[str, Any]) -> None:
        self._defs: Mapping[str, Any] = root.get("$defs") or root.get("definitions") or {}

    def _resolved(self, schema: Mapping[str, Any]) -> Mapping[str, Any]:
        ref = schema.get("$ref")
        if not isinstance(ref, str):
            return schema
        return self._defs.get(ref.rsplit("/", 1)[-1], {})

    def type_of(self, schema: Mapping[str, Any], depth: int = 0) -> str:
        schema = self._resolved(schema)
        if "const" in schema:
            return _literal(schema["const"])
        if "enum" in schema:
            values = list(schema["enum"])
            if len(values) > MAX_ENUM_SHOWN:
                return " | ".join(dict.fromkeys(_base(value) for value in values))
            return " | ".join(_literal(value) for value in values)
        variants = schema.get("anyOf") or schema.get("oneOf")
        if variants:
            return " | ".join(dict.fromkeys(self.type_of(variant, depth) for variant in variants))
        kind = schema.get("type")
        if isinstance(kind, list):
            return " | ".join(dict.fromkeys(self.type_of({**schema, "type": one}, depth) for one in kind))
        if kind == "string":
            return "string"
        if kind in ("integer", "number"):
            return "number"
        if kind == "boolean":
            return "boolean"
        if kind == "null":
            return "null"
        if kind == "array":
            item = self.type_of(schema.get("items") or {}, depth + 1)
            return f"({item})[]" if " " in item else f"{item}[]"
        if kind == "object" or "properties" in schema:
            return self.object_of(schema, depth + 1)
        return "unknown"

    def object_of(self, schema: Mapping[str, Any], depth: int) -> str:
        properties: Mapping[str, Any] = schema.get("properties") or {}
        if not properties or depth > MAX_DEPTH:
            return "Record<string, unknown>"
        required = set(schema.get("required") or ())
        fields = [
            f"{_key(name)}{'' if name in required else '?'}: {self.type_of(field, depth)}"
            for name, field in properties.items()
        ]
        return "{ " + "; ".join(fields) + " }"


def declaration(tool: Any) -> str:
    schema = _schema_of(tool)
    writer = _Writer(schema)
    args = writer.object_of(schema, 1)
    optional = not schema.get("required")
    return f"  {_key(tool.name)}(args{'?' if optional else ''}: {args}): Promise<Result>;"


def declarations(tools: list[Any]) -> str:
    lines = [declaration(tool) for tool in sorted(tools, key=lambda tool: tool.name)]
    return "\n".join(
        [
            "```ts",
            "type Result = { text: string; data: unknown };",
            "declare const tools: {",
            *lines,
            "};",
            "```",
        ]
    )
