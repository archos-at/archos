from __future__ import annotations

from collections.abc import Callable
from collections.abc import Sequence
from typing import Any

from langchain_core.messages import AIMessage
from langchain_core.messages import BaseMessage
from langchain_core.messages import HumanMessage
from langchain_core.tools import tool

from agent.common.message_utils import content_to_text
from agent.core.deep.context import ChatTurnContext
from agent.core.deep.harness import DeepChatHarness
from agent.core.models.conversation import ConversationState

from .deep_chat import ScriptedChatModel
from .deep_chat import deep_chat

TOOL_NAMES = ("knowledge_search", "search_operations", "read_file")


@tool(description="Search the knowledge base.")
def knowledge_search(query: str) -> str:
    return f"## OIB-RL 2\n\n### [1] `K-{query}`\n<document_content>\n{'Passage ' * 400}\n</document_content>\n"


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
        self.model = ScriptedChatModel()
        self.harness = DeepChatHarness(deep_chat(self.model, [knowledge_search]))
        self.graph = self.harness.graph
        self.contexts: list[ChatTurnContext] = []

    async def stored(self, thread: str) -> list[BaseMessage]:
        return await self.harness.history(thread)

    async def turn(
        self, context: ChatTurnContext, question: str, script: Sequence[AIMessage] | None = None
    ) -> list[list[BaseMessage]]:
        before = len(self.model.requests)
        self.model.script.extend(script if script is not None else answer_round(before))
        state = context.turn.model_copy(update={"messages": [HumanMessage(content=question)]})
        built = self.harness._context

        async def seeded(*args: Any) -> ChatTurnContext:
            real = await built(*args)
            real.extras.update(context.extras)
            self.contexts.append(real)
            return real

        self.harness._context = seeded
        try:
            async for _ in self.harness.stream(state, context.conversation_id):
                pass
        finally:
            self.harness._context = built
        return self.model.requests[before:]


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


def rendered_note(state: Any, tools: Sequence[Any] = ()) -> str:
    from agent.core.deep.middleware.prompt import render_turn_note

    fields = {name: getattr(state, name) for name in ConversationState.model_fields if hasattr(state, name)}
    turn = ConversationState(**{**fields, "messages": []})
    names = [tool["name"] if isinstance(tool, dict) else str(tool) for tool in tools]
    context = ChatTurnContext(conversation_id="conv-1", thread_id="conv-1:deep", turn=turn)
    return render_turn_note(context, names)
