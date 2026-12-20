from __future__ import annotations

import logging
from collections.abc import Sequence
from typing import Any

from langchain_core.messages import AIMessage
from langchain_core.messages import BaseMessage
from langchain_core.messages import HumanMessage

from agent.common import content_to_text

logger = logging.getLogger(__name__)

SEED_NODE = "model"


def _prose(message: BaseMessage) -> BaseMessage | None:
    if isinstance(message, HumanMessage):
        return message
    if not isinstance(message, AIMessage):
        return None
    text = content_to_text(message.content).strip()
    return AIMessage(content=text, id=message.id) if text else None


def prose_history(messages: Sequence[BaseMessage]) -> list[BaseMessage]:
    seeded = [kept for kept in map(_prose, messages) if kept is not None]
    while seeded and not isinstance(seeded[-1], AIMessage):
        seeded.pop()
    return seeded


async def legacy_history(checkpointer: Any, thread_id: str) -> list[BaseMessage]:
    if checkpointer is None or not thread_id:
        return []
    saved = await checkpointer.aget_tuple({"configurable": {"thread_id": thread_id}})
    values = (saved.checkpoint.get("channel_values") or {}) if saved is not None else {}
    return list(values.get("messages") or [])


async def import_legacy_thread(graph: Any, legacy_thread_id: str, deep_config: Any) -> int:
    seeded = prose_history(await legacy_history(graph.checkpointer, legacy_thread_id))
    if not seeded:
        return 0
    await graph.aupdate_state(deep_config, {"messages": seeded}, as_node=SEED_NODE)
    logger.info("Deep chat: seeded %d messages of thread %s from its legacy history", len(seeded), legacy_thread_id)
    return len(seeded)
