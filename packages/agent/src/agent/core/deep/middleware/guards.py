from __future__ import annotations

import logging
from collections.abc import Awaitable
from collections.abc import Callable
from collections.abc import Iterable
from collections.abc import Mapping
from typing import Any

from langchain.agents.middleware import AgentMiddleware
from langchain_core.messages import AIMessage
from langchain_core.messages import ToolMessage
from langgraph.prebuilt.tool_node import ToolCallRequest
from langgraph.runtime import Runtime
from langgraph.types import Command

from agent.common import content_to_text
from agent.common.data_sources import disabled_source_notice
from agent.common.data_sources import unavailable_source_ids
from agent.common.law_gate import law_sources_withheld
from agent.common.model_vision import chat_model_scope
from agent.common.model_vision import model_name_of
from agent.common.retrieval_rounds import REFUSED
from agent.common.retrieval_rounds import REPEAT
from agent.common.retrieval_rounds import WIDTH
from agent.common.retrieval_rounds import WIDTH_CAP_MESSAGE
from agent.common.retrieval_rounds import fetch_failed
from agent.common.retrieval_rounds import repeat_answer
from agent.common.retrieval_rounds import withheld_calls
from agent.common.steering import HELD_FOR_STEER
from agent.common.steering import current_steer_inbox
from agent.common.steering import is_write_call
from agent.common.tool_calls import fetch_signature
from agent.common.tool_calls import is_retrieval_round
from agent.common.turn_notices import emit_refused_source
from agent.common.turn_notices import emit_repeat_fetch
from agent.common.turn_notices import emit_steered_writes
from agent.common.turn_notices import emit_width_cap
from agent.common.turn_status import retrieval_round_scope
from agent.core.deep.context import ChatTurnContext
from agent.core.deep.stack import BuildContext
from agent.core.models.conversation import ConversationState
from agent.knowledge.restricted_use import report_collections_read

from .rounds import RoundState
from .turn import turn_model

logger = logging.getLogger(__name__)

DEFAULT_MAX_CALLS_PER_ROUND = 12

DISABLED_SOURCES = "disabled_sources"

OUT_OF_SCOPE = "out_of_scope"

STEERED = "steered"


def turn_disabled_sources(turn: ConversationState) -> frozenset[str]:
    return unavailable_source_ids(turn.data_sources) | law_sources_withheld(reads_turn_sources=True)


def _refusal(context: ChatTurnContext | None) -> Callable[[dict[str, Any]], str | None]:
    extras = context.extras if context is not None else {}
    disabled: frozenset[str] = frozenset(extras.get(DISABLED_SOURCES) or ())
    out_of_scope: Mapping[str, str] = extras.get(OUT_OF_SCOPE) or {}

    def refusal(call: dict[str, Any]) -> str | None:
        name = str(call.get("name") or "")
        return out_of_scope.get(name) or disabled_source_notice(name, disabled, call.get("args"))

    return refusal


def _held_for_steer(calls: Iterable[dict[str, Any]], withheld: Mapping[str, str]) -> dict[str, str]:
    inbox = current_steer_inbox()
    if inbox is None or not inbox.has_pending():
        return {}
    return {
        str(call.get("id") or ""): STEERED for call in calls if call.get("id") not in withheld and is_write_call(call)
    }


def _record(withheld: Mapping[str, str], round_index: int, max_calls: int) -> None:
    counts = {
        kind: sum(1 for verdict in withheld.values() if verdict == kind) for kind in (REPEAT, REFUSED, WIDTH, STEERED)
    }
    if counts[REPEAT]:
        emit_repeat_fetch(round_index=round_index, withheld=counts[REPEAT])
    if counts[REFUSED]:
        emit_refused_source(round_index=round_index, withheld=counts[REFUSED])
    if counts[WIDTH]:
        emit_width_cap(round_index=round_index, kept=max_calls, withheld=counts[WIDTH])
    if counts[STEERED]:
        emit_steered_writes(round_index=round_index, withheld=counts[STEERED])
    if withheld:
        logger.info("Round %d: withheld %s", round_index, {kind: n for kind, n in counts.items() if n})


def _answer(kind: str, call: dict[str, Any], state: Mapping[str, Any], context: ChatTurnContext | None) -> str:
    if kind == REPEAT:
        return repeat_answer((state.get("fetched") or {})[fetch_signature(call) or ""])
    if kind == REFUSED:
        return _refusal(context)(call) or ""
    if kind == WIDTH:
        return WIDTH_CAP_MESSAGE
    return HELD_FOR_STEER


class ToolGuardMiddleware(AgentMiddleware[RoundState, ChatTurnContext]):
    state_schema = RoundState

    def __init__(self, *, max_calls_per_round: int = DEFAULT_MAX_CALLS_PER_ROUND) -> None:
        super().__init__()
        self.max_calls_per_round = max_calls_per_round

    async def aafter_model(self, state: RoundState, runtime: Runtime[ChatTurnContext]) -> dict[str, Any] | None:
        response = state["messages"][-1]
        calls = [call for call in getattr(response, "tool_calls", None) or [] if isinstance(call, dict)]
        if not isinstance(response, AIMessage) or not calls:
            return {"round_plan": None}
        withheld = withheld_calls(
            calls, (state.get("fetched") or {}).keys(), _refusal(runtime.context), self.max_calls_per_round
        )
        withheld |= _held_for_steer(calls, withheld)
        round_index = state.get("retrieval_round", 0)
        _record(withheld, round_index, self.max_calls_per_round)
        ran = [call for call in calls if call.get("id") not in withheld]
        executing = round_index if is_retrieval_round(ran) else None
        return {"round_plan": {"withheld": withheld, "executing_round": executing}}

    async def awrap_tool_call(
        self,
        request: ToolCallRequest,
        handler: Callable[[ToolCallRequest], Awaitable[ToolMessage | Command]],
    ) -> ToolMessage | Command:
        call = request.tool_call
        context = request.runtime.context
        plan = request.state.get("round_plan") or {}
        kind = (plan.get("withheld") or {}).get(call["id"])
        if kind is not None:
            return ToolMessage(
                content=_answer(kind, call, request.state, context), name=call["name"], tool_call_id=call["id"]
            )
        with retrieval_round_scope(plan.get("executing_round")), chat_model_scope(model_name_of(turn_model(context))):
            result = await report_collections_read(request, handler)
        signature = fetch_signature(call)
        if signature is None or not isinstance(result, ToolMessage) or fetch_failed(result):
            return result
        return Command(update={"messages": [result], "fetched": {signature: content_to_text(result.content)}})


def middleware(build: BuildContext) -> list[Any]:
    width = getattr(build.config, "max_calls_per_round", DEFAULT_MAX_CALLS_PER_ROUND)
    return [ToolGuardMiddleware(max_calls_per_round=width)]
