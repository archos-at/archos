from __future__ import annotations

import hashlib
import logging
from collections.abc import AsyncIterator
from typing import Any
from typing import Literal

from agent.common.wire_v2 import EventBody
from agent.core.models import ConversationState
from agent.observability.langfuse_trace_attributes import record_trace_metadata

from .harness import DeepChatHarness
from .import_legacy import import_legacy_thread
from .import_legacy import legacy_history

logger = logging.getLogger(__name__)

ChatHarnessMode = Literal["legacy", "deep", "compare"]


def compare_arm(thread_id: str) -> Literal["legacy", "deep"]:
    return "deep" if hashlib.sha256(thread_id.encode()).digest()[0] % 2 else "legacy"


class PinnedHarness:
    def __init__(self, *, legacy: Any, deep: DeepChatHarness, mode: ChatHarnessMode) -> None:
        if mode == "legacy":
            raise ValueError("chat_harness: legacy runs the ConversationGraph alone")
        self.legacy = legacy
        self.deep = deep
        self.mode = mode

    async def choose(self, thread_id: str) -> Any:
        if await self.deep.has_thread(thread_id):
            return self.deep
        if await legacy_history(self.legacy.graph, thread_id):
            if self.mode == "compare":
                return self.legacy
            await import_legacy_thread(self.legacy.graph, self.deep, thread_id)
            return self.deep
        if self.mode == "deep" or compare_arm(thread_id) == "deep":
            return self.deep
        return self.legacy

    async def stream(
        self, state: ConversationState, thread_id: str | None = None
    ) -> AsyncIterator[EventBody | ConversationState]:
        agent = await self.choose(thread_id or "")
        record_trace_metadata(chat_harness="deep" if agent is self.deep else "legacy")
        async for item in agent.stream(state, thread_id=thread_id):
            yield item

    async def append_context_message(self, thread_id: str, text: str) -> None:
        if not thread_id or not text:
            return
        agent = await self.choose(thread_id)
        await agent.append_context_message(thread_id, text)
