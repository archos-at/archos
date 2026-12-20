from __future__ import annotations

from collections.abc import Mapping
from typing import Any

from agent.common.action_rows import ActionRow
from agent.common.search_row import search_row_fields

DRAWING_MEASURING: frozenset[str] = frozenset(
    {"clearance", "distance", "path", "area", "room", "rooms_detected", "count"}
)


def ifc_row(given: Mapping[str, Any]) -> ActionRow:
    about = given.get("measure") or given.get("relation") or given.get("mode") or given.get("kind") or ""
    return ActionRow("model", query=f"{given.get('operation') or ''} {about}".strip())


def dxf_row(given: Mapping[str, Any]) -> ActionRow:
    about = given.get("parcel") or given.get("query") or ""
    return ActionRow("model", query=f"dxf {given.get('operation') or ''} {about}".strip())


def drawing_row(given: Mapping[str, Any]) -> ActionRow:
    operation = str(given.get("operation") or "")
    verb = "measure" if operation in DRAWING_MEASURING else "read"
    return ActionRow(verb, query=f"drawing {operation} p.{given.get('page') or 1}")


def look_row(given: Mapping[str, Any]) -> ActionRow:
    return ActionRow("look", target=str(given.get("document") or "").strip(), pages=str(given.get("page") or 1))


def search_row(given: Mapping[str, Any]) -> ActionRow:
    fields = search_row_fields(
        str(given.get("query") or ""),
        given.get("match"),
        given.get("folder"),
        given.get("file_name"),
        given.get("shelf"),
    )
    return ActionRow("search", **fields)
