from __future__ import annotations

import uuid
from collections.abc import Sequence
from typing import Any

from langchain_core.tools import BaseTool
from langgraph.checkpoint.memory import InMemorySaver
from langgraph.store.memory import InMemoryStore

from agent.common import LLMProvider
from agent.common import LLMRole
from agent.core.models import ConversationState
from agent.core.models import ResearchAgentState
from agent.turn.context_parts import split_composite

from .build import DeepChat
from .build import compose_deep_chat
from .harness import ANSWER_LIFTS
from .harness import DeepChatHarness

JOB_THREAD_PREFIX = "job"


def _conversation(state: ResearchAgentState) -> ConversationState:
    shared = {name: getattr(state, name) for name in ConversationState.model_fields if name in type(state).model_fields}
    parts = split_composite(state.project_context)
    context = {
        "project_context": parts.profile,
        "project_memory": parts.notes,
        "proposal_decisions": parts.proposal_decisions,
        "review_decisions": parts.review_decisions,
        "folder_descriptions": parts.folder_descriptions,
        "office_folder_descriptions": parts.office_folder_descriptions,
    }
    return ConversationState(**{**shared, **context, "messages": list(state.messages)})


def _research(final: ConversationState) -> ResearchAgentState:
    fields = ResearchAgentState.model_fields
    lifted = {source: getattr(final, field) for source, field in ANSWER_LIFTS if source in fields}
    return ResearchAgentState(**{**lifted, "messages": list(final.messages)})


class DeepChatJob:
    state_model = ResearchAgentState

    def __init__(
        self,
        llm_provider: LLMProvider,
        tools: Sequence[BaseTool],
        verbose: bool = False,  # noqa: FBT001, FBT002 - the job worker's construction convention
        callbacks: list[Any] | None = None,
        research_config: Any = None,
    ) -> None:
        graph, bound, backend = compose_deep_chat(
            model=llm_provider.get(LLMRole.RESEARCHER),
            tools=list(tools),
            store=InMemoryStore(),
            checkpointer=InMemorySaver(),
            research_config=research_config,
        )
        self.harness = DeepChatHarness(
            DeepChat(graph=graph, provider=llm_provider, tools=bound, backend=backend, research_config=research_config),
            raises_failures=True,
        )

    async def run(self, state: ResearchAgentState) -> ResearchAgentState:
        final: ConversationState | None = None
        thread = f"{JOB_THREAD_PREFIX}:{uuid.uuid4().hex}"
        async for item in self.harness.stream(_conversation(state), thread):
            if isinstance(item, ConversationState):
                final = item
        if final is None:
            raise RuntimeError("the chat job's graph ended without a final state")
        return _research(final)
