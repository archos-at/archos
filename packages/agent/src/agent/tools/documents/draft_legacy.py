from __future__ import annotations

import logging

from langgraph.store.base import BaseStore

from agent.common.estate_paths import AGENT_FILE_ROOTS
from agent.common.estate_paths import LEGACY_DRAFT_ROOT

logger = logging.getLogger(__name__)

DRAFT_ROOT = AGENT_FILE_ROOTS["drafts"]


async def rename_legacy_draft_keys(store: BaseStore) -> int:
    pool = getattr(store, "conn", None)
    if pool is None or not hasattr(pool, "connection"):
        return 0
    prefix_len = len(LEGACY_DRAFT_ROOT) + 1
    statement = (
        "UPDATE store SET key = %(new)s || substr(key, %(cut)s) "
        "WHERE prefix LIKE 'conversation.%%.drafts' AND key LIKE %(like)s "
        "AND NOT EXISTS (SELECT 1 FROM store twin WHERE twin.prefix = store.prefix "
        "AND twin.key = %(new)s || substr(store.key, %(cut)s))"
    )
    try:
        async with pool.connection() as conn:
            cursor = await conn.execute(
                statement, {"new": DRAFT_ROOT, "cut": prefix_len, "like": f"{LEGACY_DRAFT_ROOT}%"}
            )
            moved = cursor.rowcount or 0
    except Exception:
        logger.warning("Could not rename legacy draft keys; they stay readable under their old root", exc_info=True)
        return 0
    if moved:
        logger.info("Moved %d draft keys from %s to %s", moved, LEGACY_DRAFT_ROOT, DRAFT_ROOT)
    return moved
