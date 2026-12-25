import asyncio
import logging
from collections.abc import Callable
from functools import partial
from typing import Any
from uuid import UUID

from fastapi import APIRouter
from fastapi import Depends
from fastapi import HTTPException
from fastapi import Request
from fastapi import Response

from agent.knowledge import get_available_documents_async
from agent.knowledge.base import BaseIngestor
from agent.knowledge.schema import AvailableDocument
from agent.knowledge.schema import FileInfo

from .collection_routes import _require_ingestor
from .collection_routes import require_collection
from .document_edits import update_document_display_title_by_id_route
from .document_edits import update_document_display_title_route
from .document_revisions import put_revision_route

logger = logging.getLogger(__name__)

READING_UNAVAILABLE_HEADER = "X-Reading-Unavailable"


def _merge_summaries(files: list[FileInfo], summaries: list[AvailableDocument]) -> list[FileInfo]:
    if not summaries:
        return files
    doc_by_name = {doc.file_name: doc for doc in summaries}
    summary_of = _summary_index(summaries)
    for file in files:
        doc = summary_of(file)
        if doc is None:
            continue
        if file.summary is None and doc.summary:
            file.summary = doc.summary
        if not file.tags and doc.tags:
            file.tags = doc.tags
        if file.folder_path is None and doc.folder_path:
            file.folder_path = doc.folder_path
        if not file.topics and doc.topics:
            file.topics = doc.topics
        if file.capture is None and doc.capture:
            file.capture = doc.capture
        if file.revision_facts is None and doc.revision_facts:
            file.revision_facts = doc.revision_facts
        if file.dossier is None and doc.dossier:
            file.dossier = doc.dossier
        if file.doc_references is None and doc.doc_references:
            file.doc_references = doc.doc_references
        if file.coverage is None and doc.coverage:
            file.coverage = doc.coverage
        if file.superseded_by is None and doc.superseded_by:
            file.superseded_by = doc.superseded_by
        if file.superseded_by_id is None and doc.superseded_by_id:
            file.superseded_by_id = doc.superseded_by_id
        if not file.supersedes and doc.supersedes:
            file.supersedes = doc.supersedes
        if file.change_summary is None and doc.change_summary:
            file.change_summary = doc.change_summary
            file.change_basis = doc.change_basis
        if file.revision_suggestion is None:
            file.revision_suggestion = _open_suggestion(doc, doc_by_name)
    return files


def _summary_index(summaries: list[AvailableDocument]) -> Callable[[FileInfo], AvailableDocument | None]:
    by_id = {doc.document_id: doc for doc in summaries if doc.document_id}
    by_name: dict[str, list[AvailableDocument]] = {}
    for doc in summaries:
        by_name.setdefault(doc.file_name, []).append(doc)

    def summary_of(file: FileInfo) -> AvailableDocument | None:
        if file.document_id and file.document_id in by_id:
            return by_id[file.document_id]
        named = by_name.get(file.file_name, [])
        unkeyed = [doc for doc in named if not doc.document_id]
        candidates = unkeyed if file.document_id else unkeyed or named
        return candidates[0] if len(candidates) == 1 else None

    return summary_of


def _attach_derived_suggestions(files: list[FileInfo], summaries: list[AvailableDocument]) -> None:
    from knowledge_layer.revision_suggestions import derive_successors
    from knowledge_layer.revision_suggestions import row_key
    from knowledge_layer.revision_suggestions import stored_successors
    from knowledge_layer.revision_suggestions import suggestions_of

    read = derive_successors(summaries)
    derived = suggestions_of(read)
    newer = {row_key(found.older): found.as_newer() for found in [*read, *stored_successors(summaries, read)]}
    for file in files:
        suggestion = derived.get(file.document_id or "") or derived.get(file.file_name)
        stored = file.revision_suggestion
        if suggestion is not None and (stored is None or stored["of"] != suggestion["of"]):
            file.revision_suggestion = suggestion
        file.newer_suggestion = newer.get(file.document_id or "") or newer.get(file.file_name)


