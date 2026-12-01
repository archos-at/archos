from __future__ import annotations

import contextlib
import logging
from collections.abc import AsyncIterator
from collections.abc import Awaitable
from collections.abc import Callable
from collections.abc import Mapping
from collections.abc import Sequence
from typing import Any

from langchain_core.runnables import RunnableConfig
from langgraph.types import Command
from langgraph.types import Interrupt

from agent.common import build_human_prompt
from agent.common import extract_user_response
from agent.core.ask_user import ASK_USER
from agent.core.ask_user import AskReply
from agent.core.deep.handoff import PLAN
from agent.core.deep.handoff import PlanReply
from nat.plugin_api import Context

logger = logging.getLogger(__name__)

AskPerson = Callable[[Any], Awaitable[Any]]
"""Puts a NAT `HumanPrompt` to the person and returns the `InteractionResponse`: agent-host's `ChatTurn.ask`."""

APPROVE = "Recherche starten"
CHANGE = "Plan ändern"
DECLINE = "Ohne Recherche antworten"
CHANGE_QUESTION = "Was soll die Recherche stattdessen untersuchen?"

_APPROVALS = frozenset({APPROVE.lower(), "approve", "ja", "yes", "ok", "start"})
_DECLINES = frozenset({DECLINE.lower(), "reject", "cancel", "nein", "no", "abbrechen", "stop"})

MAX_RESUMES = 4


class _Undelivered(Exception): ...


def nat_ask_person() -> AskPerson:
    return Context.get().user_interaction_manager.prompt_user_input


async def _put(ask: AskPerson, text: str, options: Sequence[str] = ()) -> str:
    try:
        response = await ask(build_human_prompt(text, list(options)))
    except NotImplementedError as exc:
        raise _Undelivered("No channel to ask the user is available here.") from exc
    except TimeoutError as exc:
        raise _Undelivered("The user did not answer in time.") from exc
    except Exception as exc:  # noqa: BLE001 - an undelivered question resumes the tool, never aborts the turn
        logger.warning("A question to the person could not be delivered", exc_info=True)
        raise _Undelivered("The question could not be delivered.") from exc
    return extract_user_response(response).strip()


async def ask_reply(value: Mapping[str, Any], ask: AskPerson) -> AskReply:
    try:
        return {"answer": await _put(ask, str(value.get("question") or ""), value.get("options") or ())}
    except _Undelivered as undelivered:
        return {"unanswered": str(undelivered)}


def plan_text(value: Mapping[str, Any]) -> str:
    steps = [f"- {step}" for step in value.get("plan") or () if str(step).strip()]
    return "\n".join([str(value.get("brief") or ""), *([""] if steps else []), *steps])


async def plan_reply(value: Mapping[str, Any], ask: AskPerson) -> PlanReply:
    try:
        answer = await _put(ask, plan_text(value), (APPROVE, CHANGE, DECLINE))
        if answer.lower() in _APPROVALS:
            return {"decision": "approve"}
        if answer.lower() in _DECLINES:
            return {"decision": "reject"}
        if answer == CHANGE:
            answer = await _put(ask, CHANGE_QUESTION)
    except _Undelivered:
        return {"decision": "unanswered"}
    return {"decision": "edit", "brief": answer} if answer else {"decision": "unanswered"}


def superseded_reply(value: Mapping[str, Any], message: str) -> AskReply | PlanReply:
    if value.get("kind") == PLAN:
        return {"decision": "superseded", "message": message}
    return {"superseded": message}


async def answer_interrupts(interrupts: Sequence[Interrupt], *, ask: AskPerson) -> Command | None:
    resume: dict[str, Any] = {}
    for pending in interrupts:
        value = pending.value if isinstance(pending.value, Mapping) else {}
        if value.get("kind") == ASK_USER:
            resume[pending.id] = await ask_reply(value, ask)
        elif value.get("kind") == PLAN:
            resume[pending.id] = await plan_reply(value, ask)
        else:
            logger.error("An interrupt of unknown kind %r stays pending", value.get("kind"))
            return None
    return Command(resume=resume) if resume else None


async def astream_answering(
    graph: Any,
    graph_input: Any,
    *,
    config: RunnableConfig,
    context: Any = None,
    ask: AskPerson | None = None,
    **astream: Any,
) -> AsyncIterator[Any]:
    for _ in range(MAX_RESUMES + 1):
        run = graph.astream(graph_input, config=config, context=context, **astream)
        async with contextlib.aclosing(run) as chunks:
            async for chunk in chunks:
                yield chunk
        pending = list((await graph.aget_state(config)).interrupts or ())
        if not pending:
            return
        command = await answer_interrupts(pending, ask=ask or nat_ask_person())
        if command is None:
            return
        graph_input = command
    logger.error("The turn stopped after %d answered questions; the next interrupt stays pending", MAX_RESUMES)
