from __future__ import annotations

import asyncio
import logging
from collections import Counter
from typing import Any

from fastapi import APIRouter
from fastapi import Body
from fastapi import Header
from fastapi import HTTPException
from fastapi import Request
from pydantic import TypeAdapter
from pydantic import ValidationError

from agent.common.files_contract import Document

from .internal_auth import FILES_CALLBACK_TOKENS
from .internal_auth import _require_internal_token

logger = logging.getLogger(__name__)
DOCUMENT = TypeAdapter(Document)

LEARNED_PATH = "/v1/documents/learned"
NOT_WRITTEN = "not_written"
REFUSED = "refused"


def read_one(raw: Any) -> Document | str | None:
    try:
        return DOCUMENT.validate_python(raw)
    except ValidationError as exc:
        told_id = raw.get("id") if isinstance(raw, dict) else None
        logger.warning("A told document does not fit the contract (%d errors): %s", exc.error_count(), told_id)
        return told_id if isinstance(told_id, str) else None


def readable(told: list[Any]) -> tuple[list[Document], list[str]]:
    documents: list[Document] = []
    unreadable: list[str] = []
    for raw in told:
        one = read_one(raw)
        if isinstance(one, str):
            unreadable.append(one)
        elif one is not None:
            documents.append(one)
    return documents, unreadable


def apply_changes(documents: list[Document], organization_id: str | None = None) -> tuple[dict[str, int], list[str]]:
    from knowledge_layer import learned

    counts: Counter[str] = Counter()
    refused: list[str] = []
    for document in documents:
        try:
            counts[learned.apply(document, organization_id).value] += 1
        except Exception:
            logger.exception("What the file service learned of document %s was not written", document.id)
            counts[NOT_WRITTEN] += 1
            refused.append(document.id)
    return dict(counts), refused


def add_documents_learned_routes(router: APIRouter) -> None:
    @router.post(LEARNED_PATH, tags=["documents"])
    async def documents_learned(
        request: Request, body: Any = Body(...), x_organization_id: str | None = Header(default=None)
    ) -> dict[str, Any]:
        _require_internal_token(request, FILES_CALLBACK_TOKENS)
        told = body.get("documents") if isinstance(body, dict) else None
        if not isinstance(told, list):
            raise HTTPException(status_code=422, detail="The body is not a Changed push of the file service")
        documents, unreadable = readable(told)
        counts, refused = await asyncio.to_thread(apply_changes, documents, x_organization_id)
        refused = [*unreadable, *refused]
        return {**counts, REFUSED: refused} if refused else counts
