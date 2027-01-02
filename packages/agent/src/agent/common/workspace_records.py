from __future__ import annotations

import json
from collections.abc import Sequence
from dataclasses import dataclass
from typing import Any
from typing import Literal

from langchain_core.messages import ToolMessage

from agent.common.door_operations import CALL_ARGUMENTS
from agent.common.door_operations import handle_of
from agent.common.door_operations import is_workspace_call
from agent.common.door_operations import tool_calls_by_id
from agent.common.tool_facts import facts_of
from agent.common.tool_facts import settled_row_of
from agent.common.wire_action import ActionFailure

RecordOutcome = Literal["read", "proposed"]

ASKED_MAX_CHARS = 300
FAILED = "it failed"
FAILURE_SAID: dict[ActionFailure, str] = {
    "misfit": "its input did not fit, so it did not run",
    "unavailable": "what it asked for is not there, or this person may not see it",
    "busy": "too many calls at once, so it did not run",
    "unreachable": "the workspace could not be reached",
    "unclear": "it is not known whether it ran",
    "not_open": "the model it needed is not open, so it did not run",
    "other_model": "a model of another project, or of none, is open instead, so it did not run",
    "not_answering": "the program the model is open in did not answer",
}


@dataclass(frozen=True)
class WorkspaceRecord:
    operation: str
    outcome: RecordOutcome
    text: str
    asked: str = ""

    def to_wire(self) -> dict[str, Any]:
        return {"operation": self.operation, "outcome": self.outcome}


@dataclass(frozen=True)
class RefusedCall:
    operation: str
    asked: str
    reason: str


def _operation(message: Any, arguments: dict[str, Any]) -> str:
    handle = handle_of(message.name, arguments)
    if is_workspace_call(message.name) and handle == message.name:
        return str(arguments.get("name") or "").strip() or "unknown"
    return handle


def _asked(message: Any, arguments: dict[str, Any]) -> str:
    given = arguments.get("input") if is_workspace_call(message.name) else arguments
    return json.dumps(given, ensure_ascii=False)[:ASKED_MAX_CHARS] if isinstance(given, dict) and given else ""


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
    return WorkspaceRecord(_operation(message, arguments), "read", facts.evidence, _asked(message, arguments))


def _refused(message: ToolMessage, arguments: dict[str, Any]) -> RefusedCall | None:
    settled = settled_row_of(message)
    if not is_workspace_call(message.name) or settled is None or settled.status != "error":
        return None
    reason = FAILURE_SAID.get(settled.failure, FAILED) if settled.failure else FAILED
    return RefusedCall(_operation(message, arguments), _asked(message, arguments), reason)


def _with_arguments(messages: Sequence[Any]) -> list[tuple[ToolMessage, dict[str, Any]]]:
    calls = tool_calls_by_id(messages)
    return [
        (m, (calls.get(m.tool_call_id) or {}).get("args") or m.additional_kwargs.get(CALL_ARGUMENTS) or {})
        for m in messages
        if isinstance(m, ToolMessage) and m.name
    ]


def records_from_messages(messages: Sequence[Any]) -> list[WorkspaceRecord]:
    found = (_record(m, arguments) for m, arguments in _with_arguments(messages) if m.status != "error")
    return [record for record in found if record is not None]


def refused_calls(messages: Sequence[Any]) -> list[RefusedCall]:
    found = (_refused(message, arguments) for message, arguments in _with_arguments(messages))
    return [call for call in found if call is not None]
