from __future__ import annotations

import asyncio
import logging
from dataclasses import replace

from fastapi import APIRouter
from fastapi import HTTPException
from fastapi import Request

from ..models.knowledge_mark import KnowledgeMarkResult
from ..models.knowledge_mark import KnowledgeMarkUpdate
from .internal_auth import _require_internal_token

logger = logging.getLogger(__name__)


def _is_base_corpus(collection: str) -> bool:
    from agent.common.source_kinds import BASE_CORPUS_COLLECTION
    from agent.common.source_kinds import current_collection

    return current_collection(collection) == BASE_CORPUS_COLLECTION


def _mark(update: KnowledgeMarkUpdate) -> bool | None:
    from agent import corpus_store
    from agent.oib_sync import declare_mark

    if corpus_store.get_file(update.file_name) is None:
        return None
    current = corpus_store.get_mark(update.file_name) or corpus_store.FileMark()
    changed = {field: getattr(update, field) for field in update.model_fields_set - {"file_name"}}
    corpus_store.set_mark(update.file_name, replace(current, **changed))
    return declare_mark(update.file_name)


def add_knowledge_mark_routes(router: APIRouter) -> None:

    @router.put(
        "/v1/collections/{collection_name}/knowledge-mark",
        response_model=KnowledgeMarkResult,
        tags=["collections"],
        summary="Set a base-corpus text's country, edition or release and declare it again to the file service",
    )
    async def put_knowledge_mark(
        collection_name: str, request: KnowledgeMarkUpdate, http_request: Request
    ) -> KnowledgeMarkResult:
        _require_internal_token(http_request)
        if not _is_base_corpus(collection_name):
            raise HTTPException(status_code=404, detail="Only a base-corpus text is marked here")
        try:
            declared = await asyncio.to_thread(_mark, request)
        except Exception as e:
            logger.exception("Marking %s failed", request.file_name)
            raise HTTPException(status_code=502, detail="the file service refused the declaration") from e
        if declared is None:
            raise HTTPException(status_code=404, detail=f"'{request.file_name}' is not in the base corpus")
        return KnowledgeMarkResult(
            collection=collection_name,
            file_name=request.file_name,
            edition_id=request.edition_id,
            released=request.released,
            declared=declared,
        )
