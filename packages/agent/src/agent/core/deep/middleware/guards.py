from __future__ import annotations

import asyncio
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
from agent.common import turn_clock
from agent.common.data_sources import disabled_source_notice
from agent.common.data_sources import unavailable_source_ids
from agent.common.door_operations import handle_of
from agent.common.grounding_block import get_grounding_block
from agent.common.grounding_block import record_grounding_block
from agent.common.law_gate import law_sources_withheld
from agent.common.merged_routes import only_reads
from agent.common.model_vision import chat_model_scope
from agent.common.model_vision import model_name_of
from agent.common.steering import DOOR_CALL
from agent.common.steering import HELD_FOR_STEER
from agent.common.steering import current_steer_inbox
from agent.common.steering import is_write_call
from agent.common.tool_call_scope import tool_call_scope
from agent.common.tool_calls import tool_basename
from agent.common.tool_errors import render_tool_error
from agent.common.turn_budget import turn_budget_line
from agent.common.turn_notices import emit_refused_source
from agent.common.turn_notices import emit_steered_writes
from agent.common.turn_status import retrieval_round_scope
from agent.core.answer_pipeline import this_turn
from agent.core.deep.context import ChatTurnContext
from agent.core.deep.stack import BuildContext
from agent.core.models.conversation import ConversationState
from agent.skills.runtime import bound_skills
from agent.tools.execute.turn_scope import EXECUTE

from ..head import turn_skills
from .rounds import DEFAULT_MAX_INPUT_TOKENS_PER_TURN
from .rounds import RoundState
from .rounds import round_of
from .rounds import turn_input_tokens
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
        return out_of_scope.get(handle_of(name, call.get("args"))) or disabled_source_notice(
            name, disabled, call.get("args")
        )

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


def closes_its_round(messages: list[Any], call_id: str | None) -> bool:
    response, answered = round_of(messages)
    if response is None:
        return False
    running = [call.get("id") for call in response.tool_calls if call.get("id") not in answered]
    return bool(running) and running[-1] == call_id


def calls_this_turn(messages: list[Any]) -> int:
    return sum(len(getattr(message, "tool_calls", None) or ()) for message in this_turn(messages))


def with_line(result: ToolMessage, line: str) -> ToolMessage:
    if isinstance(result.content, str):
        shown = result.content + line
        if (block := get_grounding_block(result.content)) is not None:
            record_grounding_block(block, shown)
        return result.model_copy(update={"content": shown})
    return result.model_copy(update={"content": [*result.content, {"type": "text", "text": line.strip()}]})


class ToolGuardMiddleware(AgentMiddleware[RoundState, ChatTurnContext]):
    state_schema = RoundState

    def __init__(
        self,
        *,
        max_tool_calls: int = DEFAULT_MAX_TOOL_CALLS_PER_TURN,
        max_input_tokens: int = DEFAULT_MAX_INPUT_TOKENS_PER_TURN,
    ) -> None:
        super().__init__()
        self.max_tool_calls = max_tool_calls
        self.max_input_tokens = max_input_tokens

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
            result = await _within_the_turn(request, handler)
        return self._with_budget(request, result)

    def _with_budget(self, request: ToolCallRequest, result: ToolMessage | Command) -> ToolMessage | Command:
        messages = list(request.state.get("messages") or [])
        if not isinstance(result, ToolMessage) or not closes_its_round(messages, request.tool_call.get("id")):
            return result
        line = turn_budget_line(
            calls_used=calls_this_turn(messages),
            max_calls=self.max_tool_calls,
            input_spent=turn_input_tokens(),
            max_input=self.max_input_tokens,
        )
        return with_line(result, line) if line else result


OUT_OF_TIME = (
    "Error: this call was stopped because the time for this turn is nearly over. Answer from what you have and "
    "say what you could not check."
)
CHANGE_OUT_OF_TIME = (
    "Error: this call was stopped because the time for this turn is nearly over. What it was to change may be "
    "changed already, or may be waiting for the person's yes in this conversation or their inbox. Tell them that, "
    "and to look there before asking for it again. Do not say it worked, and do not repeat the call."
)
SCRIPT_OUT_OF_TIME = (
    "Error: this script was stopped because the time for this turn is nearly over. The calls it had made by then "
    "stand: what they were to change is changed, or is waiting for the person's yes in this conversation or their "
    "inbox. If it calls anything that changes something, tell them that, and to look there before asking for it "
    "again. Do not say it worked, and do not run it again."
)
NO_TIME_LEFT = "Not run: the time for this turn is nearly over. Answer from what you have."


def _stopped(request: ToolCallRequest, text: str) -> ToolMessage:
    call = request.tool_call
    return ToolMessage(content=text, name=call.get("name"), tool_call_id=call.get("id"), status="error")


def _stopped_midway(call: dict[str, Any]) -> str | None:
    """What a call that may change something answers when it is stopped; None for one that only looks things up."""
    name = tool_basename(str(call.get("name") or ""))
    if name == EXECUTE:
        return SCRIPT_OUT_OF_TIME
    if name != DOOR_CALL:
        return CHANGE_OUT_OF_TIME if is_write_call(call) else None
    given = call.get("args") or {}
    reads = only_reads(str(given.get("name") or "").strip(), given.get("input"))
    return None if reads else CHANGE_OUT_OF_TIME


async def _within_the_turn(
    request: ToolCallRequest, handler: Callable[[ToolCallRequest], Awaitable[ToolMessage | Command]]
) -> ToolMessage | Command:
    clock = turn_clock.current()
    if clock is None:
        return await handler(request)
    if clock.left_for_lookups() <= 0:
        return _stopped(request, NO_TIME_LEFT)
    stopped_midway = _stopped_midway(request.tool_call)
    budget = asyncio.timeout(clock.left_for_changes() if stopped_midway else clock.left_for_lookups())
    try:
        async with budget:
            return await handler(request)
    except TimeoutError:
        if not budget.expired():
            raise
        logger.warning("Tool %s stopped: the turn's time is nearly over", request.tool_call.get("name"))
        return _stopped(request, stopped_midway or OUT_OF_TIME)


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

    async def awrap_model_call(
        self, request: ModelRequest, handler: Callable[[ModelRequest], Awaitable[ModelResponse]]
    ) -> ModelResponse:
        return await handler(self._with_bound(request))


def middleware(build: BuildContext) -> list[Any]:
    limit = getattr(build.config, "max_tool_calls_per_turn", DEFAULT_MAX_TOOL_CALLS_PER_TURN)
    max_input = getattr(build.config, "max_input_tokens_per_turn", DEFAULT_MAX_INPUT_TOKENS_PER_TURN)
    return [
        BoundToolsMiddleware(build.tools),
        ToolGuardMiddleware(max_tool_calls=limit, max_input_tokens=max_input),
        ToolCallLimitMiddleware(run_limit=limit, exit_behavior="continue"),
        ToolErrorMiddleware(on_error=_tool_error),
    ]
