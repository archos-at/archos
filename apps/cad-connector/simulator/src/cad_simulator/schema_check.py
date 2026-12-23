import json
from functools import cache
from importlib.resources import files
from typing import Any

from jsonschema import Draft202012Validator
from jsonschema.exceptions import best_match

BUNDLE: dict[str, Any] = json.loads((files("cad_simulator") / "tapir_schemas.json").read_text(encoding="utf-8"))
TAPIR_VERSION: str = BUNDLE["tapirVersion"]
FIELD_SELECTION = {"GetDetailsOfElements": ("DetailsOfElement", "fields")}


def _with_local_references(node: Any) -> Any:
    if isinstance(node, list):
        return [_with_local_references(one) for one in node]
    if not isinstance(node, dict):
        return node
    return {
        key: f"#/$defs/{value.removeprefix('#/')}" if key == "$ref" else _with_local_references(value)
        for key, value in node.items()
    }


DEFINITIONS = _with_local_references(BUNDLE["definitions"])


@cache
def _validator(command: str, side: str, optional_fields: bool) -> Draft202012Validator:
    schema = BUNDLE["commands"][command][side] or {"type": "object", "maxProperties": 0}
    definitions = DEFINITIONS
    if optional_fields:
        name = FIELD_SELECTION[command][0]
        definitions = {**DEFINITIONS, name: {**DEFINITIONS[name], "required": []}}
    return Draft202012Validator({**_with_local_references(schema), "$defs": definitions})


def is_known(command: str) -> bool:
    return command in BUNDLE["commands"]


def available_since(command: str) -> int:
    return BUNDLE["commands"][command]["since"]


def quantity_names(kind: str) -> list[str]:
    return BUNDLE["definitions"][f"{kind}Quantities"]["required"]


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
