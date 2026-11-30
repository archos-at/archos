from __future__ import annotations

from collections.abc import Iterable
from typing import Any

from agent.core.turn_tools import tools_in_scope

from .description import execute_description

EXECUTE = "execute"

_offered_to_code: set[str] = set()


def offer_to_code(names: Iterable[str]) -> None:
    _offered_to_code.clear()
    _offered_to_code.update(names)


def describe_for_turn(tools: list[Any]) -> list[Any]:
    offered = {getattr(tool, "name", "") for tool in tools}
    if EXECUTE not in offered or not _offered_to_code:
        return tools
    names = sorted(_offered_to_code & offered)
    return [_described(tool, names) if getattr(tool, "name", "") == EXECUTE else tool for tool in tools]


def _described(tool: Any, names: list[str]) -> Any:
    return tool.model_copy(update={"description": execute_description(names)})


def in_turn_scope(tools: dict[str, Any]) -> dict[str, Any]:
    kept = {getattr(tool, "name", "") for tool in tools_in_scope(list(tools.values()))}
    return {name: tool for name, tool in tools.items() if name in kept}
