from __future__ import annotations

import logging
from collections.abc import Awaitable
from collections.abc import Callable
from collections.abc import Sequence
from typing import Any

from langchain.agents.middleware import AgentMiddleware
from langchain.agents.middleware import hook_config
from langchain_core.messages import AIMessage
from langchain_core.messages import ToolMessage
from langgraph.types import Command

from agent.common.steering import HELD_FOR_STEER
from agent.common.steering import AppliedSteer
from agent.common.steering import SteerTransport
from agent.common.steering import ThreadAppendTransport
from agent.common.steering import current_steer_inbox
from agent.common.steering import is_write_call
from agent.common.turn_notices import emit_steered_writes
from agent.core.answer_pipeline import this_turn
from agent.core.deep.stack import BuildContext
from agent.core.turn_steering import _announce_steer

logger = logging.getLogger(__name__)

ASKER_NAME = "asker_name"


def rounds_spent(messages: Sequence[Any]) -> int:
    return sum(1 for message in this_turn(messages) if isinstance(message, AIMessage) and message.tool_calls)


def _asker(runtime: Any) -> str | None:
    extras = getattr(getattr(runtime, "context", None), "extras", None)
    name = extras.get(ASKER_NAME) if isinstance(extras, dict) else None
    return name if isinstance(name, str) and name else None


def _round_of(messages: Sequence[Any], call_id: str | None) -> tuple[AIMessage | None, int]:
    rounds = [message for message in this_turn(messages) if isinstance(message, AIMessage) and message.tool_calls]
    for index, message in enumerate(rounds):
        if any(call.get("id") == call_id for call in message.tool_calls):
            return message, index
    return None, max(len(rounds) - 1, 0)


class SteeringMiddleware(AgentMiddleware):
    def __init__(self, transport: SteerTransport | None = None) -> None:
        super().__init__()
        self.transport: SteerTransport = transport or ThreadAppendTransport()

    def _drain(self, state: Any, runtime: Any) -> list[Any]:
        inbox = current_steer_inbox()
        if inbox is None or not inbox.has_pending():
            return []
        messages = state["messages"]
        round_index = rounds_spent(messages) + 1
        notes = inbox.take()
        delivered = self.transport.deliver(notes, round_index=round_index, asker=_asker(runtime))
        for note in notes:
            applied = AppliedSteer(steer_id=note.steer_id, content=note.text, at=len(messages), round=round_index)
            _announce_steer(note, applied, inbox)
        logger.info("Steering: %d note(s) read before round %d via %s", len(notes), round_index, self.transport.name)
        return delivered

    async def abefore_model(self, state: Any, runtime: Any) -> dict[str, Any] | None:
        if state.get("run_id") or state.get("handoff_answer"):
            return None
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

    async def awrap_tool_call(
        self, request: Any, handler: Callable[[Any], Awaitable[ToolMessage | Command]]
    ) -> ToolMessage | Command:
        call = request.tool_call
        inbox = current_steer_inbox()
        if inbox is None or not is_write_call(call) or not inbox.has_pending():
            return await handler(request)
        chosen, round_index = _round_of(request.state.get("messages", []), call.get("id"))
        if inbox.first_hold_in(chosen.id if chosen is not None and chosen.id else str(call.get("id"))):
            writes = sum(1 for each in chosen.tool_calls if is_write_call(each)) if chosen is not None else 1
            emit_steered_writes(round_index=round_index, withheld=writes)
            logger.info("Steering: %d write call(s) held back for a note that arrived after them", writes)
        return ToolMessage(content=HELD_FOR_STEER, tool_call_id=call["id"], name=call["name"])


def middleware(build: BuildContext) -> list[Any]:
    return [SteeringMiddleware()]
