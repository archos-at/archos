from __future__ import annotations

from typing import Any

from agent.common import turn_file_kinds
from agent.common.client_tools import KNOWN_CLIENT_TOOLS
from agent.common.client_tools import client_tool_declared
from agent.common.door_operations import HANDLES
from agent.common.door_operations import is_workspace_call
from agent.common.tool_calls import tool_basename
from agent.project_context import get_project_id_from_context

_PROJECT_MODEL_TOOLS = frozenset({"bim_model_query", "ifc_measure"})

_MODEL_KIND_OF_TOOL = {"bim_model_query": "ifc", "ifc_measure": "ifc", "dxf_measure": "dxf", "drawing_measure": "pdf"}

_KINDS_STATED_ONLY = frozenset({"pdf"})

NO_PROJECT = (
    "Not run: this conversation is not in a project, so there is no building model to read. "
    "Answer without it, or say that the question needs a project."
)

NO_FILE_OF_KIND = {
    "ifc": "Not run: this project holds no IFC model, so there is nothing to query or measure.",
    "dxf": "Not run: this project holds no DXF drawing, so there is nothing to measure.",
    "pdf": "Not run: measuring a PDF drawing is not available in this project.",
}

NOT_ON_THIS_PAGE = "Not run: the page this question was asked from cannot show anything in the viewer."


def scope_refusals(tools: list[Any]) -> dict[str, str]:
    in_project = bool(get_project_id_from_context())
    models = turn_file_kinds.stated()

    def refusal(bound: str) -> str | None:
        name = tool_basename(bound)
        if name in KNOWN_CLIENT_TOOLS:
            return None if client_tool_declared(name) else NOT_ON_THIS_PAGE
        kind = _MODEL_KIND_OF_TOOL.get(name)
        if kind is not None and (models is not None or kind in _KINDS_STATED_ONLY):
            if kind in (models or ()):
                return None
            return NO_FILE_OF_KIND[kind] if in_project or name not in _PROJECT_MODEL_TOOLS else NO_PROJECT
        return None if in_project or name not in _PROJECT_MODEL_TOOLS else NO_PROJECT

    named = [getattr(tool, "name", "") or "" for tool in tools]
    handles = sorted(HANDLES) if any(is_workspace_call(name) for name in named) else []
    refused = {name: refusal(name) for name in [*named, *handles]}
    return {name: sentence for name, sentence in refused.items() if sentence is not None}


def tools_in_scope(tools: list[Any]) -> list[Any]:
    refused = scope_refusals(tools)
    return [tool for tool in tools if (getattr(tool, "name", "") or "") not in refused]
