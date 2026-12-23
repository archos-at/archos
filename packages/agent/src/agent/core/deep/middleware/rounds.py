from __future__ import annotations

import logging
from collections.abc import Awaitable
from collections.abc import Callable
from typing import Annotated
from typing import Any
from typing import NotRequired

from langchain.agents.middleware import AgentMiddleware
from langchain.agents.middleware import AgentState
from langchain.agents.middleware import ModelRequest
from langchain.agents.middleware import ModelResponse
from langchain.agents.middleware.types import OmitFromInput
from langchain.agents.middleware.types import PrivateStateAttr
from langchain_core.messages import AIMessage
from langchain_core.messages import HumanMessage
from langchain_core.messages import ToolMessage
from langgraph.runtime import Runtime

from agent.common import content_to_text
from agent.common.cost_tracking import cost_tracker_var
from agent.common.retrieval_rounds import assistant_checkpoint
from agent.common.retrieval_status import emit_retrieval
from agent.common.retrieval_status import emit_synthesis
from agent.common.retrieval_status import record_round_announcement
from agent.common.tool_calls import is_retrieval_round
from agent.common.tool_calls import is_skill_read
from agent.common.tool_calls import tool_basename
from agent.common.turn_notices import emit_input_budget_exhausted
from agent.core.answer_pipeline import this_turn
from agent.core.deep.context import ChatTurnContext
from agent.core.deep.stack import BuildContext

logger = logging.getLogger(__name__)

DEFAULT_MAX_INPUT_TOKENS_PER_TURN = 600_000

CUTOFF_INPUT_TOKENS = "input_tokens"

SKILL_READ_SHAPE = "read_skill"

SYNTHESIS_ANCHOR = (
    "The research budget for this turn is spent; answer now from what you have and say what you could not check. "
    "Answer in the usual form: cite each passage you rely on by its [S…] id inline, and write no sources list. "
    "No further tool calls."
)

NO_TOOL_CALLS = "none"

_PARAMETER_REJECTION_STATUSES = frozenset({400, 422})


class RoundState(AgentState):
    rounds: NotRequired[Annotated[int, OmitFromInput]]
    retrieval_round: NotRequired[Annotated[int, OmitFromInput]]
    retrieval_rounds: NotRequired[Annotated[list[dict[str, Any]], OmitFromInput]]
    research_truncated: NotRequired[Annotated[bool | None, OmitFromInput]]
    synthesis: NotRequired[Annotated[str | None, PrivateStateAttr]]
    executing_round: NotRequired[Annotated[int | None, PrivateStateAttr]]
    cite_asked: NotRequired[Annotated[str | None, PrivateStateAttr]]
    empty_asked: NotRequired[Annotated[str | None, PrivateStateAttr]]
    card_asked: NotRequired[Annotated[bool | None, PrivateStateAttr]]


TURN_FRESH: dict[str, Any] = {
    "rounds": 0,
    "retrieval_round": 0,
    "retrieval_rounds": [],
    "research_truncated": None,
    "synthesis": None,
    "executing_round": None,
    "cite_asked": None,
    "empty_asked": None,
    "card_asked": None,
}


def round_of(messages: list[Any]) -> tuple[AIMessage | None, set[str]]:
    answered: set[str] = set()
    for message in reversed(messages):
        if isinstance(message, ToolMessage):
            answered.add(message.tool_call_id)
            continue
        return (message, answered) if isinstance(message, AIMessage) else (None, answered)
    return None, answered


def turn_input_tokens() -> int:
    tracker = cost_tracker_var.get()
    return 0 if tracker is None else tracker.prompt_tokens - tracker.cached_tokens


def tool_call_shape(messages: list[Any], *, limit: int = 24) -> list[str]:
    shape = [
        SKILL_READ_SHAPE if is_skill_read(call) else tool_basename(str(call.get("name") or ""))
        for message in messages
        for call in getattr(message, "tool_calls", None) or []
        if isinstance(call, dict) and call.get("name")
    ]
    return shape[:limit]


