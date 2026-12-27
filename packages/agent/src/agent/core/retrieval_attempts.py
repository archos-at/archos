from __future__ import annotations

import logging
from collections.abc import Sequence
from functools import cache
from typing import Any

from langchain_core.messages import ToolMessage
from langchain_core.tools import BaseTool

from agent.common import citation_events
from agent.common import get_source_id_for_tool
from agent.common.door_operations import operation_of
from agent.common.door_operations import records_of_message
from agent.common.door_operations import source_of_message
from agent.common.door_operations import tool_calls_by_id
from agent.common.tool_declaration import Source
from agent.common.tool_declaration import declared_tools
from agent.common.tool_facts import facts_of
from agent.common.tool_facts import settled_row_of
from agent.common.tool_validation import validate_tool_availability
from agent.tools.workspace.open_model_rows import READ_ROUTE

logger = logging.getLogger(__name__)


def _source_of(message: ToolMessage, calls: dict[str, dict[str, Any]]) -> str | None:
    door, source_id = source_of_message(message, calls)
    return source_id if door else get_source_id_for_tool(getattr(message, "name", "") or "")


def _source_lookup_attempted(messages: Sequence[Any]) -> bool:
    calls = tool_calls_by_id(messages)
    return any(isinstance(msg, ToolMessage) and _source_of(msg, calls) is not None for msg in messages)


def _read_the_model(message: ToolMessage, calls: dict[str, dict[str, Any]]) -> bool:
    facts = facts_of(message)
    if facts.elements or facts.measured:
        return True
    call = calls.get(str(message.tool_call_id or ""))
    row = settled_row_of(message)
    read = operation_of(message.name or "", call.get("args") if call else None) == READ_ROUTE
    return read and row is not None and row.status == "ok"


def _read_open_work() -> bool:
    from agent.common.turn_decision import current_turn_decision
    from agent.project_context import get_project_id_from_context

    decision = current_turn_decision()
    return decision is not None and decision.reads_open_work(get_project_id_from_context())


def project_read(messages: Sequence[Any]) -> bool:
    calls = tool_calls_by_id(messages)
    model = any(isinstance(m, ToolMessage) and m.status != "error" and _read_the_model(m, calls) for m in messages)
    return model or _read_open_work()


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
