from __future__ import annotations

from typing import Any

from agent.common.tool_scope import tools_in_scope

from .code_tools import DOOR_CALL
from .code_tools import callable_tools
from .description import execute_description
from .prompted_operations import prompted_inputs

EXECUTE = "execute"

_callable: dict[str, Any] = {}


def bound_to_code() -> dict[str, Any]:
    return dict(_callable)


def _name(tool: Any) -> str:
    return getattr(tool, "name", "")


def _with_prompted_inputs(tool: Any) -> Any:
    if _name(tool) != DOOR_CALL:
        return tool
    return tool.model_copy(update={"description": f"{tool.description}\n\n{prompted_inputs()}"})


def bind_to_code(tools: list[Any]) -> list[Any]:
    told = [_with_prompted_inputs(tool) for tool in tools]
    if EXECUTE not in map(_name, told):
        return told
    _callable.clear()
    _callable.update(callable_tools(told))
    described = execute_description(list(_callable.values()))
    return [tool.model_copy(update={"description": described}) if _name(tool) == EXECUTE else tool for tool in told]


def in_turn_scope(tools: dict[str, Any]) -> dict[str, Any]:
    kept = {_name(tool) for tool in tools_in_scope(list(tools.values()))}
    return {name: tool for name, tool in tools.items() if name in kept}
