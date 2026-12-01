from __future__ import annotations

from collections.abc import Callable
from collections.abc import Sequence
from dataclasses import dataclass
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

from agent.common.wire_v2 import InteractionRequestValue
from agent.core.deep.context import ChatTurnContext
from agent.core.deep.middleware.guards import ToolGuardMiddleware
from agent.core.deep.middleware.handoff import TURN_FIELDS
from agent.core.deep.middleware.handoff import HandoffMiddleware
from agent.core.deep.middleware.resume import FollowUpAfterUnansweredMiddleware
from agent.core.deep.middleware.steering import SteeringMiddleware
from agent.core.deep.middleware.turn import TurnStartMiddleware
from agent.core.deep.resume import Reply
from agent.core.deep.resume import bind_reply
from agent.core.deep.resume import open_interrupts
from agent.core.deep.resume import open_question
from agent.core.deep.resume import reset_reply
from agent.core.deep.resume import turn_input
from agent.core.models import ConversationState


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
            FollowUpAfterUnansweredMiddleware(),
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


@dataclass(frozen=True)
class Typed:
    text: str


class Person:
    def __init__(self, *answers: str | Typed) -> None:
        self.answers = list(answers)
        self.prompts: list[InteractionRequestValue] = []


async def run_turn(
    agent: Any, question: str, *, person: Person | None = None, thread_id: str = "t1", **turn: Any
) -> dict[str, Any]:
    person = person if person is not None else Person()
    cfg = config(thread_id)
    text, reply = question, None
    while True:
        token = bind_reply(reply)
        try:
            start = await turn_input(agent, cfg, [HumanMessage(content=text)])
        finally:
            reset_reply(token)
        context = turn_context(thread_id, **turn)
        context.extras.update(start.extras)
        async for _chunk in agent.astream(start.graph_input, config=cfg, context=context, stream_mode="updates"):
            pass
        pending = await open_interrupts(agent, cfg)
        if not pending:
            break
        asked = open_question(pending[0])
        person.prompts.append(asked)
        if not person.answers:
            break
        answer = person.answers.pop(0)
        if isinstance(answer, Typed):
            text, reply = answer.text, None
        else:
            text, reply = answer, Reply(asked.interaction_id, answer)
    return (await agent.aget_state(cfg)).values
