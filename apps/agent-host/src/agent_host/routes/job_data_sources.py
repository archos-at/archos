from __future__ import annotations

import asyncio
import logging
from typing import TYPE_CHECKING

from fastapi import HTTPException

from agent.common.agent_tools import load_agent_tools
from agent.common.data_source_registry import get_all_sources
from agent.common.data_source_registry import get_all_tool_refs
from agent.common.data_source_registry import get_source_id_for_tool
from agent.common.door_operations import door_source_ids
from agent.common.door_operations import is_workspace_call

if TYPE_CHECKING:
    from nat.builder.workflow_builder import WorkflowBuilder

logger = logging.getLogger(__name__)


def _source_ids_by_lowercase() -> tuple[list[str], dict[str, str]]:
    known_ids = sorted(source.id for source in get_all_sources())
    return known_ids, {source_id.lower(): source_id for source_id in known_ids}


async def _get_agent_available_source_ids(builder: WorkflowBuilder, agent_config_name: str) -> list[str]:
    fn_config = builder.get_function_config(agent_config_name)
    tool_refs = fn_config.tools if fn_config.tools is not None else get_all_tool_refs()
    tools = await load_agent_tools(builder, tool_refs, fn_config.exclude_tools)

    source_ids: set[str] = set()
    for tool in tools:
        name = getattr(tool, "name", "")
        if not name:
            continue
        sid = get_source_id_for_tool(name)
        if sid is not None:
            source_ids.add(sid)
        if is_workspace_call(name):
            source_ids |= door_source_ids()
    return sorted(source_ids)


async def validate_data_sources_for_agent(
    *,
    builder: WorkflowBuilder,
    agent_type: str,
    agent_config_name: str,
    data_sources: list[str] | None,
) -> None:
    if not data_sources:
        return

    known_ids, known_by_lower = _source_ids_by_lowercase()

    try:
        available_ids = await _get_agent_available_source_ids(builder, agent_config_name)
    except asyncio.CancelledError:
        raise
    except Exception as exc:
        logger.exception(
            "Failed to validate data sources for agent %s using config %s",
            agent_type,
            agent_config_name,
        )
        raise HTTPException(
            status_code=500,
            detail="Failed to validate data sources for selected agent",
        ) from exc

    available_by_lower = {source_id.lower(): source_id for source_id in available_ids}

    seen: set[str] = set()
    invalid_ids: list[str] = []
    unavailable_for_agent: list[str] = []
    for source_id in data_sources:
        key = source_id.lower()
        if key in seen:
            continue
        seen.add(key)
        if key not in known_by_lower:
            invalid_ids.append(source_id)
        elif key not in available_by_lower:
            unavailable_for_agent.append(source_id)

    if not invalid_ids and not unavailable_for_agent:
        return

    parts: list[str] = []
    if invalid_ids:
        parts.append(f"Unknown data source(s): {', '.join(invalid_ids)}")
    if unavailable_for_agent:
        parts.append(f"Data source(s) are not available for agent '{agent_type}': {', '.join(unavailable_for_agent)}")
    message = ". ".join(parts)

    raise HTTPException(
        status_code=422,
        detail={
            "message": message,
            "invalid_ids": invalid_ids,
            "unavailable_for_agent": unavailable_for_agent,
            "known_ids": known_ids,
        },
    )
