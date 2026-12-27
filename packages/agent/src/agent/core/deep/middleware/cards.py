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
from agent.core.deep.context import ChatTurnContext
from agent.core.deep.middleware.rounds import RoundState
from agent.core.deep.stack import BuildContext
from agent.observability.retrieval_trace import emit_step_span

logger = logging.getLogger(__name__)

CARD_ASKED = "card_asked"

CARD_ANCHOR = (
    "The person will not see {count} of the cards in your answer, so the words that announce them point at "
    "nothing: {refusals}. Write the answer again with the same content and no further tool calls: correct "
    "each such card, or leave it out together with the words that announce it."
)


def refused_cards(text: str, turn: Sequence[Any]) -> list[str]:
    from agent.cards.cited_limit import drop_unread_limits
    from agent.cards.model_cards import REFUSED_RETIRED_TYPE
    from agent.cards.model_cards import validate_model_card
    from agent.cards.retired_cards import retired_card_markdown
    from agent.common.answer_markdown_stream import read_answer
    from agent.core.envelope_cards import returned_by
    from agent.core.envelope_cards import unsourced_ids

    returned = returned_by(turn)
    refused: list[str] = []
    for number, payload in enumerate(read_answer(text).cards, start=1):
        card, refusal = validate_model_card(payload)
        if refusal is not None and not (refusal.kind == REFUSED_RETIRED_TYPE and retired_card_markdown(payload)):
            refused.append(f"card {number} ({refusal.card_type}): {refusal.message}")
        elif card is not None and (unsourced := unsourced_ids(card, returned)):
            refused.append(f"card {number} ({card['type']}): no tool returned {', '.join(unsourced[:5])} in this turn")
        elif card is not None and drop_unread_limits(card, returned.all_text):
            refused.append(
                f"card {number} ({card['type']}): a limit's `reference.excerpt` is not what a tool returned in this "
                "turn: copy the passage's words as they stand, or leave the limit and its verdict out"
            )
    return refused


class AnnouncedCardsMiddleware(AgentMiddleware[RoundState, ChatTurnContext]):
    state_schema = RoundState

    async def awrap_model_call(
        self, request: ModelRequest, handler: Callable[[ModelRequest], Awaitable[ModelResponse]]
    ) -> ModelResponse:
        anchor = request.state.get(CARD_ASKED)
        if not anchor:
            return await handler(request)
        return await handler(request.override(messages=[*request.messages, HumanMessage(content=anchor)]))

    @hook_config(can_jump_to=["model"])
    async def aafter_model(self, state: RoundState, runtime: Runtime[ChatTurnContext]) -> dict[str, Any] | None:
        from agent.cards.registry import get_card_registry
        from agent.core.answer_pipeline import this_turn

        if state.get(CARD_ASKED) is not None:
            return {CARD_ASKED: ""} if state.get(CARD_ASKED) else None
        last = state["messages"][-1] if state.get("messages") else None
        if not isinstance(last, AIMessage) or last.tool_calls or state.get("synthesis") or get_card_registry() is None:
            return None
        refused = refused_cards(content_to_text(last.content or ""), this_turn(state["messages"]))
        if not refused:
            return None
        logger.info("Cards: %d card(s) of the answer would be dropped; it is written again once", len(refused))
        emit_step_span("turn.cards_again", {"refused": refused}, {"asked": True})
        anchor = CARD_ANCHOR.format(count=len(refused), refusals="; ".join(refused))
        return {CARD_ASKED: anchor, "jump_to": "model"}


def middleware(build: BuildContext) -> list[Any]:
    return [AnnouncedCardsMiddleware()]
