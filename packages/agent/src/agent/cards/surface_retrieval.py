from __future__ import annotations

import asyncio
import logging

from agent.cards.surface_briefing import _clip
from agent.cards.surface_ranking import SurfaceMode
from agent.cards.surface_ranking import _aggregate_surfaced
from agent.cards.surface_targets import _shelf_sources
from agent.cards.surface_targets import _source_for_target

logger = logging.getLogger(__name__)

_SNIPPET_MAX = 300


class SearchUnavailable(Exception):
    pass


async def _surface_named(
    file_name: str,
    targets: list[str],
    meta: dict[str, dict],
    retrieve_query: str,
    chunk_top_k: int,
) -> list[dict]:
    info = meta.get(file_name) or {}
    hits, _ = await _retrieve_all(targets, retrieve_query, chunk_top_k)
    chunk, source = next(
        (hit for hit in hits if getattr(hit[0], "file_name", None) == file_name),
        (None, info.get("source") or "project"),
    )
    score = round(float(getattr(chunk, "score", 0.0) or 0.0), 4)
    return [
        {
            "file_name": file_name,
            "snippet": _clip(getattr(chunk, "content", None), _SNIPPET_MAX),
            "page": getattr(chunk, "page_number", None),
            "score": score or 1.0,
            "source": source,
            "summary": info.get("summary"),
            "_folder_path": info.get("folder_path") or None,
        }
    ]


async def _surface_search(
    query: str,
    targets: list[str],
    mode: SurfaceMode,
    chunk_top_k: int,
    max_files: int,
) -> list[dict]:
    hits, failed = await _retrieve_all(targets, query, chunk_top_k)
    documents = _aggregate_surfaced(hits, max_files, mode, query)
    if failed and not documents:
        raise SearchUnavailable
    return documents


async def _retrieve_all(
    targets: list[str],
    query: str,
    chunk_top_k: int,
) -> tuple[list[tuple[object, str]], bool]:
    from agent.knowledge.factory import get_active_retriever

    retriever = get_active_retriever()

    source_by_collection: dict[str, str] = {}
    try:
        from agent.knowledge.scoping import get_scoped_collections_from_context

        source_by_collection = _shelf_sources(get_scoped_collections_from_context())
    except Exception:
        logger.debug("surface_documents: no scoped shelves for retrieve", exc_info=True)

    failed: list[str] = []

    async def _retrieve(collection: str) -> list[tuple[object, str]]:
        source = _source_for_target(collection, source_by_collection)
        if source is None:
            return []
        try:
            result = await retriever.retrieve(query=query, collection_name=collection, top_k=chunk_top_k, filters=None)
        except Exception:
            logger.warning("surface_documents: retrieval failed for %s", collection, exc_info=True)
            failed.append(collection)
            return []
        if not getattr(result, "success", True):
            logger.warning("surface_documents: retrieval failed for %s: %s", collection, result.error_message)
            failed.append(collection)
        chunks = getattr(result, "chunks", None) or []
        return [(chunk, source) for chunk in chunks]

    gathered = await asyncio.gather(*(_retrieve(collection) for collection in targets))
    return [hit for group in gathered for hit in group], bool(failed)
