from __future__ import annotations

import json
from collections.abc import Sequence
from dataclasses import dataclass
from typing import Any
from typing import Literal

from langchain_core.messages import ToolMessage

from agent.common.door_operations import handle_of
from agent.common.door_operations import is_workspace_call
from agent.common.door_operations import tool_calls_by_id
from agent.common.tool_facts import facts_of

RecordOutcome = Literal["read", "proposed"]


@dataclass(frozen=True)
class WorkspaceRecord:
    operation: str
    outcome: RecordOutcome
    text: str

    def to_wire(self) -> dict[str, Any]:
        return {"operation": self.operation, "outcome": self.outcome}


def _record(message: Any, arguments: dict[str, Any]) -> WorkspaceRecord | None:
    facts, at_the_door = facts_of(message), is_workspace_call(message.name)
    named = str(arguments.get("name") or "").strip() or "unknown"
    if at_the_door and facts.proposed is not None:
        given = arguments.get("input")
        asked = given if isinstance(given, dict) else {}
        request = json.dumps(asked, ensure_ascii=False)
        text = f"{facts.evidence}\nIt was asked for: {request}" if facts.evidence else request
        return WorkspaceRecord(named, "proposed", text)
    if not facts.evidence:
        return None
    handle = handle_of(message.name, arguments)
    if at_the_door and handle == message.name:
        handle = named
    return WorkspaceRecord(handle, "read", facts.evidence)


def records_from_messages(messages: Sequence[Any]) -> list[WorkspaceRecord]:
    calls = tool_calls_by_id(messages)
    answered = [m for m in messages if isinstance(m, ToolMessage) and m.name and m.status != "error"]
    found = (_record(message, (calls.get(message.tool_call_id) or {}).get("args") or {}) for message in answered)
    return [record for record in found if record is not None]
