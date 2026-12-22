from __future__ import annotations

import logging
from collections.abc import Awaitable
from collections.abc import Callable
from collections.abc import Sequence
from typing import Any

from langchain.agents.middleware import AgentMiddleware
from langchain.agents.middleware import ModelRequest
from langchain.agents.middleware import ModelResponse
from langchain.agents.middleware import hook_config
from langchain_core.messages import AIMessage
from langchain_core.messages import HumanMessage
from langgraph.runtime import Runtime

from agent.common import content_to_text
from agent.common.door_operations import WORKSPACE_CALL
from agent.core.answer_pipeline import this_turn
from agent.core.deep.context import ChatTurnContext
from agent.core.deep.middleware.rounds import RoundState
from agent.core.deep.stack import BuildContext
from agent.observability.retrieval_trace import emit_step_span

logger = logging.getLogger(__name__)

CARD_ASKED = "card_asked"
CHANGE_OPERATION = "cad-change"
OPEN_MODEL_WORDS = "this project's model as it stands now"
CHANGES_WORDS = "changes to the asker's Archicad model prepared in this conversation"

CARD_ANCHOR = (
    "From the platform: your answer shows no card, so the person has no button to press. What an earlier answer "
    "proposed may be applied, taken back or dismissed by now. If the person asked for a change to the model in "
    "their last message, make it now with cad-change `act: preview`, also when the same was proposed before; its "
    "answer says when nothing is left to change. If they did not ask for a change, write the same answer again."
)


def has_changes_in_the_open_model(workspace: str | None) -> bool:
    return workspace is not None and OPEN_MODEL_WORDS in workspace and CHANGES_WORDS in workspace


def acted_on_the_model(messages: Sequence[Any]) -> bool:
    calls = [call for message in messages for call in getattr(message, "tool_calls", None) or []]
    return any((call.get("args") or {}).get("name") == CHANGE_OPERATION for call in calls)


def with_help(tool: Any, open_model_help: str) -> Any:
    if getattr(tool, "name", None) != WORKSPACE_CALL:
        return tool
    return tool.model_copy(update={"description": f"{tool.description}\n\n{open_model_help}"})


class OpenModelInTheCallMiddleware(AgentMiddleware[RoundState, ChatTurnContext]):
    async def awrap_model_call(
        self, request: ModelRequest, handler: Callable[[ModelRequest], Awaitable[ModelResponse]]
    ) -> ModelResponse:
        context = request.runtime.context if request.runtime else None
        open_model_help = context.turn.open_model_help if context else None
        if not open_model_help:
            return await handler(request)
        return await handler(request.override(tools=[with_help(tool, open_model_help) for tool in request.tools]))


class CardBehindTheAnswerMiddleware(AgentMiddleware[RoundState, ChatTurnContext]):
    state_schema = RoundState

    async def awrap_model_call(
        self, request: ModelRequest, handler: Callable[[ModelRequest], Awaitable[ModelResponse]]
    ) -> ModelResponse:
        if not request.state.get(CARD_ASKED):
            return await handler(request)
        return await handler(request.override(messages=[*request.messages, HumanMessage(content=CARD_ANCHOR)]))

    @hook_config(can_jump_to=["model"])
    async def aafter_model(self, state: RoundState, runtime: Runtime[ChatTurnContext]) -> dict[str, Any] | None:
        if state.get(CARD_ASKED) is not None:
            return {CARD_ASKED: False} if state.get(CARD_ASKED) else None
        last = state["messages"][-1] if state.get("messages") else None
        if not isinstance(last, AIMessage) or last.tool_calls or not content_to_text(last.content or "").strip():
            return None
        workspace = runtime.context.turn.workspace_block if runtime.context else None
        if state.get("synthesis") or not has_changes_in_the_open_model(workspace):
            return None
        if acted_on_the_model(this_turn(state["messages"])):
            return None
        logger.info("Open model: the answer shows no card; it is asked once whether a change was wanted")
        emit_step_span("turn.card_asked", {}, {"asked": True})
        return {CARD_ASKED: True, "jump_to": "model"}


def middleware(build: BuildContext) -> list[Any]:
    return [OpenModelInTheCallMiddleware(), CardBehindTheAnswerMiddleware()]
