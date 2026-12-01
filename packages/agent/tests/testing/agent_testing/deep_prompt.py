from __future__ import annotations

from collections.abc import Callable
from collections.abc import Sequence
from typing import Any

from langchain.agents import create_agent
from langchain_core.language_models.fake_chat_models import GenericFakeChatModel
from langchain_core.messages import AIMessage
from langchain_core.messages import BaseMessage
from langchain_core.messages import HumanMessage
from langchain_core.outputs import ChatGeneration
from langchain_core.outputs import ChatResult
from langchain_core.tools import tool
from langgraph.checkpoint.memory import InMemorySaver

from agent.common.message_utils import content_to_text
from agent.core.deep.context import ChatTurnContext
from agent.core.deep.middleware.prompt import StaticPromptMiddleware
from agent.core.deep.middleware.prompt import prepare_turn
from agent.core.deep.middleware.prompt import sentinel_system_message
from agent.core.models.conversation import ConversationState

TOOL_NAMES = ("knowledge_search", "workspace__search", "read_file")


@tool(description="Search the knowledge base.")
def knowledge_search(query: str) -> str:
    return f"--- Result 1 ---\nSource: OIB-RL 2\nCitation: K-{query}\n\n" + ("Passage " * 400)


class ScriptedModel(GenericFakeChatModel):
    sent: list[list[BaseMessage]] = []
    script: list[AIMessage] = []

    def bind_tools(self, tools: Any, **kwargs: Any) -> ScriptedModel:
        return self

    def _generate(self, messages: list[BaseMessage], stop: Any = None, run_manager: Any = None, **kwargs: Any):
        self.sent.append(list(messages))
        return ChatResult(generations=[ChatGeneration(message=self.script.pop(0))])


def answer_round(turn: int) -> list[AIMessage]:
    return [
        AIMessage(
            content="", tool_calls=[{"id": f"c{turn}", "name": "knowledge_search", "args": {"query": str(turn)}}]
        ),
        AIMessage(content=f"Antwort {turn} [1] " * 100),
    ]


def turn_context(conversation: str = "conv-1", **turn: Any) -> ChatTurnContext:
    return ChatTurnContext(
        conversation_id=conversation, thread_id=f"{conversation}:deep", turn=ConversationState(messages=[], **turn)
    )


class Stack:
    def __init__(self) -> None:
        self.model = ScriptedModel(messages=iter(()), sent=[], script=[])
        self.graph = create_agent(
            self.model,
            tools=[knowledge_search],
            system_prompt=sentinel_system_message(),
            middleware=[StaticPromptMiddleware()],
            context_schema=ChatTurnContext,
            checkpointer=InMemorySaver(),
        )

    async def stored(self, thread: str) -> list[BaseMessage]:
        snapshot = await self.graph.aget_state({"configurable": {"thread_id": thread}})
        return list((snapshot.values or {}).get("messages", []))

    async def turn(
        self, context: ChatTurnContext, question: str, script: Sequence[AIMessage] | None = None
    ) -> list[list[BaseMessage]]:
        before = len(self.model.sent)
        self.model.script.extend(script if script is not None else answer_round(len(self.model.sent)))
        stored = await self.stored(context.thread_id)
        messages = await prepare_turn(context, stored, HumanMessage(content=question), TOOL_NAMES)
        await self.graph.ainvoke(
            {"messages": messages}, config={"configurable": {"thread_id": context.thread_id}}, context=context
        )
        return self.model.sent[before:]


def wire(message: BaseMessage) -> str:
    calls = "".join(f"{c['id']}{c['name']}{c['args']}" for c in getattr(message, "tool_calls", None) or [])
    return f"<{message.type}:{getattr(message, 'tool_call_id', '')}>{content_to_text(message.content)}{calls}"


def wire_text(request: Sequence[BaseMessage]) -> str:
    return "".join(wire(message) for message in request)


def shared(before: Sequence[BaseMessage], after: Sequence[BaseMessage], text: Callable = wire_text) -> int:
    old, new = text(before), text(after)
    count = 0
    for a, b in zip(old, new, strict=False):
        if a != b:
            break
        count += 1
    return count
