from __future__ import annotations

import json
from functools import cache
from pathlib import Path
from typing import Any

MERGED_ROUTES_PATH = Path(__file__).with_name("merged_routes.json")

OFFICE_SHELF = "office_shelf"

PERSONAL_SHELF = "personal"

SHELF = "shelf"

SHELF_ROUTES = {OFFICE_SHELF: "office", PERSONAL_SHELF: "personal"}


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
        shelf = given.get(SHELF) or (params.get("id") if isinstance(params, dict) else None)
        return routes.get(SHELF_ROUTES.get(shelf, "project")) or name
    return routes or name


MergedCall = tuple[str, dict[str, str]]


def _value_calls(name: str, picked: dict[str, str], routes: str | dict[str, str]) -> dict[str, MergedCall]:
    if isinstance(routes, str):
        return {routes: (name, picked)}
    on_shelves = {routes[key]: (name, {**picked, SHELF: shelf}) for shelf, key in SHELF_ROUTES.items() if key in routes}
    return {routes["project"]: (name, picked), **on_shelves}


@cache
def _merged_names() -> dict[str, MergedCall]:
    return {
        route: call
        for name, operation in merged_operations().items()
        for value, routes in operation["routes"].items()
        for route, call in _value_calls(name, {operation["discriminator"]: value}, routes).items()
    }


def merged_call(route: str, input: dict[str, Any]) -> tuple[str, dict[str, Any]]:  # noqa: A002 - the door's own argument name
    merged = None if route in merged_operations() else _merged_names().get(route)
    if merged is None:
        return route, input
    name, picked = merged
    return name, {**picked, **{key: value for key, value in input.items() if key not in picked}}


def _call_parts(arguments: dict[str, Any]) -> tuple[str, dict[str, Any]]:
    given = arguments.get("input")
    return str(arguments.get("name") or "").strip(), given if isinstance(given, dict) else {}


def as_merged_call(arguments: dict[str, Any]) -> dict[str, Any]:
    route, given = _call_parts(arguments)
    name, sent = merged_call(route, given)
    return arguments if name == route else {**arguments, "name": name, "input": sent}


def as_route_call(arguments: dict[str, Any]) -> dict[str, Any]:
    name, given = _call_parts(arguments)
    if _routes(name, given) is None:
        return arguments
    picked = (merged_operations()[name]["discriminator"], SHELF)
    kept = {key: value for key, value in given.items() if key not in picked}
    return {**arguments, "name": route_of(name, given), "input": kept}
