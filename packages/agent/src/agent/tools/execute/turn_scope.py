from __future__ import annotations

from typing import Any

from agent.common.tool_scope import tools_in_scope

from .code_tools import callable_tools
from .description import execute_description

EXECUTE = "execute"

_callable: dict[str, Any] = {}


def bound_to_code() -> dict[str, Any]:
    return dict(_callable)


def bind_to_code(tools: list[Any]) -> list[Any]:
    offered = {getattr(tool, "name", "") for tool in tools}
    if EXECUTE not in offered:
        return tools
    _callable.clear()
    _callable.update(callable_tools(tools))
    described = execute_description(list(_callable.values()))
    return [
        tool.model_copy(update={"description": described}) if getattr(tool, "name", "") == EXECUTE else tool
        for tool in tools
    ]


def in_turn_scope(tools: dict[str, Any]) -> dict[str, Any]:
    kept = {getattr(tool, "name", "") for tool in tools_in_scope(list(tools.values()))}
    return {name: tool for name, tool in tools.items() if name in kept}
