from __future__ import annotations

import logging
from collections.abc import Sequence
from typing import Any

from langchain_core.messages import AIMessage
from langchain_core.messages import BaseMessage
from langchain_core.messages import HumanMessage
from langchain_core.runnables import RunnableConfig

from agent.common import content_to_text

from .harness import DeepChatHarness
from .harness import thread_config

logger = logging.getLogger(__name__)

SEED_NODE = "model"


def prose_history(messages: Sequence[BaseMessage]) -> list[BaseMessage]:
    seeded: list[BaseMessage] = []
    for message in messages:
        if isinstance(message, HumanMessage):
            seeded.append(message)
        elif isinstance(message, AIMessage):
            text = content_to_text(message.content).strip()
            if text:
                seeded.append(AIMessage(content=text, id=message.id))
    while seeded and not isinstance(seeded[-1], AIMessage):
        seeded.pop()
    return seeded


async def legacy_history(legacy_graph: Any, thread_id: str) -> list[BaseMessage]:
    config: RunnableConfig = {"configurable": {"thread_id": thread_id}}
    snapshot = await legacy_graph.aget_state(config)
    return list((getattr(snapshot, "values", None) or {}).get("messages") or [])


async def import_legacy_thread(legacy_graph: Any, deep: DeepChatHarness, thread_id: str) -> int:
    seeded = prose_history(await legacy_history(legacy_graph, thread_id))
    if not seeded:
        return 0
    await deep.graph.aupdate_state(thread_config(thread_id), {"messages": seeded}, as_node=SEED_NODE)
    logger.info("Deep chat: seeded %d messages of thread %s from its legacy history", len(seeded), thread_id)
    return len(seeded)
