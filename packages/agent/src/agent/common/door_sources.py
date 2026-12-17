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


_NESTED = ("provenance", "regions", "version", "project", "licence", "revision")

LICENSED_TEXT_KEY = "licensedText"


def _nested(hit: GroundingHit) -> dict[str, Any]:
    dumped = hit.model_dump(mode="json", include=set(_NESTED))
    return {key: value for key, value in dumped.items() if value not in (None, [], ())}


def _licensed_text(hit: GroundingHit, allowed: bool) -> str | None:
    terms = hit.licence
    if not allowed or terms is None or not terms.licensed or not terms.ai_processing:
        return None
    return hit.body or None


def door_source(hit: GroundingHit, *, licensed_text: bool = False) -> dict[str, Any]:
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
        "folderPath": hit.folder_path,
        "contentType": hit.content_type,
        "imageIndex": hit.stored_image_index,
        "sourceFormat": hit.source_format,
        "path": hit.path,
        LICENSED_TEXT_KEY: _licensed_text(hit, licensed_text),
        **_nested(hit),
    }
    return {key: value for key, value in source.items() if value is not None}


def door_sources(hits: Iterable[GroundingHit], *, licensed_text: bool = False) -> list[dict[str, Any]]:
    return [door_source(hit, licensed_text=licensed_text) for hit in hits]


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
    licensed = source.get(LICENSED_TEXT_KEY)
    page, page_end = source.get("page"), source.get("pageEnd")
    body = licensed if isinstance(licensed, str) and licensed else source.get("text")
    image_index = source.get("imageIndex")
    nested = {key: source[key] for key in _NESTED if source.get(key) is not None}
    if "revision" not in nested and version_date:
        nested["revision"] = SourceRevision(date=version_date)
    if "version" not in nested and (flat_version := _version(source)) is not None:
        nested["version"] = flat_version
    return GroundingHit.model_validate(
        {
            "citation_key": citation,
            "file_name": _text(source.get("fileName")) or citation,
            "page": page if isinstance(page, int) else None,
            "page_end": page_end if isinstance(page_end, int) else None,
            "shelf": Shelf(shelf) if shelf else None,
            "collection": _text(source.get("collection")),
            "doc_class": _text(source.get("docClass")),
            "display_title": _text(source.get("title")) or citation,
            "folder_path": _text(source.get("folderPath")),
            "clause": _text(source.get("locus")),
            "score": float(source.get("score") or 0.0),
            "content_type": _text(source.get("contentType")) or "text",
            "stored_image_index": image_index if isinstance(image_index, int) else None,
            "status_note": _text(source.get("statusNote")),
            "body": body if isinstance(body, str) else "",
            "body_truncated": bool(source.get("truncated")) and not (isinstance(licensed, str) and licensed),
            "public_url": _text(source.get("url")),
            "document_id": _text(source.get("documentId")),
            "work_id": _text(source.get("workId")),
            "edition_id": _text(source.get("editionId")),
            "source_format": _text(source.get("sourceFormat")),
            "path": _text(source.get("path")),
            "provenance": None,
            **nested,
        }
    )


def hits_from_door_sources(records: dict[str, Any]) -> tuple[GroundingHit, ...]:
    sources = records.get(SOURCES_KEY)
    if sources is None:
        logger.error("A door answer that cites carries no %s in its records", SOURCES_KEY)
    hits: list[GroundingHit] = []
    for source in sources if isinstance(sources, list) else ():
        try:
            hits.append(_hit(source) if isinstance(source, dict) else _hit({}))
        except ValueError, TypeError:
            logger.warning("A source on a door answer did not read as a passage", exc_info=True)
    return tuple(hits)
