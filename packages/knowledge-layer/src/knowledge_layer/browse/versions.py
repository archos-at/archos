from __future__ import annotations

import asyncio
import logging
from collections.abc import Sequence

from agent.common import bff_http
from agent.common.stored_file import StoredFileUnavailable
from agent.common.stored_file import locate_stored_file
from agent.common.version_ref import history_lines

from .rows import FileRow

logger = logging.getLogger(__name__)

MAX_FILES_WITH_HISTORY = 3


async def _history(row: FileRow) -> list[str]:
    from knowledge_layer.view_image import _envelope_headers

    headers = _envelope_headers()
    if not headers or not bff_http.internal_token():
        return []
    try:
        stored = await asyncio.to_thread(
            locate_stored_file, row.collection, row.file_name, headers, document_id=row.document_id, history=True
        )
    except StoredFileUnavailable as unavailable:
        logger.info("revisions: no version history for a document (%s)", unavailable.reason)
        return []
    return history_lines(row.file_name, stored.answer.get("versions"))


async def version_blocks(members: Sequence[FileRow]) -> list[str]:
    """Each file of a chain keeps its own versions (re-uploads, drafts); the chain alone does not show them."""
    blocks = await asyncio.gather(*(_history(row) for row in members[:MAX_FILES_WITH_HISTORY]))
    return [line for block in blocks if len(block) > 2 for line in block]
