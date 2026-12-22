import asyncio
from dataclasses import dataclass
from functools import partial
from typing import Any
from uuid import UUID

from fastapi import Depends
from fastapi import HTTPException
from pydantic import BaseModel
from pydantic import Field

from agent.knowledge import set_document_display_title
from agent.knowledge.base import BaseIngestor

from .collection_routes import _require_ingestor
from .document_ids import stored_file_name


def _no_summary_404(collection_name: str, file_name: str) -> HTTPException:
    return HTTPException(
        status_code=404,
        detail=f"No summary found for '{file_name}' in collection '{collection_name}'",
    )


@dataclass(frozen=True)
class DocumentRef:
    file_name: str
    document_id: str | None = None

    def addressed(self, collection_name: str) -> dict[str, Any]:
        return {
            "collection_name": collection_name,
            "file_name": self.file_name or None,
            **({"document_id": self.document_id} if self.document_id else {}),
        }

    def not_found(self, collection_name: str) -> HTTPException:
        named = f"document {self.document_id}" if self.document_id else f"'{self.file_name}'"
        return HTTPException(status_code=404, detail=f"No summary found for {named} in collection '{collection_name}'")


async def document_by_id(collection_name: str, document_id: UUID) -> DocumentRef:
    identity = str(document_id)
    return DocumentRef(await asyncio.to_thread(stored_file_name, collection_name, identity), identity)


class UpdateDisplayTitleRequest(BaseModel):
    display_title: str | None = Field(
        default=None,
        description="User-facing document name. Null or blank clears it, restoring the derived default.",
    )


async def _update_display_title(
    collection_name: str, document: DocumentRef, request: UpdateDisplayTitleRequest
) -> dict[str, Any]:
    new_title = (request.display_title or "").strip() or None
    written = partial(set_document_display_title, document_id=document.document_id)
    if not await asyncio.to_thread(written, collection_name, document.file_name, new_title):
        raise document.not_found(collection_name)
    return {**document.addressed(collection_name), "display_title": new_title}


async def update_document_display_title_route(
    collection_name: str,
    file_name: str,
    request: UpdateDisplayTitleRequest,
    ingestor: BaseIngestor = Depends(_require_ingestor),
) -> dict[str, Any]:
    return await _update_display_title(collection_name, DocumentRef(file_name), request)


async def update_document_display_title_by_id_route(
    collection_name: str,
    document_id: UUID,
    request: UpdateDisplayTitleRequest,
    ingestor: BaseIngestor = Depends(_require_ingestor),
) -> dict[str, Any]:
    return await _update_display_title(collection_name, await document_by_id(collection_name, document_id), request)
