import hashlib
import json
import re
from functools import cache
from pathlib import Path
from typing import Any

from jsonschema import Draft202012Validator
from jsonschema.exceptions import best_match

PINS = Path(__file__).resolve().parents[4] / "archicad-addon" / "addon.json"
TAPIR_PIN: dict[str, Any] = json.loads(PINS.read_text(encoding="utf-8"))["tapir"]
TAPIR_VERSION: str = TAPIR_PIN["version"]
SCHEMA_FOLDER = Path.home() / ".cache" / "tapir-schemas" / TAPIR_VERSION
FETCH_STEP = "task setup, or python3 apps/archicad-addon/tools/fetch.py tapir-schemas"
SINCE = re.compile(r"Available from Archicad (\d\d)")
FIRST_ARCHICAD = 25
ANSWERED_AND_NOT_LISTED = ("HatchDetails", "LineDetails", "ArcDetails", "SplineDetails")
"""Tapir 3.1.0 defines these and answers them, and its answer schema leaves them out."""
FIELD_SELECTION = {"GetDetailsOfElements": ("DetailsOfElement", "fields")}


class SchemasNotFetched(RuntimeError):
    pass


def published(folder: Path, name: str) -> Any:
    path = folder / name
    if not path.is_file():
        raise SchemasNotFetched(
            f"Tapir {TAPIR_VERSION}'s {name}, which every request and answer of the simulator is checked against, "
            f"is not in {folder}. Fetch it once: {FETCH_STEP}"
        )
    content = path.read_bytes()
    if hashlib.sha256(content).hexdigest() != TAPIR_PIN["schemaSha256"][name]:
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


COMMANDS: dict[str, dict] = {
    command["name"]: command
    for group in published(SCHEMA_FOLDER, "command_definitions.js")
    for command in group["commands"]
}
DEFINITIONS: dict[str, Any] = _with_local_references(published(SCHEMA_FOLDER, "common_schema_definitions.js"))
DEFINITIONS["TypeSpecificDetails"]["oneOf"] += [{"$ref": f"#/$defs/{one}"} for one in ANSWERED_AND_NOT_LISTED]


@cache
def _validator(command: str, side: str, optional_fields: bool) -> Draft202012Validator:
    schema = COMMANDS[command].get(f"{side}Scheme") or {"type": "object", "maxProperties": 0}
    definitions = DEFINITIONS
    if optional_fields:
        name = FIELD_SELECTION[command][0]
        definitions = {**DEFINITIONS, name: {**DEFINITIONS[name], "required": []}}
    return Draft202012Validator({**_with_local_references(schema), "$defs": definitions})


@cache
def available_since(command: str) -> int:
    since = SINCE.search(COMMANDS[command]["description"])
    return int(since[1]) if since else FIRST_ARCHICAD


def quantity_names(kind: str) -> list[str]:
    return DEFINITIONS[f"{kind}Quantities"]["required"]


def input_problem(command: str, parameters: dict) -> str | None:
    return _problem(_validator(command, "input", False), parameters)


def output_problem(command: str, parameters: dict, answer: dict) -> str | None:
    selects_fields = command in FIELD_SELECTION and FIELD_SELECTION[command][1] in parameters
    return _problem(_validator(command, "output", selects_fields), answer)


def _problem(validator: Draft202012Validator, document: dict) -> str | None:
    error = best_match(validator.iter_errors(document))
    if error is None:
        return None
    return f"{error.json_path}: {error.message}"[:600]
