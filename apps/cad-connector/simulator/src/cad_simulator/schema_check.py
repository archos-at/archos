import hashlib
import json
import re
from collections.abc import Mapping
from dataclasses import dataclass
from functools import cache
from pathlib import Path
from typing import Any

from jsonschema import Draft202012Validator
from jsonschema.exceptions import best_match

PINS = Path(__file__).resolve().parents[4] / "archicad-addon" / "addon.json"
TAPIR_PIN: dict[str, Any] = json.loads(PINS.read_text(encoding="utf-8"))["tapir"]
TAPIR_VERSION: str = TAPIR_PIN["version"]
SCHEMA_PINS: dict[str, dict[str, str]] = {
    TAPIR_VERSION: TAPIR_PIN["schemaSha256"],
    **TAPIR_PIN["olderSchemaSha256"],
}
SCHEMA_FOLDER = Path.home() / ".cache" / "tapir-schemas"
FETCH_STEP = "task setup, or python3 apps/archicad-addon/tools/fetch.py tapir-schemas"
SINCE = re.compile(r"Available from Archicad (\d\d)")
FIRST_ARCHICAD = 25
ANSWERED_AND_NOT_LISTED = ("HatchDetails", "LineDetails", "ArcDetails", "SplineDetails")
"""Tapir defines these and answers them, and its answer schema leaves them out."""
FIELD_SELECTION = {"GetDetailsOfElements": ("DetailsOfElement", "fields")}


class SchemasNotFetched(RuntimeError):
    pass


def published(folder: Path, name: str, version: str = TAPIR_VERSION) -> Any:
    path = folder / name
    if not path.is_file():
        raise SchemasNotFetched(
            f"Tapir {version}'s {name}, which every request and answer of the simulator is checked against, "
            f"is not in {folder}. Fetch it once: {FETCH_STEP}"
        )
    content = path.read_bytes()
    if hashlib.sha256(content).hexdigest() != SCHEMA_PINS[version][name]:
        raise SchemasNotFetched(f"{path} is not the {name} pinned in {PINS}. Delete it, then: {FETCH_STEP}")
    return json.loads(content.decode("utf-8").partition("=")[2].strip().removesuffix(";"))


def _with_local_references(node: Any) -> Any:
    if isinstance(node, list):
        return [_with_local_references(one) for one in node]
    if not isinstance(node, dict):
        return node
    return {
        key: f"#/$defs/{value.removeprefix('#/')}" if key == "$ref" else _with_local_references(value)
        for key, value in node.items()
    }


@dataclass(frozen=True)
class PublishedSchemas:
    commands: Mapping[str, dict]
    definitions: Mapping[str, Any]


@cache
def schemas_of(version: str) -> PublishedSchemas:
    folder = SCHEMA_FOLDER / version
    groups = published(folder, "command_definitions.js", version)
    definitions = _with_local_references(published(folder, "common_schema_definitions.js", version))
    definitions["TypeSpecificDetails"]["oneOf"] += [{"$ref": f"#/$defs/{one}"} for one in ANSWERED_AND_NOT_LISTED]
    return PublishedSchemas({one["name"]: one for group in groups for one in group["commands"]}, definitions)


def pinned(version: str | None) -> str:
    return version if version in SCHEMA_PINS else TAPIR_VERSION


COMMANDS = schemas_of(TAPIR_VERSION).commands
DEFINITIONS = schemas_of(TAPIR_VERSION).definitions


@cache
def _validator(version: str, command: str, side: str, optional_fields: bool) -> Draft202012Validator:
    schemas = schemas_of(version)
    schema = schemas.commands[command].get(f"{side}Scheme") or {"type": "object", "maxProperties": 0}
    definitions = schemas.definitions
    if optional_fields:
        name = FIELD_SELECTION[command][0]
        definitions = {**definitions, name: {**definitions[name], "required": []}}
    return Draft202012Validator({**_with_local_references(schema), "$defs": definitions})


def input_schema(command: str, version: str = TAPIR_VERSION) -> dict:
    schemas = schemas_of(version)
    schema = schemas.commands[command].get("inputScheme") or {"type": "object", "maxProperties": 0}
    return {**_with_local_references(schema), "$defs": schemas.definitions}


@cache
def available_since(command: str, version: str = TAPIR_VERSION) -> int | None:
    """The first Archicad that this Tapir has the command in, or None where it has not got it."""
    known = schemas_of(version).commands.get(command)
    if known is None:
        return None
    since = SINCE.search(known["description"])
    return int(since[1]) if since else FIRST_ARCHICAD


def quantity_names(kind: str) -> list[str]:
    return DEFINITIONS[f"{kind}Quantities"]["required"]


def input_problem(command: str, parameters: dict, version: str = TAPIR_VERSION) -> str | None:
    return _problem(_validator(version, command, "input", False), parameters)


def output_problem(command: str, parameters: dict, answer: dict, version: str = TAPIR_VERSION) -> str | None:
    selects_fields = command in FIELD_SELECTION and FIELD_SELECTION[command][1] in parameters
    return _problem(_validator(version, command, "output", selects_fields), answer)


def _problem(validator: Draft202012Validator, document: dict) -> str | None:
    error = best_match(validator.iter_errors(document))
    if error is None:
        return None
    return f"{error.json_path}: {error.message}"[:600]
