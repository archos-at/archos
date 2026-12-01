from __future__ import annotations

import itertools
from collections.abc import Awaitable
from collections.abc import Callable
from dataclasses import dataclass
from dataclasses import field
from typing import Any

from langchain_core.language_models import BaseChatModel
from langchain_core.messages import AIMessage
from langchain_core.messages import BaseMessage
from langchain_core.messages import HumanMessage
from langchain_core.outputs import ChatGeneration
from langchain_core.outputs import ChatResult
from langchain_core.runnables import RunnableLambda
from langchain_core.tools import BaseTool
from langchain_core.tools import tool
from langchain_core.utils.function_calling import convert_to_openai_tool
from langgraph.checkpoint.memory import InMemorySaver
from langgraph.runtime import Runtime
from langgraph.store.memory import InMemoryStore
from pydantic import Field

from agent.common import LLMProvider
from agent.common.wire_v2 import EventBody
from agent.core.agent import ChatAgent
from agent.core.conversation import ConversationGraph
from agent.core.deep.build import DeepChat
from agent.core.deep.build import compose_deep_chat
from agent.core.deep.context import ChatTurnContext
from agent.core.deep.harness import DeepChatHarness
from agent.core.models import ConversationState
from agent.turn.admission import TurnOutcome
from agent.turn.admission import answer_turn
from agent.turn.response import build_result

_ids = itertools.count(1)


class ScriptedChatModel(BaseChatModel):
    model_name: str = "scripted/chat-model"
    script: list[AIMessage] = Field(default_factory=list)
    requests: list[list[BaseMessage]] = Field(default_factory=list)
    tool_payloads: list[list[dict[str, Any]]] = Field(default_factory=list)
    observe: Any = None
    observed: list[Any] = Field(default_factory=list)

    @property
    def _llm_type(self) -> str:
        return "scripted"

    def bind_tools(self, tools, **kwargs):
        return self.bind(tools=list(tools), **kwargs)

    def _reply(self, messages: list[BaseMessage], kwargs: dict[str, Any]) -> ChatResult:
        self.requests.append(list(messages))
        if self.observe is not None:
            self.observed.append(self.observe())
        self.tool_payloads.append([convert_to_openai_tool(t) for t in kwargs.get("tools") or []])
        if not self.script:
            raise AssertionError(f"the script ran out after {len(self.requests) - 1} model calls")
        reply = self.script.pop(0).model_copy(update={"id": f"scripted-{next(_ids)}"})
        return ChatResult(generations=[ChatGeneration(message=reply)])

    def _generate(self, messages, stop=None, run_manager=None, **kwargs):
        return self._reply(list(messages), kwargs)

    async def _agenerate(self, messages, stop=None, run_manager=None, **kwargs):
        return self._reply(list(messages), kwargs)


@tool(description="Search the web.")
def web_search_tool(query: str) -> str:
    return f"results: {query}"


@dataclass
class FakeDeepResearch:
    calls: list[Any] = field(default_factory=list)

    async def __call__(self, state: Any) -> Any:
        self.calls.append(state)
        raise AssertionError("a scripted turn that does not escalate never reaches deep research")


@dataclass
class TurnRun:
    result: Any
    bodies: list[EventBody]
    state: ConversationState


@dataclass
class Harness:
    name: str
    agent: Any
    model: ScriptedChatModel

    async def turn(self, question: str, *, thread_id: str = "conv-parity", **fields: Any) -> TurnRun:
        state = ConversationState(messages=[HumanMessage(content=question)], **fields)
        bodies: list[EventBody] = []
        final: ConversationState | None = None
        async for item in answer_turn(self.agent, state, thread_id=thread_id, organization_id=None):
            if isinstance(item, TurnOutcome):
                final = item.state
            else:
                bodies.append(item)
        assert final is not None
        return TurnRun(build_result(final, [], "msg-parity"), bodies, final)


def deep_chat(
    model: ScriptedChatModel,
    tools: list[BaseTool] | None = None,
    *,
    checkpointer: Any = None,
    store: Any = None,
    research_config: Any = None,
) -> DeepChat:
    provider = LLMProvider()
    provider.set_default(model)
    graph, bound, backend = compose_deep_chat(
        model=model,
        tools=tools or [web_search_tool],
        store=store if store is not None else InMemoryStore(),
        checkpointer=checkpointer if checkpointer is not None else InMemorySaver(),
        research_config=research_config,
    )
    return DeepChat(graph=graph, provider=provider, tools=bound, backend=backend, research_config=None)


def deep_harness(model: ScriptedChatModel, tools: list[BaseTool] | None = None, **chat: Any) -> Harness:
    return Harness("deep", DeepChatHarness(deep_chat(model, tools, **chat)), model)


def legacy_harness(model: ScriptedChatModel, deep_research: FakeDeepResearch, *, checkpointer: Any = None) -> Harness:
    provider = LLMProvider()
    provider.set_default(model)
    agent = ChatAgent(llm_provider=provider, tools=[web_search_tool])
    graph = ConversationGraph(
        research_fn=agent.run,
        deep_research_fn=deep_research,
        clarifier_fn=None,
        checkpointer=checkpointer if checkpointer is not None else InMemorySaver(),
    )
    return Harness("legacy", graph, model)


def turn_context(conversation_id: str | None = "conv-parity", **extras: Any) -> ChatTurnContext:
    conversation = conversation_id or ""
    return ChatTurnContext(
        conversation_id=conversation,
        thread_id=f"{conversation}:deep",
        turn=ConversationState(messages=[]),
        extras=dict(extras),
    )


async def in_turn(context: ChatTurnContext, call: Callable[[], Awaitable[Any]]) -> Any:
    async def run(_: Any) -> Any:
        return await call()

    config = {"configurable": {"__pregel_runtime": Runtime(context=context)}}
    return await RunnableLambda(run).ainvoke(None, config=config)
