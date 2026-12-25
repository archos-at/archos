from __future__ import annotations

from collections.abc import Awaitable
from collections.abc import Callable
from collections.abc import Mapping
from collections.abc import Sequence
from typing import Any
from typing import NotRequired

from langchain.agents.middleware import AgentMiddleware
from langchain.agents.middleware import AgentState
from langchain.agents.middleware import ModelRequest
from langchain.agents.middleware import ModelResponse
from langchain.agents.middleware import ModelRetryMiddleware
from langchain_core.language_models import BaseChatModel
from langchain_core.messages import AIMessage
from langchain_core.messages import AnyMessage
from langchain_core.messages import ToolMessage
from langgraph.runtime import Runtime

from agent.common import LLMProvider
from agent.common import LLMRole
from agent.common.request_llm_context import read_request_llm_context
from agent.core.deep.context import ChatTurnContext
from agent.core.deep.stack import BuildContext

TURN_LLM_PROVIDER = "llm_provider"


async def turn_llm_provider(boot: LLMProvider) -> LLMProvider:
    return (await read_request_llm_context()).apply(boot)


def turn_model(context: ChatTurnContext | None) -> BaseChatModel | None:
    provider = context.extras.get(TURN_LLM_PROVIDER) if context is not None else None
    return provider.get(LLMRole.RESEARCHER) if isinstance(provider, LLMProvider) else None


class TurnFreshState(AgentState):
    answer_result: NotRequired[dict[str, Any] | None]


class TurnStartMiddleware(AgentMiddleware[Any, ChatTurnContext]):
    state_schema = TurnFreshState

    def __init__(self, fresh: Mapping[str, Any]) -> None:
        super().__init__()
        self._fresh = dict(fresh)

    async def abefore_agent(self, state: Any, runtime: Runtime[ChatTurnContext]) -> dict[str, Any]:
        return dict(self._fresh)


class TurnModelMiddleware(AgentMiddleware[Any, ChatTurnContext]):
    async def awrap_model_call(
        self,
        request: ModelRequest,
        handler: Callable[[ModelRequest], Awaitable[ModelResponse]],
    ) -> ModelResponse:
        model = turn_model(request.runtime.context) or request.model
        return await handler(
            request.override(
                model=model,
                messages=results_behind_their_calls(request.messages),
                model_settings={**request.model_settings, "parallel_tool_calls": True},
            )
        )


def results_behind_their_calls(messages: Sequence[AnyMessage]) -> list[AnyMessage]:
    ordered: list[AnyMessage] = []
    waiting: list[AnyMessage] = []
    unanswered: set[str | None] = set()
    for message in messages:
        if isinstance(message, AIMessage):
            ordered += [*waiting, message]
            waiting = []
            unanswered = {call["id"] for call in message.tool_calls}
        elif isinstance(message, ToolMessage) and message.tool_call_id in unanswered:
            ordered.append(message)
            unanswered.discard(message.tool_call_id)
        elif unanswered:
            waiting.append(message)
        else:
            ordered += [*waiting, message]
            waiting = []
    return [*ordered, *waiting]


def turn_fresh() -> dict[str, Any]:
    from .rounds import TURN_FRESH

    return {**TURN_FRESH, "answer_result": None}


def transient_model_error(exc: Exception) -> bool:
    import openai

    if isinstance(exc, (openai.RateLimitError, openai.APITimeoutError, openai.APIConnectionError)):
        return True
    return isinstance(exc, openai.APIStatusError) and 500 <= exc.status_code < 600


def middleware(build: BuildContext) -> list[Any]:
    retry = ModelRetryMiddleware(
        max_retries=2, backoff_factor=2.0, initial_delay=1.0, retry_on=transient_model_error, on_failure="error"
    )
    return [TurnStartMiddleware(turn_fresh()), retry, TurnModelMiddleware()]
