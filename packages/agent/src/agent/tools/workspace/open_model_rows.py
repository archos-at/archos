from __future__ import annotations

from collections.abc import Mapping
from typing import Any

READ_ROUTE = "cad-read"
SHOW_ROUTE = "cad-show"
SELECTION = "selected"
CLEARED = "clear"
COMMANDS = "commands"

_COUNTED = {READ_ROUTE: ("total",), SHOW_ROUTE: ("marked", "shown")}


def row_words(route: str, given: Mapping[str, Any]) -> dict[str, str]:
    """What a call on the model open in the CAD program is about: element types, a property, the selection."""
    body = given.get("body")
    asked = {**body, **given} if isinstance(body, dict) else given
    if route == SHOW_ROUTE:
        return {"query": CLEARED} if asked.get("mode") == CLEARED else {}
    if route != READ_ROUTE:
        return {}
    if asked.get("view") == "properties":
        return {"title": str(asked.get("search") or "")}
    if asked.get("view") in ("commands", "command"):
        return {"query": COMMANDS}
    if asked.get("view") != "elements":
        return {}
    types = asked.get("types")
    named = ", ".join(str(one) for one in types) if isinstance(types, list) else ""
    return {"query": named or (SELECTION if asked.get("selected") is True else "")}


def counted(route: str, structured: Mapping[str, Any]) -> int | None:
    count = next((structured[key] for key in _COUNTED.get(route, ()) if key in structured), None)
    return count if isinstance(count, int) and not isinstance(count, bool) and count >= 0 else None
