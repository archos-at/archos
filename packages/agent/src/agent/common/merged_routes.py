from __future__ import annotations

import json
from functools import cache
from pathlib import Path
from typing import Any

MERGED_ROUTES_PATH = Path(__file__).with_name("merged_routes.json")

OFFICE_SHELF = "office_shelf"

_ROUTE_INPUT_FIELDS = ("params", "query", "body")


@cache
def merged_operations() -> dict[str, dict[str, Any]]:
    return json.loads(MERGED_ROUTES_PATH.read_text(encoding="utf-8"))["operations"]


def _routes(name: str, given: dict[str, Any]) -> str | dict[str, str] | None:
    operation = merged_operations().get(name)
    if operation is None:
        return None
    value = given.get(operation["discriminator"], operation["defaultValue"])
    return operation["routes"].get(value) if isinstance(value, str) else None


def route_of(name: str, given: Any) -> str:
    given = given if isinstance(given, dict) else {}
    routes = _routes(name, given)
    if isinstance(routes, dict):
        params = given.get("params")
        shelf = given.get("shelf") or (params.get("id") if isinstance(params, dict) else None)
        return routes["office"] if shelf == OFFICE_SHELF else routes["project"]
    return routes or name


def as_route_call(arguments: dict[str, Any]) -> dict[str, Any]:
    name = str(arguments.get("name") or "").strip()
    given = arguments.get("input") if isinstance(arguments.get("input"), dict) else {}
    route = _routes(name, given)
    if not isinstance(route, str):
        return arguments
    kept = {field: given[field] for field in _ROUTE_INPUT_FIELDS if field in given}
    return {**arguments, "name": route, "input": kept}
