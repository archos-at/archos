from __future__ import annotations

from collections.abc import Mapping
from typing import TYPE_CHECKING
from typing import Any

from agent.common.action_rows import ActionRow
from agent.common.door_operations import FILES_BROWSE
from agent.common.door_operations import FILES_BROWSE_VALUE
from agent.common.door_operations import FILES_BROWSE_VALUES
from agent.common.door_operations import FILES_LISTING_TOOL
from agent.common.door_operations import files_browse_member
from agent.common.door_operations import listing_arguments
from agent.common.estate_paths import action_place
from agent.common.estate_paths import asked_document
from agent.common.estate_paths import is_server_path
from agent.common.estate_paths import server_documents
from agent.common.tool_facts import note_file_links
from agent.knowledge.search_door import presenting_grounded
from agent.tools import door_records

if TYPE_CHECKING:
    from agent.tools.workspace.client import ToolResult

FILES_BROWSE_OPERATION = FILES_BROWSE

PASSAGE_READ_OPERATION = "passage-read"

PASSAGE_READ_TOOL = "read_passage"


def _how(given: Mapping[str, Any]) -> str:
    how = given.get(FILES_BROWSE_VALUE)
    return how if isinstance(how, str) and how in FILES_BROWSE_VALUES else "list"


def _given(arguments: Mapping[str, Any]) -> dict[str, Any]:
    given = arguments.get("input")
    return given if isinstance(given, dict) else {}


def _handle(arguments: dict[str, Any]) -> str:
    member = files_browse_member(_given(arguments))
    return member.name if member is not None else FILES_BROWSE_VALUES["list"].name


def _listing_row(given: Mapping[str, Any]) -> ActionRow:
    listed = listing_arguments(given)
    target = str(listed.get("revisions_of") or listed.get("folder") or "").strip().strip("/")
    return ActionRow("list", target=target, query=listed.get("name_contains"), shelf=listed.get("shelf"))


def _paths(given: Mapping[str, Any]) -> list[str]:
    paths = given.get("paths")
    named = [given.get("path"), *(paths if isinstance(paths, list) else [])]
    return [path.strip() for path in named if isinstance(path, str) and path.strip()]


def _on_the_server(given: Mapping[str, Any]) -> bool:
    return any(is_server_path(path) for path in _paths(given))


def _server_row(given: Mapping[str, Any]) -> ActionRow:
    how = _how(given)
    paths = _paths(given)
    pattern = str(given.get("pattern") or "").strip()
    if how == "read":
        return ActionRow("read", **server_documents(paths))
    place = action_place(paths[0])
    if how == "grep":
        return ActionRow("search", query=pattern, mode=str(given.get("mode") or "exact"), **place)
    return ActionRow("list", query=pattern or None, **place)


def files_row(given: Mapping[str, Any]) -> ActionRow:
    if _on_the_server(given):
        return _server_row(given)
    if _handle({"input": dict(given)}) == FILES_LISTING_TOOL:
        return _listing_row(given)
    how = _how(given)
    path = str(given.get("path") or "").strip() or None
    pattern = str(given.get("pattern") or "").strip()
    if how == "read":
        return ActionRow("read", target=asked_document(path))
    if how == "grep":
        return ActionRow("search", query=pattern, mode=str(given.get("mode") or "exact"), **action_place(path))
    if how == "glob":
        return ActionRow("list", query=pattern, **action_place(path))
    return ActionRow("list", **action_place(path or "/"))


def passage_row(given: Mapping[str, Any]) -> ActionRow:
    clause = str(given.get("clause") if given.get("clause") is not None else "").strip().strip(".")
    pages = str(given.get("pages") or given.get("page") or "").strip()
    target = str(given.get("document") or given.get("citation") or "").strip()
    return ActionRow("read", target=target, pages=f"Pkt. {clause}" if clause else (pages or None))


_present_found = presenting_grounded(_handle)

LISTING_HANDLES = frozenset({"ls", "glob", FILES_LISTING_TOOL})


async def present_files(result: ToolResult, arguments: dict[str, Any], observed: dict[str, Any]) -> str:
    if _on_the_server(_given(arguments)) and not result.is_error:
        from agent.tools.workspace.app_links import app_links_in  # the workspace tools import this door

        note_file_links(app_links_in(result.structured))
    if _handle(arguments) in LISTING_HANDLES or _on_the_server(_given(arguments)):
        return await door_records.present(result, arguments, observed)
    return await _present_found(result, arguments, observed)


present_passage = presenting_grounded(lambda _arguments: PASSAGE_READ_TOOL)
