from __future__ import annotations

from collections.abc import Callable
from pathlib import Path

import yaml

ROOT = next(path for path in Path(__file__).resolve().parents if (path / "Taskfile.yml").is_file())
CONFIG = ROOT / "configs" / "config_oib_openrouter.yml"
EXPOSURE = ROOT / "apps" / "workspace" / "tests" / "fixtures" / "exposure.json"
CHAT_AGENT = "shallow_research_agent"


def _canvas_members() -> set[str]:
    from agent.tools.canvas.register import DESCRIPTIONS

    return set(DESCRIPTIONS)


def _pinned_members() -> set[str]:
    from agent.tools.workspace.pinned import PINNED

    return {operation.tool for operation in PINNED}


def _door_members() -> set[str]:
    from agent.tools.workspace.register import CALL_TOOL
    from agent.tools.workspace.register import SEARCH_TOOL

    return {SEARCH_TOOL, CALL_TOOL}


GROUP_MEMBERS: dict[str, Callable[[], set[str]]] = {
    "document_canvas": _canvas_members,
    "workspace_operations": _pinned_members,
    "workspace_tools": _door_members,
}


def chat_tool_names() -> set[str]:
    config = yaml.safe_load(CONFIG.read_text(encoding="utf-8"))
    groups = config.get("function_groups") or {}
    names: set[str] = set()
    agent = config["functions"][CHAT_AGENT]
    if agent.get("filesystem"):
        from agent.tools.documents.tools import ESTATE_TOOL_NAMES

        names.update(ESTATE_TOOL_NAMES)
    from agent.common.tool_declaration import chat_tool_refs

    for tool in agent.get("tools") or chat_tool_refs():
        group = groups.get(tool)
        if group is None:
            names.add(tool)
            continue
        members = GROUP_MEMBERS.get(group["_type"])
        if members is not None:
            names.update(members())
    return names
