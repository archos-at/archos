from __future__ import annotations

import asyncio
import logging
from collections import Counter

from fastapi import APIRouter
from fastapi import HTTPException
from fastapi import Request

from agent.common.files_contract import Changed
from agent.common.files_contract import Document

from .internal_auth import _require_internal_token

logger = logging.getLogger(__name__)

LEARNED_PATH = "/v1/documents/learned"
NOT_WRITTEN = "not_written"


def apply_changes(documents: list[Document]) -> dict[str, int]:
    from knowledge_layer import learned

    counts: Counter[str] = Counter()
    for document in documents:
        try:
            counts[learned.apply(document).value] += 1
        except Exception:
            logger.exception("What the file service learned of document %s was not written", document.id)
            counts[NOT_WRITTEN] += 1
    return dict(counts)


def add_documents_learned_routes(router: APIRouter) -> None:
    @router.post(LEARNED_PATH, tags=["documents"])
    async def documents_learned(request: Request, changed: Changed) -> dict[str, int]:
        _require_internal_token(request)
        counts = await asyncio.to_thread(apply_changes, changed.documents)
        if counts.get(NOT_WRITTEN):
            raise HTTPException(status_code=503, detail=counts)
        return counts
