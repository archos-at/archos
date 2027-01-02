from __future__ import annotations

import logging
import time
from collections.abc import Sequence
from dataclasses import replace
from typing import Any

from langchain.agents.middleware import AgentMiddleware
from langchain.agents.middleware import hook_config
from langchain_core.messages import AIMessage

from agent.common.steering import AppliedSteer
from agent.common.steering import SteerInbox
from agent.common.steering import SteerNote
from agent.common.steering import SteerTransport
from agent.common.steering import ThreadAppendTransport
from agent.common.steering import current_steer_inbox
from agent.common.subagent_runs import current_subagent_runs
from agent.common.turn_status import current_subagent
from agent.common.turn_status import emit
from agent.common.wire_steer import SteerAppliedBody
from agent.common.wire_steer import SteerAppliedValue
from agent.core.answer_pipeline import this_turn
from agent.core.deep.stack import BuildContext
from agent.observability.langfuse_trace_attributes import add_trace_tag
from agent.observability.retrieval_trace import emit_step_span
from agent.observability.turn_outcome import record_turn_facts

logger = logging.getLogger(__name__)

ASKER_NAME = "asker_name"

STEERED_TAG = "steered"


def announce_steer(note: SteerNote, applied: AppliedSteer, inbox: SteerInbox) -> None:
    emit(SteerAppliedBody(value=SteerAppliedValue(steer_id=note.steer_id, round=applied.round)))
    waited_ms = max(0, int((time.monotonic() - note.received_at) * 1000))
    emit_step_span(
        "turn.steer",
        {
            "round": applied.round,
            "chars": len(note.text),
            "waited_ms": waited_ms,
            "region": note.focus_region is not None,
        },
        {"applied": True, "at": applied.at},
    )
    add_trace_tag(STEERED_TAG)
    record_turn_facts(steer_count=len(inbox.applied))


def rounds_spent(messages: Sequence[Any]) -> int:
    return sum(1 for message in this_turn(messages) if isinstance(message, AIMessage) and message.tool_calls)


def _asker(runtime: Any) -> str | None:
    extras = getattr(getattr(runtime, "context", None), "extras", None)
    name = extras.get(ASKER_NAME) if isinstance(extras, dict) else None
    return name if isinstance(name, str) and name else None


def _addressed(note: SteerNote) -> SteerNote:
    title = current_subagent_runs().title(note.subagent_run_id) if note.subagent_run_id else None
    return replace(note, text=f"[{title}] {note.text}") if title else note


class SteeringMiddleware(AgentMiddleware):
    def __init__(self, transport: SteerTransport | None = None) -> None:
        super().__init__()
        self.transport: SteerTransport = transport or ThreadAppendTransport()

    def _drain(self, state: Any, runtime: Any) -> list[Any]:
        inbox = current_steer_inbox()
        subagent = current_subagent()
        if inbox is None or not inbox.has_pending(subagent):
            return []
        messages = state["messages"]
        round_index = rounds_spent(messages) + 1
        notes = inbox.take(subagent)
        addressed = [_addressed(note) for note in notes] if subagent is None else notes
        delivered = self.transport.deliver(addressed, round_index=round_index, asker=_asker(runtime))
        for note in notes:
            applied = AppliedSteer(steer_id=note.steer_id, content=note.text, at=len(messages), round=round_index)
            announce_steer(note, applied, inbox)
        logger.info("Steering: %d note(s) read before round %d via %s", len(notes), round_index, self.transport.name)
        return delivered

    async def abefore_model(self, state: Any, runtime: Any) -> dict[str, Any] | None:
        delivered = self._drain(state, runtime)
        return {"messages": delivered} if delivered else None

    @hook_config(can_jump_to=["model"])
    async def aafter_model(self, state: Any, runtime: Any) -> dict[str, Any] | None:
        last = state["messages"][-1] if state.get("messages") else None
        if not isinstance(last, AIMessage) or last.tool_calls:
            return None
        delivered = self._drain(state, runtime)
        if not delivered:
            return None
        logger.info("Steering: a note arrived during the final call; the answer is written again")
        return {"messages": delivered, "jump_to": "model"}


def middleware(build: BuildContext) -> list[Any]:
    return [SteeringMiddleware()]
