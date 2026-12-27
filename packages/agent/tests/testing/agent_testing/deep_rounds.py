from __future__ import annotations

from collections.abc import Mapping
from collections.abc import Sequence
from dataclasses import dataclass
from typing import Any

from langchain.agents import create_agent
from langchain_core.messages import AIMessage
from langchain_core.messages import BaseMessage
from langchain_core.messages import HumanMessage
from langchain_core.messages import ToolMessage
from langgraph.checkpoint.memory import InMemorySaver

from agent.common import LLMProvider
from agent.common.turn_budget import without_turn_budget
from agent.core.deep.context import ChatTurnContext
from agent.core.deep.middleware.guards import DISABLED_SOURCES
from agent.core.deep.middleware.guards import ToolGuardMiddleware
from agent.core.deep.middleware.rounds import RoundBudgetMiddleware
from agent.core.deep.middleware.turn import TURN_LLM_PROVIDER
from agent.core.deep.middleware.turn import TurnModelMiddleware
from agent.core.deep.middleware.turn import TurnStartMiddleware
from agent.core.deep.middleware.turn import turn_fresh
from agent.core.models.conversation import ConversationState


@dataclass
class TurnRun:
    values: dict[str, Any]

    @property
    def messages(self) -> list[BaseMessage]:
        return list(self.values["messages"])

    def answer_for(self, call_id: str) -> str:
        (message,) = [m for m in self.messages if isinstance(m, ToolMessage) and m.tool_call_id == call_id]
        return without_turn_budget(str(message.content))

    def shown_for(self, call_id: str) -> str:
        (message,) = [m for m in self.messages if isinstance(m, ToolMessage) and m.tool_call_id == call_id]
        return str(message.content)

    def asked(self) -> list[str]:
        return [c["id"] for m in self.messages if isinstance(m, AIMessage) for c in (m.tool_calls or [])]

    def answered(self) -> list[str]:
        return [m.tool_call_id for m in self.messages if isinstance(m, ToolMessage)]


class DeepRounds:
    def __init__(
        self,
        model: Any,
        tools: Sequence[Any],
        *,
        max_input_tokens: int = 0,
        provider: LLMProvider | None = None,
        inner: Sequence[Any] = (),
    ) -> None:
        self.provider = provider
        self.graph = create_agent(
            model=model,
            tools=list(tools),
            middleware=[
                TurnStartMiddleware(turn_fresh()),
                TurnModelMiddleware(),
                RoundBudgetMiddleware(max_input_tokens=max_input_tokens),
                ToolGuardMiddleware(),
                *inner,
            ],
            context_schema=ChatTurnContext,
            checkpointer=InMemorySaver(),
        )

    async def turn(
        self,
        question: str = "Wie lang darf der Fluchtweg sein?",
        *,
        disabled: set[str] = frozenset(),
        extras: Mapping[str, Any] | None = None,
        thread: str = "t1",
    ) -> TurnRun:
        context = ChatTurnContext(
            conversation_id="c1",
            thread_id=thread,
            turn=ConversationState(messages=[HumanMessage(content=question)]),
            extras={
                DISABLED_SOURCES: frozenset(disabled),
                **({TURN_LLM_PROVIDER: self.provider} if self.provider is not None else {}),
                **(extras or {}),
            },
        )
        config = {"configurable": {"thread_id": thread}, "recursion_limit": 200}
        await self.graph.ainvoke({"messages": [HumanMessage(content=question)]}, config=config, context=context)
        snapshot = await self.graph.aget_state(config)
        return TurnRun(dict(snapshot.values))
