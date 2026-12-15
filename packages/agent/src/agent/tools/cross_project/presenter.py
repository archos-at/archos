from __future__ import annotations

import logging
from typing import Any

from agent.common.tool_declaration import Source
from agent.knowledge.restricted_use import current_cross_project_turn
from agent.tools.workspace.client import ToolResult

from .hit_judge import HitVerdicts
from .hit_judge import judge_hits
from .lookup_rendering import render_brief
from .lookup_rendering import render_find
from .lookup_rendering import render_search
from .observation import lookup_observation
from .observation import observe
from .source_hits import _usable_hits

logger = logging.getLogger(__name__)

CROSS_PROJECT_SEARCH = "cross-project-search"
CROSS_PROJECT_PROJECTS = "cross-project-projects"
CROSS_PROJECT_BRIEF = "cross-project-brief"

ACTIONS = {CROSS_PROJECT_SEARCH: "search", CROSS_PROJECT_PROJECTS: "find", CROSS_PROJECT_BRIEF: "brief"}

LOOKUP_EVIDENCE = Source(source="knowledge_layer", records=True)

AUDIENCE_CHANGED = "CROSS_PROJECT_AUDIENCE_CHANGED"

NOT_FOUND = (
    "This project does not exist, or not everyone who reads this chat may open it. Use a project id from "
    "`<reference_projects>`, a hit or cross-project-projects through workspace__call."
)

_ORDERED_SCOPES = ("similar", "closed")


def _body(arguments: dict[str, Any]) -> dict[str, Any]:
    body = (arguments.get("input") or {}).get("body")
    return body if isinstance(body, dict) else {}


def without_order(schema: dict[str, Any]) -> dict[str, Any]:
    properties = dict(schema.get("properties") or {})
    body = properties.get("body")
    if not isinstance(body, dict):
        return schema
    fields = {key: value for key, value in (body.get("properties") or {}).items() if key != "order"}
    return {**schema, "properties": {**properties, "body": {**body, "properties": fields}}}


async def prepare_search(arguments: dict[str, Any]) -> dict[str, Any]:
    body = {key: value for key, value in _body(arguments).items() if key != "order"}
    turn = current_cross_project_turn()
    order = list(turn.reference_order) if turn is not None else []
    if order and body.get("scope", "similar") in _ORDERED_SCOPES:
        body["order"] = order
    return {**arguments, "input": {**(arguments.get("input") or {}), "body": body}}


async def prepare_lookup(arguments: dict[str, Any]) -> dict[str, Any]:
    return arguments


def _refused(result: ToolResult) -> tuple[str, str]:
    problem = result.problem or {}
    if problem.get("code") == AUDIENCE_CHANGED:
        return f"Not possible: {problem.get('detail') or result.text}", "audience_changed"
    if problem.get("status") == 404:
        return NOT_FOUND, "not_found"
    return result.text, str(problem.get("code") or "refused")


async def _judge(query: str, body: dict[str, Any]) -> HitVerdicts | None:
    try:
        return await judge_hits(query, _usable_hits(body))
    except Exception:  # noqa: BLE001 — a judgement is worth less than the lookup
        logger.debug("Cross-project hit judge failed", exc_info=True)
        return None


async def _rendered(action: str, request: dict[str, Any], body: dict[str, Any]) -> tuple[str, dict[str, Any]]:
    facts = request.get("projectFacts") if isinstance(request.get("projectFacts"), dict) else None
    if action == "search":
        verdicts = await _judge(str(request.get("query") or "").strip(), body)
        return render_search(body, verdicts, facts), lookup_observation(action, body, verdicts)
    if action == "find":
        return render_find(body, facts), lookup_observation(action, body)
    return render_brief(body), lookup_observation(action, body)


async def present_lookup(result: ToolResult, arguments: dict[str, Any], outcome: dict[str, Any]) -> str:
    action = ACTIONS.get(str(arguments.get("name") or ""), "search")
    request = _body(arguments)
    if result.is_error or not isinstance(result.structured, dict):
        text, code = _refused(result)
        observe(action, request, {"refused": code})
        outcome["refused"] = code
        return text
    text, observed = await _rendered(action, request, result.structured)
    observe(action, request, observed)
    return text
