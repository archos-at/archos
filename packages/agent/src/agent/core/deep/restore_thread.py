from __future__ import annotations

import logging
from collections.abc import Sequence
from typing import Any

from langchain_core.messages import AIMessage
from langchain_core.messages import BaseMessage
from langchain_core.messages import HumanMessage
from langchain_core.messages import RemoveMessage
from langgraph.graph.message import REMOVE_ALL_MESSAGES

from agent.turn.earlier_messages import EarlierMessage
from agent.turn.earlier_messages import EarlierMessages

from .import_legacy import SEED_NODE

logger = logging.getLogger(__name__)

RESTORED_NOTE = (
    "[Restored conversation: its stored messages follow. What was read for those answers is no longer here, so read "
    "a source again before you rest a figure or a quote on it.]"
)
OLDER_NOTE = "[Older messages are not shown: conversation-message-list reads them.]"


def _spoken(message: EarlierMessage, *, named: bool) -> BaseMessage:
    if message.role == "assistant":
        return AIMessage(content=message.text)
    return HumanMessage(content=f"{message.author}: {message.text}" if named and message.author else message.text)


def restored_messages(earlier: EarlierMessages) -> list[BaseMessage]:
    authors = {message.author for message in earlier.messages if message.role == "user"}
    note = f"{RESTORED_NOTE}\n{OLDER_NOTE}" if earlier.more else RESTORED_NOTE
    spoken = [_spoken(message, named=len(authors) > 1) for message in earlier.messages]
    return [HumanMessage(content=note), *spoken]


def has_answer(messages: Sequence[BaseMessage]) -> bool:
    return any(isinstance(message, AIMessage) for message in messages)


async def restore_thread(graph: Any, config: Any, earlier: EarlierMessages) -> bool:
    messages = restored_messages(earlier)
    if not has_answer(messages):
        return False
    after_answer = max(index for index, message in enumerate(messages) if isinstance(message, AIMessage)) + 1
    answered = [RemoveMessage(id=REMOVE_ALL_MESSAGES), *messages[:after_answer]]
    await graph.aupdate_state(config, {"messages": answered}, as_node=SEED_NODE)
    if unanswered := messages[after_answer:]:
        await graph.aupdate_state(config, {"messages": unanswered})
    logger.info("Deep chat: restored %d stored messages into a thread that held no answer", len(earlier.messages))
    return True
