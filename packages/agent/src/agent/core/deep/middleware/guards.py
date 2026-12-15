from __future__ import annotations

import logging
from collections.abc import Awaitable
from collections.abc import Callable
from collections.abc import Mapping
from typing import Any

from langchain.agents.middleware import AgentMiddleware
from langchain.agents.middleware import ModelRequest
from langchain.agents.middleware import ModelResponse
from langchain.agents.middleware import ToolCallLimitMiddleware
from langchain.agents.middleware import ToolErrorMiddleware
from langchain_core.messages import ToolMessage
from langgraph.prebuilt.tool_node import ToolCallRequest
from langgraph.runtime import Runtime
from langgraph.types import Command

from agent.common import nested_calls
from agent.common.data_sources import disabled_source_notice
from agent.common.data_sources import unavailable_source_ids
from agent.common.law_gate import law_sources_withheld
from agent.common.model_vision import chat_model_scope
from agent.common.model_vision import model_name_of
from agent.common.steering import HELD_FOR_STEER
from agent.common.steering import current_steer_inbox
from agent.common.steering import is_write_call
from agent.common.tool_call_scope import tool_call_scope
from agent.common.tool_errors import render_tool_error
from agent.common.turn_notices import emit_refused_source
from agent.common.turn_notices import emit_steered_writes
from agent.common.turn_status import retrieval_round_scope
from agent.core.deep.context import ChatTurnContext
from agent.core.deep.stack import BuildContext
from agent.core.models.conversation import ConversationState
from agent.knowledge.restricted_use import report_collections_read
from agent.skills.runtime import bound_skills

from ..head import turn_skills
from .rounds import RoundState
from .rounds import round_of
from .turn import turn_model

logger = logging.getLogger(__name__)

DEFAULT_MAX_TOOL_CALLS_PER_TURN = 120

GATED_BY_NAME = frozenset({"execute", "delete"})

DISABLED_SOURCES = "disabled_sources"

OUT_OF_SCOPE = "out_of_scope"


def turn_disabled_sources(turn: ConversationState) -> frozenset[str]:
    return unavailable_source_ids(turn.data_sources) | law_sources_withheld(reads_turn_sources=True)


def refusal_for(context: ChatTurnContext | None) -> Callable[[dict[str, Any]], str | None]:
    extras = context.extras if context is not None else {}
    disabled: frozenset[str] = frozenset(extras.get(DISABLED_SOURCES) or ())
    out_of_scope: Mapping[str, str] = extras.get(OUT_OF_SCOPE) or {}

    def refusal(call: dict[str, Any]) -> str | None:
        name = str(call.get("name") or "")
        return out_of_scope.get(name) or disabled_source_notice(name, disabled, call.get("args"))

    return refusal


def _steer_pending() -> bool:
    inbox = current_steer_inbox()
    return inbox is not None and inbox.has_pending()


def withheld_answers(calls: list[dict[str, Any]], context: ChatTurnContext | None) -> tuple[dict[str, str], int]:
    refusal = refusal_for(context)
    answers = {str(call.get("id") or ""): text for call in calls if (text := refusal(call)) is not None}
    refused = len(answers)
    if _steer_pending():
        answers |= {
            str(call.get("id") or ""): HELD_FOR_STEER
            for call in calls
            if call.get("id") not in answers and is_write_call(call)
        }
    return answers, refused


class ToolGuardMiddleware(AgentMiddleware[RoundState, ChatTurnContext]):
    state_schema = RoundState

    async def aafter_model(self, state: RoundState, runtime: Runtime[ChatTurnContext]) -> dict[str, Any] | None:
        response, answered = round_of(state["messages"])
        if response is None:
            return None
        calls = [call for call in response.tool_calls if isinstance(call, dict) and call.get("id") not in answered]
        answers, refused = withheld_answers(calls, runtime.context)
        if not answers:
            return None
        round_index = state.get("retrieval_round", 0)
        if refused:
            emit_refused_source(round_index=round_index, withheld=refused)
        if len(answers) > refused:
            emit_steered_writes(round_index=round_index, withheld=len(answers) - refused)
        logger.info("Round %d: %d refused, %d held for a steer", round_index, refused, len(answers) - refused)
        names = {str(call.get("id") or ""): str(call.get("name") or "") for call in calls}
        return {
            "messages": [
                ToolMessage(content=text, name=names[call_id], tool_call_id=call_id)
                for call_id, text in answers.items()
            ]
        }

    async def awrap_tool_call(
        self,
        request: ToolCallRequest,
        handler: Callable[[ToolCallRequest], Awaitable[ToolMessage | Command]],
    ) -> ToolMessage | Command:
        executing = request.state.get("executing_round")
        refusal = refusal_for(request.runtime.context)
        with (
            retrieval_round_scope(executing),
            chat_model_scope(model_name_of(turn_model(request.runtime.context))),
            bound_skills(turn_skills(request.runtime.context)),
            tool_call_scope(request.tool_call.get("id")),
            nested_calls.refusing(lambda name, args: refusal({"name": name, "args": args})),
        ):
            return await report_collections_read(request, handler)


def _tool_error(exc: Exception, request: ToolCallRequest) -> str:
    logger.warning("Tool %s failed: %s", request.tool_call.get("name"), exc)
    return render_tool_error(exc)


class BoundToolsMiddleware(AgentMiddleware):
    def __init__(self, bound: tuple[Any, ...]) -> None:
        super().__init__()
        self._bound = bound

    def _with_bound(self, request: ModelRequest) -> ModelRequest:
        present = {getattr(tool, "name", None): tool for tool in request.tools}
        if not present or all(tool.name in present for tool in self._bound if tool.name in GATED_BY_NAME):
            return request
        ours = {tool.name for tool in self._bound}
        theirs = [tool for name, tool in present.items() if name not in ours]
        return request.override(tools=[*theirs, *(present.get(tool.name, tool) for tool in self._bound)])

    def wrap_model_call(self, request: ModelRequest, handler: Callable[[ModelRequest], ModelResponse]) -> ModelResponse:
        return handler(self._with_bound(request))

    async def awrap_model_call(
        self, request: ModelRequest, handler: Callable[[ModelRequest], Awaitable[ModelResponse]]
    ) -> ModelResponse:
        return await handler(self._with_bound(request))


def middleware(build: BuildContext) -> list[Any]:
    limit = getattr(build.config, "max_tool_calls_per_turn", DEFAULT_MAX_TOOL_CALLS_PER_TURN)
    return [
        BoundToolsMiddleware(build.tools),
        ToolGuardMiddleware(),
        ToolCallLimitMiddleware(run_limit=limit, exit_behavior="continue"),
        ToolErrorMiddleware(on_error=_tool_error),
    ]
