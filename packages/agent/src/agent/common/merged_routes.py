from __future__ import annotations

import json
from functools import cache
from pathlib import Path
from typing import Any

MERGED_ROUTES_PATH = Path(__file__).with_name("merged_routes.json")
COMMAND_POLICY_PATH = Path(__file__).with_name("command_policy.json")

OFFICE_SHELF = "office_shelf"

PERSONAL_SHELF = "personal"

SHELF = "shelf"

SHELF_ROUTES = {OFFICE_SHELF: "office", PERSONAL_SHELF: "personal"}


SLOTS = ("params", "query", "body")

_TOP_WORDS = ("ifMatch", "idempotencyKey")


@cache
def _generated() -> dict[str, dict[str, Any]]:
    return json.loads(MERGED_ROUTES_PATH.read_text(encoding="utf-8"))


def merged_operations() -> dict[str, dict[str, Any]]:
    return _generated()["operations"]


def _place_of(name: str, places: dict[str, Any]) -> tuple[str, str] | None:
    renamed = {shown: tuple(place.split(".", 1)) for shown, place in places.get("renamed", {}).items()}
    if name in renamed:
        return renamed[name]
    for slot in ("params", "query"):
        if name in places.get(slot, ()):
            return slot, name
    by_slot_name = next((place for place in renamed.values() if place[1] == name), None)
    return by_slot_name or (("body", name) if places.get("body") else None)


def _is_slot(name: str, value: Any) -> bool:
    return name in SLOTS and (isinstance(value, dict) or (name == "body" and isinstance(value, list)))


def in_slots(route: str, given: dict[str, Any]) -> dict[str, Any]:
    places = _generated()["places"].get(route)
    if places is None:
        return given
    placed = {
        name: dict(value) if isinstance(value, dict) else value
        for name, value in given.items()
        if _is_slot(name, value)
    }
    for name, value in given.items():
        if _is_slot(name, value):
            continue
        place = None if name in _TOP_WORDS else _place_of(name, places)
        held = placed.setdefault(place[0], {}) if place else None
        if place is None or not isinstance(held, dict) or held.get(place[1], value) != value:
            placed[name] = value
        else:
            held[place[1]] = value
    return placed


def _routes(name: str, given: dict[str, Any]) -> str | dict[str, str] | None:
    operation = merged_operations().get(name)
    if operation is None:
        return None
    value = given.get(operation["discriminator"], operation["defaultValue"])
    return operation["routes"].get(value) if isinstance(value, str) else None


@cache
def _reads() -> frozenset[str]:
    return frozenset(_generated()["reads"])


@cache
def _model_starting() -> frozenset[str]:
    return frozenset(_generated()["startsModel"])


def only_reads(name: str, given: Any) -> bool:
    return route_of(name, given) in _reads()


@cache
def _answering() -> frozenset[str]:
    return frozenset(_generated()["answersOnly"])


def only_answers(name: str, given: Any) -> bool:
    """A read that also shows the person nothing and proposes nothing to them."""
    return route_of(name, given) in _answering() and _command_answers(name, given)


@cache
def _command_access() -> dict[str, dict[str, str]]:
    return json.loads(COMMAND_POLICY_PATH.read_text(encoding="utf-8"))


def _asked_command(name: str, given: Any) -> tuple[str, Any] | None:
    call = as_route_call({"name": name, "input": given})
    asked = call["input"].get("body")
    runs_one = call["name"] in _command_access() and isinstance(asked, dict) and asked.get("view") == "call"
    return (call["name"], asked.get("name")) if runs_one else None


def _command_answers(name: str, given: Any) -> bool:
    asked = _asked_command(name, given)
    return asked is None or _command_access()[asked[0]].get(str(asked[1])) == "read"


def unknown_name(name: str, given: Any) -> str | None:
    """The operation, command or variant that does not exist, as it was written."""
    command = _asked_command(name, given)
    if command is not None:
        return None if str(command[1]) in _command_access()[command[0]] else str(command[1])
    route = route_of(name, given)
    if route in merged_operations():
        return f"{route} without a valid `{merged_operations()[route]['discriminator']}` at the top of `input`"
    return None if route in _generated()["places"] or route in _reads() else route


def answered_in_turn(name: str, given: Any) -> bool:
    return route_of(name, given) in _generated()["answeredInTurn"]


def starts_model(name: str, given: Any) -> bool:
    return route_of(name, given) in _model_starting()


def route_of(name: str, given: Any) -> str:
    given = given if isinstance(given, dict) else {}
    routes = _routes(name, given)
    if isinstance(routes, dict):
        params = given.get("params")
        shelf = given.get(SHELF) or (params.get("id") if isinstance(params, dict) else None) or given.get("id")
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


def input_in_slots(arguments: dict[str, Any]) -> dict[str, Any]:
    name, given = _call_parts(arguments)
    if _routes(name, given) is None:
        return in_slots(name, given)
    picked = (merged_operations()[name]["discriminator"], SHELF)
    chosen = {key: given[key] for key in picked if key in given}
    return {**chosen, **as_route_call(arguments)["input"]}


def as_route_call(arguments: dict[str, Any]) -> dict[str, Any]:
    name, given = _call_parts(arguments)
    route = route_of(name, given)
    picked = (merged_operations()[name]["discriminator"], SHELF) if _routes(name, given) is not None else ()
    kept = {key: value for key, value in given.items() if key not in picked}
    return {**arguments, "name": route, "input": in_slots(route, kept)}
