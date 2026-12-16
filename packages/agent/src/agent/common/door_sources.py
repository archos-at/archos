from __future__ import annotations

import logging
from collections.abc import Iterable
from typing import Any

from agent.common.grounding_block import GroundingHit
from agent.common.licensed_text import quotable
from agent.common.source_kinds import Shelf
from agent.common.source_records import SourceRevision
from agent.common.source_records import SourceVersion

logger = logging.getLogger(__name__)

SOURCES_KEY = "sources"


def door_source(hit: GroundingHit) -> dict[str, Any]:
    text = quotable(hit.body, hit.licence)
    source: dict[str, Any] = {
        "citation": hit.citation_key,
        "title": hit.display_title,
        "locus": hit.clause,
        "versionDate": hit.revision.date if hit.revision else None,
        "url": hit.public_url,
        "documentId": hit.document_id,
        "workId": hit.work_id,
        "editionId": hit.edition_id,
        "versionId": hit.version.id if hit.version else None,
        "versionNumber": hit.version.number if hit.version else None,
        "contentHash": hit.version.content_hash if hit.version else None,
        "fileName": hit.file_name,
        "page": hit.page,
        "pageEnd": hit.page_end,
        "collection": hit.collection,
        "shelf": str(hit.shelf) if hit.shelf is not None else None,
        "docClass": hit.doc_class,
        "statusNote": hit.status_note,
        "score": hit.score,
        "text": text,
        "truncated": hit.body_truncated if text == hit.body else True,
    }
    return {key: value for key, value in source.items() if value is not None}


def door_sources(hits: Iterable[GroundingHit]) -> list[dict[str, Any]]:
    return [door_source(hit) for hit in hits]


def _text(value: Any) -> str | None:
    return value.strip() or None if isinstance(value, str) else None


def _version(source: dict[str, Any]) -> SourceVersion | None:
    version_id, number = _text(source.get("versionId")), source.get("versionNumber")
    content_hash = _text(source.get("contentHash"))
    named = version_id is not None and isinstance(number, int)
    if not named and content_hash is None:
        return None
    return SourceVersion(id=version_id if named else None, number=number if named else None, content_hash=content_hash)


def _hit(source: dict[str, Any]) -> GroundingHit:
    citation = _text(source.get("citation"))
    if citation is None:
        raise ValueError("a source without its citation")
    shelf = _text(source.get("shelf"))
    version_date = _text(source.get("versionDate"))
    page, page_end, body = source.get("page"), source.get("pageEnd"), source.get("text")
    return GroundingHit(
        citation_key=citation,
        file_name=_text(source.get("fileName")) or citation,
        page=page if isinstance(page, int) else None,
        page_end=page_end if isinstance(page_end, int) else None,
        shelf=Shelf(shelf) if shelf else None,
        collection=_text(source.get("collection")),
        doc_class=_text(source.get("docClass")),
        display_title=_text(source.get("title")) or citation,
        folder_path=None,
        clause=_text(source.get("locus")),
        score=float(source.get("score") or 0.0),
        content_type="text",
        provenance=None,
        stored_image_index=None,
        status_note=_text(source.get("statusNote")),
        body=body if isinstance(body, str) else "",
        body_truncated=bool(source.get("truncated")),
        public_url=_text(source.get("url")),
        revision=SourceRevision(date=version_date) if version_date else None,
        document_id=_text(source.get("documentId")),
        work_id=_text(source.get("workId")),
        edition_id=_text(source.get("editionId")),
        version=_version(source),
    )


def hits_from_door_sources(structured: dict[str, Any] | None) -> tuple[GroundingHit, ...]:
    sources = structured.get(SOURCES_KEY) if isinstance(structured, dict) else None
    hits: list[GroundingHit] = []
    for source in sources if isinstance(sources, list) else ():
        try:
            hits.append(_hit(source) if isinstance(source, dict) else _hit({}))
        except ValueError:
            logger.warning("A source on a door answer did not read as a passage", exc_info=True)
    return tuple(hits)
