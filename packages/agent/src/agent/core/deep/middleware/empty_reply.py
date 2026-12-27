from __future__ import annotations

import logging
from collections.abc import Awaitable
from collections.abc import Callable
from typing import Any

from langchain.agents.middleware import AgentMiddleware
from langchain.agents.middleware import ModelRequest
from langchain.agents.middleware import ModelResponse
from langchain.agents.middleware import hook_config
from langchain_core.messages import AIMessage
from langchain_core.messages import HumanMessage
from langchain_core.messages import RemoveMessage
from langgraph.runtime import Runtime

from agent.common import content_to_text
from agent.core.deep.context import ChatTurnContext
from agent.core.deep.middleware.rounds import RoundState
from agent.core.deep.stack import BuildContext
from agent.observability.retrieval_trace import emit_step_span

logger = logging.getLogger(__name__)

EMPTY_ASKED = "empty_asked"

EMPTY_ANCHOR = "Your last reply had no text and no tool call. Answer the person now, in the usual form."
BROKEN_CALL_ANCHOR = (
    "Your last reply called {name} with arguments that are not valid JSON, so nothing ran. "
    "Make the call again with valid arguments, or answer the person."
)


def _anchor_for(reply: AIMessage) -> str:
    broken = reply.invalid_tool_calls
    return BROKEN_CALL_ANCHOR.format(name=broken[0].get("name") or "a tool") if broken else EMPTY_ANCHOR


def _is_empty(message: Any) -> bool:
    return isinstance(message, AIMessage) and not message.tool_calls and not content_to_text(message.content).strip()


class EmptyReplyMiddleware(AgentMiddleware[RoundState, ChatTurnContext]):
    state_schema = RoundState

    async def awrap_model_call(
        self, request: ModelRequest, handler: Callable[[ModelRequest], Awaitable[ModelResponse]]
    ) -> ModelResponse:
        anchor = request.state.get(EMPTY_ASKED)
        if not anchor:
            return await handler(request)
        return await handler(request.override(messages=[*request.messages, HumanMessage(content=anchor)]))

    @hook_config(can_jump_to=["model"])
    async def aafter_model(self, state: RoundState, runtime: Runtime[ChatTurnContext]) -> dict[str, Any] | None:
        asked = state.get(EMPTY_ASKED)
        if asked is not None:
            return {EMPTY_ASKED: ""} if asked else None
        last = state["messages"][-1] if state.get("messages") else None
        if not _is_empty(last):
            return None
        anchor = _anchor_for(last)
        logger.warning("The model replied with nothing (%s); it is asked once more", last.response_metadata)
        emit_step_span("turn.empty_reply", {"broken_call": bool(last.invalid_tool_calls)}, {"asked": True})
        return {EMPTY_ASKED: anchor, "messages": [RemoveMessage(id=last.id)], "jump_to": "model"}


def middleware(build: BuildContext) -> list[Any]:
    return [EmptyReplyMiddleware()]
