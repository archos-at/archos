from __future__ import annotations

from collections.abc import Mapping
from typing import Any

from agent.common.action_rows import ActionRow
from agent.common.estate_paths import is_server_path
from agent.common.estate_paths import server_documents
from agent.common.search_row import search_row_fields

from .named_document import announced_name

DRAWING_MEASURING: frozenset[str] = frozenset(
    {"clearance", "distance", "path", "area", "room", "rooms_detected", "count"}
)


def ifc_row(given: Mapping[str, Any]) -> ActionRow:
    about = given.get("measure") or given.get("relation") or given.get("mode") or given.get("kind") or ""
    return ActionRow(
        "model",
        query=f"{given.get('operation') or ''} {about}".strip(),
        target=str(given.get("model_name") or "").strip(),
    )


def dxf_row(given: Mapping[str, Any]) -> ActionRow:
    about = given.get("parcel") or given.get("query") or ""
    return ActionRow(
        "model",
        query=f"dxf {given.get('operation') or ''} {about}".strip(),
        target=announced_name(given.get("document")),
    )


def drawing_row(given: Mapping[str, Any]) -> ActionRow:
    operation = str(given.get("operation") or "")
    verb = "measure" if operation in DRAWING_MEASURING else "read"
    return ActionRow(
        verb,
        query=f"drawing {operation} p.{given.get('page') or 1}",
        target=announced_name(given.get("document")),
        pages=str(given.get("page") or 1),
    )


def look_row(given: Mapping[str, Any]) -> ActionRow:
    document = given.get("document")
    seen = server_documents([document]) if is_server_path(document) else {"target": announced_name(document)}
    return ActionRow("look", pages=str(given.get("page") or 1), **seen)


def search_row(given: Mapping[str, Any]) -> ActionRow:
    fields = search_row_fields(
        str(given.get("query") or ""),
        given.get("match"),
        given.get("folder"),
        given.get("file_name"),
        given.get("shelf"),
    )
    return ActionRow("search", **fields)
