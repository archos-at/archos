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
from langgraph.runtime import Runtime

from agent.citations.session import get_turn_captures
from agent.citations.uncited_law import law_named_but_uncited
from agent.common import content_to_text
from agent.core.deep.context import ChatTurnContext
from agent.core.deep.middleware.rounds import RoundState
from agent.core.deep.stack import BuildContext
from agent.observability.retrieval_trace import emit_step_span

logger = logging.getLogger(__name__)

CITE_ASKED = "cite_asked"

CITE_ANCHOR = (
    "Your answer names {works} and cites no passage, though this turn read these passages of it: {keys}. "
    "Write the answer again with the same content and no further tool calls: cite the passage that states "
    "what you say inline as [1], and close with the sources heading and its line, the citation key copied exactly."
)


def cite_anchor(named: dict[str, list[str]]) -> str:
    works = ", ".join(named)
    keys = "; ".join(f"`{key}`" for keys in named.values() for key in keys)
    return CITE_ANCHOR.format(works=works, keys=keys)


class CiteWhatWasReadMiddleware(AgentMiddleware[RoundState, ChatTurnContext]):
    state_schema = RoundState

    async def awrap_model_call(
        self,
        request: ModelRequest,
        handler: Callable[[ModelRequest], Awaitable[ModelResponse]],
    ) -> ModelResponse:
        anchor = request.state.get(CITE_ASKED)
        if not anchor:
            return await handler(request)
        return await handler(request.override(messages=[*request.messages, HumanMessage(content=anchor)]))

    @hook_config(can_jump_to=["model"])
    async def aafter_model(self, state: RoundState, runtime: Runtime[ChatTurnContext]) -> dict[str, Any] | None:
        if state.get(CITE_ASKED) is not None:
            return {CITE_ASKED: ""} if state.get(CITE_ASKED) else None
        last = state["messages"][-1] if state.get("messages") else None
        if not isinstance(last, AIMessage) or last.tool_calls or state.get("synthesis"):
            return None
        named = law_named_but_uncited(content_to_text(last.content or ""), get_turn_captures())
        if not named:
            return None
        logger.info("Cite: the answer names %s without a citation; it is written again once", list(named))
        emit_step_span("turn.cite_again", {"works": list(named)}, {"asked": True})
        return {CITE_ASKED: cite_anchor(named), "jump_to": "model"}


def middleware(build: BuildContext) -> list[Any]:
    return [CiteWhatWasReadMiddleware()]
