from __future__ import annotations

from collections.abc import Sequence
from typing import Any

from langchain_core.messages import ToolMessage

from agent.common import content_to_text
from agent.common.door_operations import operation_of
from agent.common.door_operations import tool_calls_by_id
from agent.common.steering import HELD_FOR_STEER
from agent.common.tool_facts import settled_row_of
from agent.knowledge.law_lookup.turn_source import WITHHELD_PREFIX

MAX_REFUSAL_CHARS = 160
MAX_REFUSALS = 4


def _refused(message: ToolMessage, text: str) -> bool:
    if text == HELD_FOR_STEER:
        return False
    row = settled_row_of(message)
    return message.status == "error" or (row is not None and row.status == "error") or text.startswith(WITHHELD_PREFIX)


def refused_calls(messages: Sequence[Any]) -> tuple[str, ...]:
    from agent.core.answer_pipeline import this_turn

    turn = this_turn(messages)
    calls = tool_calls_by_id(turn)
    refused: list[str] = []
    for message in turn:
        if not isinstance(message, ToolMessage):
            continue
        text = content_to_text(message.content).strip()
        if not _refused(message, text):
            continue
        call = calls.get(str(message.tool_call_id or ""))
        name = operation_of(message.name or "", call.get("args") if call else None) or message.name or "a tool"
        line = f"{name}: {text.splitlines()[0][:MAX_REFUSAL_CHARS] if text else 'failed'}"
        if line not in refused:
            refused.append(line)
    return tuple(refused[:MAX_REFUSALS])