def _asks_for_tools(response: ModelResponse) -> bool:
    return any(getattr(message, "tool_calls", None) for message in response.result)


def _rejects_parameter(exc: BaseException) -> bool:
    status = getattr(exc, "status_code", None) or getattr(getattr(exc, "response", None), "status_code", None)
    return status in _PARAMETER_REJECTION_STATUSES


class RoundBudgetMiddleware(AgentMiddleware[RoundState, ChatTurnContext]):
    state_schema = RoundState

    def __init__(self, *, max_input_tokens: int = DEFAULT_MAX_INPUT_TOKENS_PER_TURN) -> None:
        super().__init__()
        self.max_input_tokens = max_input_tokens

    async def abefore_model(self, state: RoundState, runtime: Runtime[ChatTurnContext]) -> dict[str, Any] | None:
        if state.get("synthesis") or self.max_input_tokens <= 0:
            return None
        spent = turn_input_tokens()
        if spent < self.max_input_tokens:
            return None
        rounds = state.get("rounds", 0)
        shape = tool_call_shape(this_turn(state["messages"]))
        logger.warning(
            "Forcing synthesis: input spent %d of %d, rounds=%d shape=%s",
            spent,
            self.max_input_tokens,
            rounds,
            ">".join(shape) or "-",
        )
        emit_input_budget_exhausted(limit=self.max_input_tokens, spent=spent, rounds=rounds, shape=shape)
        if rounds > 0:
            emit_synthesis()
        return {"synthesis": CUTOFF_INPUT_TOKENS, "research_truncated": True}

    async def awrap_model_call(
        self,
        request: ModelRequest,
        handler: Callable[[ModelRequest], Awaitable[ModelResponse]],
    ) -> ModelResponse:
        if not request.state.get("synthesis"):
            return await handler(request)
        anchored = request.override(
            messages=[*request.messages, HumanMessage(content=SYNTHESIS_ANCHOR)], tool_choice=NO_TOOL_CALLS
        )
        try:
            response = await handler(anchored)
        except Exception as exc:  # noqa: BLE001 - re-raised unless the provider rejects tool_choice
            if not _rejects_parameter(exc):
                raise
            logger.warning("Forced synthesis: tool_choice=none rejected (%s); answering tool-free", exc)
        else:
            if not _asks_for_tools(response):
                return response
            logger.warning("Forced synthesis: tool_choice=none was ignored; answering tool-free")
        return await handler(anchored.override(tools=[], tool_choice=None))

    async def aafter_model(self, state: RoundState, runtime: Runtime[ChatTurnContext]) -> dict[str, Any] | None:
        response, answered = round_of(state["messages"])
        if response is None:
            return None
        rounds = state.get("rounds", 0)
        calls = [call for call in response.tool_calls if isinstance(call, dict)]
        if not calls:
            if rounds > 0 and not state.get("synthesis") and content_to_text(response.content or "").strip():
                emit_synthesis()
            return None
        ran = [call for call in calls if call.get("id") not in answered]
        round_index = state.get("retrieval_round", 0)
        logger.info("Round of %d tool call(s), %d run. Rounds spent: %d", len(calls), len(ran), rounds + 1)
        update: dict[str, Any] = {"rounds": rounds + 1, "executing_round": None}
        if not ran:
            return update
        conclusion = assistant_checkpoint(response)
        announced = emit_retrieval(ran, round_index=round_index, conclusion=conclusion)
        record = record_round_announcement(round_index=round_index, calls=ran, conclusion=conclusion)
        update["retrieval_round"] = round_index + (1 if announced else 0)
        update["executing_round"] = round_index if is_retrieval_round(ran) else None
        if record is not None:
            update["retrieval_rounds"] = [*state.get("retrieval_rounds", []), record]
        return update


def middleware(build: BuildContext) -> list[Any]:
    limit = getattr(build.config, "max_input_tokens_per_turn", DEFAULT_MAX_INPUT_TOKENS_PER_TURN)
    return [RoundBudgetMiddleware(max_input_tokens=limit)]
