from __future__ import annotations

from collections.abc import Awaitable
from collections.abc import Callable
from collections.abc import Mapping
from typing import Any
from typing import NotRequired

from langchain.agents.middleware import AgentMiddleware
from langchain.agents.middleware import AgentState
from langchain.agents.middleware import ModelRequest
from langchain.agents.middleware import ModelResponse
from langchain_core.language_models import BaseChatModel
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
            request.override(model=model, model_settings={**request.model_settings, "parallel_tool_calls": True})
        )


def turn_fresh() -> dict[str, Any]:
    from .handoff import TURN_FIELDS
    from .rounds import TURN_FRESH

    return {**TURN_FRESH, **dict.fromkeys(TURN_FIELDS), "answer_result": None}


def middleware(build: BuildContext) -> list[Any]:
    from agent.agents.deep_researcher.factory import model_retry_middleware

    return [TurnStartMiddleware(turn_fresh()), model_retry_middleware(), TurnModelMiddleware()]
