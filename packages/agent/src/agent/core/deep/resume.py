from __future__ import annotations

from collections.abc import Mapping
from collections.abc import Sequence
from contextvars import ContextVar
from contextvars import Token
from dataclasses import dataclass
from dataclasses import field
from typing import Any

from langchain_core.messages import AIMessage
from langchain_core.messages import BaseMessage
from langchain_core.messages import ToolMessage
from langgraph.types import Command
from langgraph.types import Interrupt

from agent.common.wire_interaction import InteractionOption
from agent.common.wire_v2 import InteractionRequestValue
from agent.core.ask_options import normalize_options

ASK_USER = "ask_user"

OPEN_UNTIL_ANSWERED = 0

NOT_ANSWERED = "The person did not answer this question. Their next message follows; decide whether it answers it."

FOLLOW_UP = "follow_up_after_unanswered"

NEW_LEDGER: dict[str, Any] = {"retrieval_rounds": [], "research_truncated": None, "synthesis": None}


@dataclass(frozen=True)
class Reply:
    interaction_id: str
    text: str
    typed: bool = False


@dataclass(frozen=True)
class TurnStart:
    graph_input: dict[str, Any] | Command
    extras: dict[str, Any] = field(default_factory=dict)
    resumed: bool = False


_REPLY: ContextVar[Reply | None] = ContextVar("interaction_reply", default=None)


def bind_reply(reply: Reply | None) -> Token[Reply | None]:
    return _REPLY.set(reply)


def reset_reply(token: Token[Reply | None]) -> None:
    _REPLY.reset(token)


def answers_a_question() -> bool:
    return _REPLY.get() is not None


def answered_label(messages: Sequence[BaseMessage], reply: Reply) -> str | None:
    answered = {message.tool_call_id for message in messages if isinstance(message, ToolMessage)}
    asked = next(
        (
            call["args"]
            for message in reversed(messages)
            if isinstance(message, AIMessage)
            for call in message.tool_calls
            if call["name"] == ASK_USER and call["id"] not in answered
        ),
        None,
    )
    if asked is None:
        return None
    return resume_value(
        Interrupt(value={"question": asked.get("question"), "options": normalize_options(asked.get("options"))}), reply
    )


async def open_interrupts(graph: Any, config: Mapping[str, Any]) -> tuple[Interrupt, ...]:
    snapshot = await graph.aget_state(config)
    return tuple(snapshot.interrupts or ())


async def _ledger_to_renew(graph: Any, config: Mapping[str, Any]) -> dict[str, Any]:
    saved = await graph.checkpointer.aget_tuple(config)
    from_a_broken_resume = {channel for _task, channel, _value in (saved.pending_writes if saved else None) or ()}
    return {channel: value for channel, value in NEW_LEDGER.items() if channel not in from_a_broken_resume}


async def turn_input(graph: Any, config: Mapping[str, Any], messages: Sequence[BaseMessage]) -> TurnStart:
    snapshot = await graph.aget_state(config)
    pending = tuple(snapshot.interrupts or ())
    reply = _REPLY.get()
    answered = next((interrupt for interrupt in pending if reply and interrupt.id == reply.interaction_id), None)
    if answered is not None and reply is not None:
        resume = {answered.id: resume_value(answered, reply)}
        return TurnStart(Command(resume=resume, update=await _ledger_to_renew(graph, config)), resumed=True)
    if not pending and reply is not None:
        label = answered_label(snapshot.values.get("messages") or (), reply) or reply.text
        messages = [m.model_copy(update={"content": label}) if m.content == reply.text else m for m in messages]
    if not pending:
        return TurnStart({"messages": list(messages)})
    follow_up = [
        message.model_copy(update={"id": f"after-unanswered:{pending[0].id}:{index}"})
        for index, message in enumerate(messages)
    ]
    unanswered = {interrupt.id: NOT_ANSWERED for interrupt in pending}
    return TurnStart(Command(resume=unanswered, update=await _ledger_to_renew(graph, config)), {FOLLOW_UP: follow_up})


async def awaiting_input(graph: Any, config: Mapping[str, Any]) -> dict[str, Any] | None:
    pending = await open_interrupts(graph, config)
    return open_question(pending[0]).model_dump(mode="json") if pending else None


def open_question(interrupt: Interrupt) -> InteractionRequestValue:
    value = interrupt.value if isinstance(interrupt.value, Mapping) else {"question": str(interrupt.value)}
    labels = [str(label) for label in value.get("options") or ()]
    return InteractionRequestValue(
        interaction_id=interrupt.id,
        input="choice" if labels else "text",
        text=str(value.get("question") or ""),
        options=[InteractionOption(id=str(index), label=label) for index, label in enumerate(labels, start=1)],
        questions=list(value.get("questions") or ()),
        proposal_id=value.get("proposal_id"),
        expires_at=OPEN_UNTIL_ANSWERED,
    )


def resume_value(interrupt: Interrupt, reply: Reply) -> str:
    said = reply.text.strip()
    options = open_question(interrupt).options
    clicked = None if reply.typed else next((option.label for option in options if option.id == said), None)
    named = next((option.label for option in options if option.label.casefold() == said.casefold()), None)
    return clicked or named or said