def _open_suggestion(doc: AvailableDocument, known: dict[str, AvailableDocument]) -> dict[str, Any] | None:
    from knowledge_layer.revision_suggestions import dated_series

    suggestion = doc.revision_suggestion
    if not suggestion or suggestion.get("dismissed"):
        return None
    older = known.get(suggestion["of"])
    if older is None or older.superseded_by or suggestion["of"] in (doc.supersedes or []) or dated_series(doc, older):
        return None
    return {key: suggestion[key] for key in ("of", "confidence", "reason", "basis")}


async def list_documents(
    collection_name: str,
    response: Response,
    ingestor: BaseIngestor = Depends(_require_ingestor),
) -> list[FileInfo]:
    await require_collection(ingestor, collection_name)

    try:
        files = await asyncio.to_thread(ingestor.list_files, collection_name)
    except Exception as e:
        logger.error(f"Failed to list documents: {e}")
        raise HTTPException(status_code=500, detail=str(e))

    try:
        summaries = await get_available_documents_async(collection_name)
        await asyncio.to_thread(_merge_summaries, files, summaries)
    except Exception as e:
        logger.warning(f"Failed to merge summaries for {collection_name}: {e}")
        response.headers[READING_UNAVAILABLE_HEADER] = "1"
        return files

    try:
        await asyncio.to_thread(_attach_derived_suggestions, files, summaries)
    except Exception as e:
        logger.warning("Failed to derive revision suggestions for %s: %s", collection_name, e)
    return files


async def _visual_details(collection_name: str, http_request: Request, read: Callable[[], list[dict]]) -> dict:
    from .internal_auth import read_as_internal_office

    try:
        return {"details": await read_as_internal_office(http_request, read)}
    except Exception as e:
        logger.warning("Failed to fetch visual details for a document in %s: %s", collection_name, e)
        return {"details": []}


async def get_document_visual_details_route(
    collection_name: str,
    file_name: str,
    http_request: Request,
    ingestor: BaseIngestor = Depends(_require_ingestor),
) -> dict:
    read = partial(ingestor.get_document_visual_details, collection_name, file_name)
    return await _visual_details(collection_name, http_request, read)


async def get_document_visual_details_by_id_route(
    collection_name: str,
    document_id: UUID,
    http_request: Request,
    ingestor: BaseIngestor = Depends(_require_ingestor),
) -> dict:
    read = partial(ingestor.get_document_visual_details, collection_name, "", document_id=str(document_id))
    return await _visual_details(collection_name, http_request, read)


def _add_document_by_id_routes(router: APIRouter) -> None:
    by_id = "/v1/collections/{collection_name}/documents/by-id/{document_id}"
    router.get(
        f"{by_id}/visual-details",
        tags=["documents"],
        summary="Per-page VLM descriptions of one document's visual chunks, addressed by its id",
    )(get_document_visual_details_by_id_route)
    router.patch(
        f"{by_id}/display-title",
        tags=["documents"],
        summary="Rename one document (user-facing display title), addressed by its id",
    )(update_document_display_title_by_id_route)


def add_document_routes(router: APIRouter):
    router.get(
        "/v1/collections/{collection_name}/documents",
        response_model=list[FileInfo],
        tags=["documents"],
        summary="List documents in a collection",
    )(list_documents)
    _add_document_by_id_routes(router)
    router.get(
        "/v1/collections/{collection_name}/documents/{file_name}/visual-details",
        tags=["documents"],
        summary="Per-page VLM descriptions of a document's visual chunks",
    )(get_document_visual_details_route)
    router.put(
        "/v1/collections/{collection_name}/revision",
        tags=["documents"],
        summary="Confirm or refuse that one file replaces another (a Fassung across different names)",
    )(put_revision_route)
    router.put("/v1/collections/{collection_name}/fassung", include_in_schema=False)(put_revision_route)
    router.patch(
        "/v1/collections/{collection_name}/documents/{file_name}/display-title",
        tags=["documents"],
        summary="Rename a document (user-facing display title)",
    )(update_document_display_title_route)
