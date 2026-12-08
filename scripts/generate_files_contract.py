import argparse
import json
from collections.abc import Sequence
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
CONTRACT = ROOT / "apps" / "files" / "openapi.json"
OUT_PATH = ROOT / "apps" / "workspace" / "bff" / "files-contract.generated.ts"

REF = "#/components/schemas/"
PLAIN = {"string": "z.string()", "integer": "z.number().int()", "number": "z.number()", "boolean": "z.boolean()"}


class Unreadable(ValueError):
    pass


def schema_name(name: str) -> str:
    return f"files{name}Schema"


def _literals(values: list[object]) -> str:
    if len(values) == 1:
        return f"z.literal({json.dumps(values[0])})"
    return f"z.enum({json.dumps(values)})"


def _object(schema: dict) -> str:
    required = set(schema.get("required", ()))
    fields = [
        f"{json.dumps(key)}: {zod(value)}{'' if key in required else '.optional()'}"
        for key, value in sorted(schema.get("properties", {}).items())
    ]
    return "z.object({" + ", ".join(fields) + "})"


def _one_of(members: list[dict]) -> str:
    present = [member for member in members if member.get("type") != "null"]
    union = zod(present[0]) if len(present) == 1 else "z.union([" + ", ".join(zod(member) for member in present) + "])"
    return union + (".nullable()" if len(present) < len(members) else "")


def zod(schema: dict) -> str:
    if "$ref" in schema:
        return schema_name(schema["$ref"].removeprefix(REF))
    if "allOf" in schema:
        first, *rest = (zod(member) for member in schema["allOf"])
        return first + "".join(f".and({member})" for member in rest)
    if "oneOf" in schema:
        return _one_of(schema["oneOf"])
    kind = schema.get("type")
    if isinstance(kind, list):
        present = [one for one in kind if one != "null"]
        if len(present) != 1:
            raise Unreadable(f"a type list of {kind}")
        return zod({**schema, "type": present[0]}) + (".nullable()" if "null" in kind else "")
    if "enum" in schema:
        return _literals(schema["enum"])
    if kind == "object":
        return _object(schema)
    if kind == "array":
        return f"z.array({zod(schema['items'])})"
    if kind in PLAIN:
        return PLAIN[kind]
    raise Unreadable(f"a schema of {json.dumps(schema)[:200]}")


def _refs(schema: object) -> list[str]:
    if isinstance(schema, dict):
        own = [schema["$ref"].removeprefix(REF)] if "$ref" in schema else []
        return own + [name for value in schema.values() for name in _refs(value)]
    if isinstance(schema, list):
        return [name for value in schema for name in _refs(value)]
    return []


def in_order(schemas: dict[str, dict]) -> list[str]:
    placed: list[str] = []

    def place(name: str, above: tuple[str, ...]) -> None:
        if name in placed:
            return
        if name in above:
            raise Unreadable(f"{name} holds itself by way of {above}")
        for needed in sorted(set(_refs(schemas[name]))):
            place(needed, (*above, name))
        placed.append(name)

    for name in sorted(schemas):
        place(name, ())
    return placed


def routes(paths: dict[str, dict]) -> dict[str, dict[str, str]]:
    found = {
        operation["operationId"]: {"method": method.upper(), "path": path}
        for path, methods in sorted(paths.items())
        for method, operation in sorted(methods.items())
    }
    return dict(sorted(found.items()))


def render(contract: dict) -> str:
    schemas = contract["components"]["schemas"]
    blocks = [
        "// AUTO-GENERATED from `apps/files/openapi.json`, which the file service's routes describe — do not edit; "
        "run `task files:contract`",
        "import { z } from 'zod'",
    ]
    for name in in_order(schemas):
        blocks.append(
            f"export const {schema_name(name)} = {zod(schemas[name])}\n"
            f"export type Files{name} = z.infer<typeof {schema_name(name)}>"
        )
    blocks.append(f"export const FILES_ROUTES = {json.dumps(routes(contract['paths']), indent=2)} as const")
    return "\n\n".join(blocks) + "\n"


def main(argv: Sequence[str] | None = None) -> None:
    parser = argparse.ArgumentParser(
        description=f"Regenerate {OUT_PATH.relative_to(ROOT)} from {CONTRACT.relative_to(ROOT)}."
    )
    parser.parse_args(argv)
    OUT_PATH.write_text(render(json.loads(CONTRACT.read_text(encoding="utf-8"))), encoding="utf-8", newline="\n")
    print(f"Wrote the file service contract to {OUT_PATH}")


if __name__ == "__main__":
    main()
