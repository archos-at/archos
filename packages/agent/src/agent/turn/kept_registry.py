from __future__ import annotations

import json
from typing import Any

from agent.tools.documents import draft_store
from agent.tools.execute.tool_data import is_erased

KEPT_KEY = "registry"


def registry_namespace(conversation_id: str) -> tuple[str, str, str]:
    return ("conversation", conversation_id, "citations")


async def keep_registry(conversation_id: str, entries: list[dict[str, Any]]) -> None:
    if await is_erased(conversation_id):
        return
    store = await draft_store.get_draft_store()
    await store.aput(registry_namespace(conversation_id), KEPT_KEY, {"entries": json.dumps(entries)}, index=False)
    if await is_erased(conversation_id):
        await delete_kept_registry(conversation_id)


async def kept_registry(conversation_id: str) -> list[dict[str, Any]] | None:
    store = await draft_store.get_draft_store()
    item = await store.aget(registry_namespace(conversation_id), KEPT_KEY)
    return json.loads(item.value["entries"]) if item is not None else None


async def delete_kept_registry(conversation_id: str) -> None:
    store = await draft_store.get_draft_store()
    await store.adelete(registry_namespace(conversation_id), KEPT_KEY)
