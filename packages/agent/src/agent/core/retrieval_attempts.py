from __future__ import annotations

import logging
from collections.abc import Sequence
from functools import cache
from typing import Any

from langchain_core.messages import ToolMessage
from langchain_core.tools import BaseTool

from agent.common import citation_events
from agent.common import get_source_id_for_tool
from agent.common.door_operations import records_of_message
from agent.common.door_operations import source_of_message
from agent.common.door_operations import tool_calls_by_id
from agent.common.tool_declaration import Source
from agent.common.tool_declaration import declared_tools
from agent.common.tool_validation import validate_tool_availability

logger = logging.getLogger(__name__)


def _source_of(message: ToolMessage, calls: dict[str, dict[str, Any]]) -> str | None:
    door, source_id = source_of_message(message, calls)
    return source_id if door else get_source_id_for_tool(getattr(message, "name", "") or "")


def _source_lookup_attempted(messages: Sequence[Any]) -> bool:
    calls = tool_calls_by_id(messages)
    return any(isinstance(msg, ToolMessage) and _source_of(msg, calls) is not None for msg in messages)


@cache
def record_tools() -> frozenset[str]:
    whole = {
        declaration.name
        for declaration in declared_tools()
        if isinstance(declaration.evidence, Source) and declaration.evidence.records
    }
    members = {
        member.name
        for declaration in declared_tools()
        for member in declaration.members
        if member.evidence is not None and member.evidence.records
    }
    return frozenset(whole | members)


def _passage_lookup_attempted(messages: Sequence[Any]) -> bool:
    calls = tool_calls_by_id(messages)
    return any(
        isinstance(msg, ToolMessage)
        and (getattr(msg, "name", "") or "") not in record_tools()
        and not records_of_message(msg, calls)
        and _source_of(msg, calls) is not None
        for msg in messages
    )


def _require_retrieval(lookup_attempted: bool, tools: Sequence[BaseTool]) -> bool:
    if not lookup_attempted:
        logger.debug("Piloti: answered without querying any data-source tool; no verification")
        return False
    _, available_count, unavailable = validate_tool_availability(
        list(tools), research_type="research", enable_logging=False
    )
    citation_events.record_empty_registry(
        agent="shallow", unavailable_tools=unavailable, available_count=available_count
    )
    logger.info("Piloti: a lookup found nothing; the answer ships labelled as model knowledge")
    return True
