from __future__ import annotations

import json
from functools import cache
from pathlib import Path
from typing import Any

ROOT = next(path for path in Path(__file__).resolve().parents if (path / "Taskfile.yml").is_file())
FIXTURES = ROOT / "apps" / "workspace" / "tests" / "fixtures"


@cache
def _exposure() -> dict[str, dict[str, Any]]:
    return json.loads((FIXTURES / "exposure.json").read_text(encoding="utf-8"))["operations"]


@cache
def _catalog() -> list[dict[str, Any]]:
    return json.loads((FIXTURES / "workspace" / "catalog.json").read_text(encoding="utf-8"))["operations"]


def exposure_of_route(name: str) -> dict[str, Any] | None:
    """The exposure row a route runs under: its own, or that of the merged operation's value it is."""
    rows = _exposure()
    if name in rows:
        return rows[name]
    return next((row for row in rows.values() if name in (row.get("routes") or ())), None)


def callable_names() -> set[str]:
    """Every name call-operation answers: the catalog's operations and the routes behind their values."""
    names = {op["name"] for op in _catalog()}
    for op in _catalog():
        for variant in (op.get("variants") or {}).values():
            names.update(variant["routes"].values())
    return names


def route_input_schema(name: str) -> dict[str, Any]:
    """The input a route takes when called by its own name: a value's schema without the discriminator."""
    for op in _catalog():
        if op["name"] == name and not op.get("variants"):
            return json.loads(op["describe"])["inputSchema"]
    for op in _catalog():
        for variant in (op.get("variants") or {}).values():
            if name in variant["routes"].values():
                schema = json.loads(variant["describe"])["inputSchema"]
                key = op["discriminator"]
                return {
                    **schema,
                    "properties": {k: v for k, v in schema["properties"].items() if k != key},
                    "required": [k for k in schema.get("required", []) if k != key],
                }
    raise KeyError(f"{name} is neither an operation nor a value's route in the catalog fixture")
