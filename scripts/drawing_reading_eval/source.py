from __future__ import annotations

import re
from dataclasses import dataclass
from pathlib import Path
from typing import Any

REPO_ROOT = Path(__file__).resolve().parents[2]
SERVICE = REPO_ROOT / "apps" / "files" / "service" / "src"
UNDERSTANDING = SERVICE / "read" / "understanding"
DESCRIBE = UNDERSTANDING / "describe.rs"
TRANSCRIBE = UNDERSTANDING / "transcribe.rs"
LOOK = UNDERSTANDING / "look.rs"
TITLE_BLOCK = UNDERSTANDING / "title_block.rs"
PROVIDER = SERVICE / "outside" / "provider.rs"

ESCAPES = {"n": "\n", "t": "\t", "r": "\r", '"': '"', "'": "'", "\\": "\\", "0": "\0"}


def _decoded(body: str) -> str:
    out: list[str] = []
    at = 0
    while at < len(body):
        char = body[at]
        if char != "\\":
            out.append(char)
            at += 1
            continue
        follower = body[at + 1]
        if follower == "\n":
            at += 2
            while at < len(body) and body[at] in " \t\n\r":
                at += 1
        elif follower == "u":
            end = body.index("}", at)
            out.append(chr(int(body[at + 3 : end], 16)))
            at = end + 1
        else:
            out.append(ESCAPES[follower])
            at += 2
    return "".join(out)


def string_constant(path: Path, name: str) -> str:
    found = re.search(rf'const {re.escape(name)}: &str = "((?:[^"\\]|\\.)*)";', path.read_text(encoding="utf-8"), re.S)
    if found is None:
        raise LookupError(f"no string constant {name} in {path}")
    return _decoded(found.group(1))


def number_constant(path: Path, name: str) -> float:
    found = re.search(rf"const {re.escape(name)}: \w+ = ([0-9_.]+);", path.read_text(encoding="utf-8"))
    if found is None:
        raise LookupError(f"no number constant {name} in {path}")
    return float(found.group(1).replace("_", ""))


def string_array(path: Path, name: str) -> list[str]:
    found = re.search(rf"const {re.escape(name)}: \[&str; \d+\] =\s*\[(.*?)\];", path.read_text(encoding="utf-8"), re.S)
    if found is None:
        raise LookupError(f"no string array {name} in {path}")
    return re.findall(r'"([^"]*)"', found.group(1))


def _block(path: Path, opener: str) -> str:
    text = path.read_text(encoding="utf-8")
    start = text.find(opener)
    if start < 0:
        raise LookupError(f"no `{opener}` in {path}")
    body_start = text.index("{", start) + 1
    return text[body_start : text.index("\n}", body_start)]


def _snake(name: str) -> str:
    return re.sub(r"(?<=[a-z0-9])([A-Z])", r"_\1", name).lower()


def enum_variants(path: Path, name: str) -> list[str]:
    variants: list[str] = []
    renamed: str | None = None
    for line in _block(path, f"pub(crate) enum {name} ").splitlines():
        line = line.strip()
        rename = re.match(r'#\[serde\(rename = "([^"]+)"\)\]', line)
        if rename:
            renamed = rename.group(1)
        elif re.match(r"^[A-Z]\w*,$", line):
            variants.append(renamed or _snake(line[:-1]))
            renamed = None
    return variants


@dataclass(frozen=True)
class Field:
    name: str
    rust_type: str
    description: str | None


def struct_fields(path: Path, name: str) -> list[Field]:
    fields: list[Field] = []
    description: str | None = None
    renamed: str | None = None
    for line in _block(path, f"pub(crate) struct {name} ").splitlines():
        line = line.strip()
        described = re.match(r'#\[schemars\(description = "([^"]+)"\)\]', line)
        rename = re.match(r'#\[serde\(rename = "([^"]+)"\)\]', line)
        field = re.match(r"pub\(crate\) (\w+): (.+),$", line)
        if described:
            description = described.group(1)
        elif rename:
            renamed = rename.group(1)
        elif field:
            fields.append(Field(renamed or field.group(1), field.group(2), description))
            description = renamed = None
    return fields


ENUMS = {"RegionKind": DESCRIBE, "ReadFrom": DESCRIBE}
STRUCTS = {
    "Depiction": DESCRIBE,
    "Region": DESCRIBE,
    "Quantity": DESCRIBE,
    "TitleBlock": TITLE_BLOCK,
    "Frame": TITLE_BLOCK,
}
SCALARS = {
    "String": {"type": "string"},
    "f32": {"type": "number"},
    "f64": {"type": "number"},
    "bool": {"type": "boolean"},
}


def _type_schema(rust_type: str) -> dict[str, Any]:
    if rust_type in SCALARS:
        return dict(SCALARS[rust_type])
    if rust_type in ENUMS or rust_type in STRUCTS:
        return {"$ref": f"#/$defs/{rust_type}"}
    inner = re.fullmatch(r"(Option|Vec)<(.+)>", rust_type)
    if inner is None:
        raise LookupError(f"no schema for the Rust type {rust_type}")
    wrapper, held = inner.groups()
    if wrapper == "Vec":
        return {"type": "array", "items": _type_schema(held)}
    if held in SCALARS:
        return {"type": [SCALARS[held]["type"], "null"]}
    return {"anyOf": [_type_schema(held), {"type": "null"}]}


def _object_schema(name: str) -> dict[str, Any]:
    properties: dict[str, Any] = {}
    for field in struct_fields(STRUCTS[name], name):
        schema = _type_schema(field.rust_type)
        if field.description:
            schema = {"description": field.description, **schema}
        properties[field.name] = schema
    return {"type": "object", "properties": properties, "required": list(properties), "additionalProperties": False}


def depiction_schema() -> dict[str, Any]:
    definitions: dict[str, Any] = {
        name: {"type": "string", "enum": enum_variants(path, name)} for name, path in ENUMS.items()
    }
    definitions |= {name: _object_schema(name) for name in STRUCTS if name != "Depiction"}
    return {**_object_schema("Depiction"), "$defs": definitions}


def describe_prompt() -> tuple[str, str, str]:
    return (
        string_constant(DESCRIBE, "INSTRUCTIONS"),
        string_constant(DESCRIBE, "LETTERED"),
        string_constant(DESCRIBE, "UNLETTERED"),
    )


def transcribe_prompt() -> str:
    return string_constant(TRANSCRIBE, "INSTRUCTIONS")
