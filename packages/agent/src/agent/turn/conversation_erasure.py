from __future__ import annotations

import asyncio
import os

from agent.citations.session import forget_session_registry
from agent.common import get_checkpointer
from agent.common.deep_thread import deep_thread_id
from agent.memory.shown_notes import forget_shown_notes
from agent.tools.documents.draft_store import delete_conversation_drafts
from agent.tools.execute.tool_data import delete_conversation_tool_data
from agent.turn.kept_registry import delete_kept_registry

CHECKPOINT_DSN_ENV = "CHECKPOINT_DB"


async def _delete_threads(conversation_id: str) -> None:
    dsn = os.environ.get(CHECKPOINT_DSN_ENV)
    if not dsn:
        return
    checkpointer = await get_checkpointer(dsn)
    for thread_id in (conversation_id, deep_thread_id(conversation_id)):
        await checkpointer.adelete_thread(thread_id)


async def erase_conversation(conversation_id: str) -> None:
    await delete_conversation_tool_data(conversation_id)
    await delete_conversation_drafts(conversation_id)
    await delete_kept_registry(conversation_id)
    await asyncio.to_thread(forget_session_registry, conversation_id)
    await asyncio.to_thread(forget_shown_notes, conversation_id)
    await _delete_threads(conversation_id)
