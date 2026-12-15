from __future__ import annotations

from typing import Any

from agent.memory import presenting as memory
from agent.memory.notes import MEMORY_NOTE
from agent.memory.notes import NOTE_OF_SCOPE
from agent.memory.notes import SCOPE_OF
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


def _as_operation(arguments: dict[str, Any]) -> dict[str, Any]:
    given = _input(arguments)
    body = dict(given.get("body") or {}) if isinstance(given.get("body"), dict) else {}
    scope = str(body.pop("scope", "") or "")
    project_id = body.pop("projectId", None)
    kept = {key: value for key, value in given.items() if key not in ("params", "body")}
    params = {"params": {"id": project_id}} if project_id else {}
    rest = {key: value for key, value in arguments.items() if key != ASKED_SCOPE}
    return {**rest, "name": NOTE_OF_SCOPE.get(scope, MEMORY_NOTE), "input": {**kept, **params, "body": body}}


def _as_note(arguments: dict[str, Any]) -> dict[str, Any]:
    scope = SCOPE_OF[str(arguments.get("name"))]
    given = _input(arguments)
    params = given.get("params") if isinstance(given.get("params"), dict) else {}
    project = {"projectId": params["id"]} if scope == "project" and params.get("id") else {}
    kept = {key: value for key, value in given.items() if key not in ("params", "body")}
    body = {"scope": scope, **project, **(given.get("body") or {})}
    return {**arguments, "name": MEMORY_NOTE, "input": {**kept, "body": body}}


async def prepare_note(arguments: dict[str, Any]) -> dict[str, Any]:
    body = _input(arguments).get("body")
    scope = str(body.get("scope") or "") if isinstance(body, dict) else ""
    if scope not in PREPARE:
        from agent.tools.workspace.presenters import PresenterRefusal

        raise PresenterRefusal(UNKNOWN_SCOPE_RESULT)
    prepared = await PREPARE[scope](_as_operation(arguments))
    return {**_as_note(prepared), ASKED_SCOPE: scope}


async def present_note(result: ToolResult, arguments: dict[str, Any], outcome: dict[str, Any]) -> str:
    asked = str(arguments.get(ASKED_SCOPE) or "")
    return await PRESENT[asked](result, _as_operation(arguments), outcome)
