from __future__ import annotations

import uuid
from collections.abc import Sequence
from dataclasses import dataclass
from typing import Any

from langchain_core.tools import BaseTool
from langgraph.checkpoint.memory import InMemorySaver
from langgraph.store.memory import InMemoryStore

from agent.common import LLMProvider
from agent.common import get_checkpointer
from agent.common.fenced_checkpointer import FencedCheckpointer
from agent.core.ask_user import deep_ask_user_tool
from agent.core.models import ConversationState
from agent.core.models import ResearchAgentState
from agent.tools.documents.draft_store import get_draft_store
from agent.turn.context_parts import split_composite

from .build import DeepChat
from .build import compose_deep_chat
from .harness import ANSWER_LIFTS
from .harness import STATE_KEYS
from .harness import DeepChatHarness

JOB_THREAD_PREFIX = "job"


def _conversation(state: ResearchAgentState) -> ConversationState:
    shared = {name: getattr(state, name) for name in ConversationState.model_fields if name in type(state).model_fields}
    parts = split_composite(state.project_context)
    context = {
        "project_context": parts.profile,
        "project_memory": parts.notes,
        "decision_log": parts.decision_log,
        "proposal_decisions": parts.proposal_decisions,
        "review_decisions": parts.review_decisions,
        "folder_descriptions": parts.folder_descriptions,
        "office_folder_descriptions": parts.office_folder_descriptions,
    }
    return ConversationState(**{**shared, **context, "messages": list(state.messages)})


def _research(final: ConversationState) -> ResearchAgentState:
    fields = ResearchAgentState.model_fields
    lifted = {source: getattr(final, field) for source, field in ANSWER_LIFTS if source in fields}
    kept = {name: getattr(final, name) for name in STATE_KEYS}
    return ResearchAgentState(
        **{**lifted, **kept, "messages": list(final.messages), "pending_interaction": final.pending_interaction}
    )


@dataclass(frozen=True)
class RunChat:
    """The chat a run owns: the run works on its thread, so a question it asks there is answered there."""

    conversation_id: str
    checkpoint_db: str


class DeepChatJob:
    state_model = ResearchAgentState

    def __init__(
        self,
        llm_provider: LLMProvider,
        tools: Sequence[BaseTool],
        research_config: Any = None,
        chat: RunChat | None = None,
    ) -> None:
        self._provider = llm_provider
        self._tools = [*tools, deep_ask_user_tool] if chat else list(tools)
        self._research_config = research_config
        self._chat = chat

    async def _harness(self) -> DeepChatHarness:
        chat = self._chat
        graph, bound = compose_deep_chat(
            model=self._provider.get(),
            tools=self._tools,
            store=await get_draft_store() if chat else InMemoryStore(),
            checkpointer=FencedCheckpointer(await get_checkpointer(chat.checkpoint_db)) if chat else InMemorySaver(),
            research_config=self._research_config,
        )
        return DeepChatHarness(
            DeepChat(graph=graph, provider=self._provider, tools=bound, research_config=self._research_config),
            raises_failures=True,
        )

    async def run(self, state: ResearchAgentState) -> ResearchAgentState:
        final: ConversationState | None = None
        thread = self._chat.conversation_id if self._chat else f"{JOB_THREAD_PREFIX}:{uuid.uuid4().hex}"
        harness = await self._harness()
        async for item in harness.stream(_conversation(state), thread):
            if isinstance(item, ConversationState):
                final = item
        if final is None:
            raise RuntimeError("the chat job's graph ended without a final state")
        return _research(final)
