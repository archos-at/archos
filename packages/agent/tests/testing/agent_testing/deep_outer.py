from __future__ import annotations

from collections.abc import Callable
from collections.abc import Sequence
from typing import Any

from langchain.agents import create_agent
from langchain_core.callbacks import AsyncCallbackManagerForLLMRun
from langchain_core.language_models import BaseChatModel
from langchain_core.messages import AIMessage
from langchain_core.messages import BaseMessage
from langchain_core.messages import HumanMessage
from langchain_core.outputs import ChatGeneration
from langchain_core.outputs import ChatResult
from langgraph.checkpoint.memory import InMemorySaver

from agent.core.deep.context import ChatTurnContext
from agent.core.deep.interrupts import astream_answering
from agent.core.deep.middleware.handoff import TURN_FIELDS
from agent.core.deep.middleware.guards import ToolGuardMiddleware
from agent.core.deep.middleware.handoff import HandoffMiddleware
from agent.core.deep.middleware.steering import SteeringMiddleware
from agent.core.deep.middleware.turn import TurnStartMiddleware
from agent.core.models import ConversationState
from nat.plugin_api import HumanResponseRadio
from nat.plugin_api import HumanResponseText
from nat.plugin_api import InteractionResponse
from nat.plugin_api import MultipleChoiceOption


class ScriptedModel(BaseChatModel):
    replies: list[AIMessage]
    requests: list[list[BaseMessage]] = []
    during: dict[int, Callable[[], Any]] = {}

    @property
    def _llm_type(self) -> str:
        return "scripted"

    def bind_tools(self, tools: Sequence[Any], **_kwargs: Any) -> ScriptedModel:
        return self

    def _generate(self, messages: list[BaseMessage], stop: Any = None, run_manager: Any = None, **_: Any) -> ChatResult:
        raise NotImplementedError

    async def _agenerate(
        self,
        messages: list[BaseMessage],
        stop: list[str] | None = None,
        run_manager: AsyncCallbackManagerForLLMRun | None = None,
        **_: Any,
    ) -> ChatResult:
        self.requests.append(list(messages))
        hook = self.during.get(len(self.requests))
        if hook is not None:
            hook()
        reply = self.replies[len(self.requests) - 1]
        return ChatResult(generations=[ChatGeneration(message=reply.model_copy())])


def scripted(*replies: AIMessage, during: dict[int, Callable[[], Any]] | None = None) -> ScriptedModel:
    return ScriptedModel(replies=list(replies), requests=[], during=dict(during or {}))


def call(name: str, call_id: str, **args: Any) -> dict[str, Any]:
    return {"name": name, "args": args, "id": call_id, "type": "tool_call"}


def outer_agent(model: ScriptedModel, tools: Sequence[Any], *, middleware: Sequence[Any] = ()) -> Any:
    return create_agent(
        model,
        tools=list(tools),
        middleware=[
            TurnStartMiddleware(dict.fromkeys(TURN_FIELDS)),
            SteeringMiddleware(),
            HandoffMiddleware(),
            ToolGuardMiddleware(),
            *middleware,
        ],
        context_schema=ChatTurnContext,
        checkpointer=InMemorySaver(),
    )


def turn_context(thread_id: str = "t1", **turn: Any) -> ChatTurnContext:
    return ChatTurnContext(conversation_id="c1", thread_id=thread_id, turn=ConversationState(messages=[], **turn))


def config(thread_id: str = "t1") -> dict[str, Any]:
    return {"configurable": {"thread_id": thread_id}}


class Person:
    def __init__(self, *answers: str | BaseException) -> None:
        self.answers = list(answers)
        self.prompts: list[Any] = []

    async def __call__(self, prompt: Any) -> InteractionResponse:
        self.prompts.append(prompt)
        answer = self.answers.pop(0)
        if isinstance(answer, BaseException):
            raise answer
        labels = [option.value for option in getattr(prompt, "options", [])]
        content: Any = (
            HumanResponseRadio(selected_option=MultipleChoiceOption(id="1", label=answer, value=answer))
            if answer in labels
            else HumanResponseText(text=answer)
        )
        return InteractionResponse(id="i-1", timestamp="2026-12-01T10:00:00Z", content=content)


async def run_turn(
    agent: Any, question: str, *, person: Person | None = None, thread_id: str = "t1", **turn: Any
) -> dict[str, Any]:
    async for _chunk in astream_answering(
        agent,
        {"messages": [HumanMessage(content=question)]},
        config=config(thread_id),
        context=turn_context(thread_id, **turn),
        ask=person or Person(),
        stream_mode="updates",
    ):
        pass
    return (await agent.aget_state(config(thread_id))).values
