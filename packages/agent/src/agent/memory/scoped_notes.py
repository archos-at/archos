from __future__ import annotations

from typing import Any

from agent.memory import presenting as memory
from agent.tools.workspace.client import ToolResult

ASKED_SCOPE = "_askedScope"

UNKNOWN_SCOPE_RESULT = (
    "Error: nothing was saved. `scope` is personal (about the person asking), project (about this project) or "
    "organization (a convention for every project)."
)

PREPARE = {
    "project": memory.prepare_project_note,
    "organization": memory.prepare_office_note,
    "personal": memory.prepare_personal_note,
}

PRESENT = {
    "project": memory.present_project_note,
    "organization": memory.present_office_note,
    "personal": memory.present_personal_note,
}


def without_project_id(schema: dict[str, Any]) -> dict[str, Any]:
    properties = dict(schema.get("properties") or {})
    body = properties.get("body")
    if not isinstance(body, dict):
        return schema
    fields = {key: value for key, value in (body.get("properties") or {}).items() if key != "projectId"}
    return {**schema, "properties": {**properties, "body": {**body, "properties": fields}}}


def _input(arguments: dict[str, Any]) -> dict[str, Any]:
    given = arguments.get("input")
    return given if isinstance(given, dict) else {}


async def prepare_note(arguments: dict[str, Any]) -> dict[str, Any]:
    body = _input(arguments).get("body")
    scope = str(body.get("scope") or "") if isinstance(body, dict) else ""
    if scope not in PREPARE:
        from agent.tools.workspace.presenters import PresenterRefusal

        raise PresenterRefusal(UNKNOWN_SCOPE_RESULT)
    prepared = await PREPARE[scope](arguments)
    return {**prepared, ASKED_SCOPE: scope}


async def present_note(result: ToolResult, arguments: dict[str, Any], outcome: dict[str, Any]) -> str:
    asked = str(arguments.get(ASKED_SCOPE) or "")
    return await PRESENT[asked](result, arguments, outcome)
