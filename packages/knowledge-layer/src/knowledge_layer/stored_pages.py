from __future__ import annotations

import asyncio
import logging
from collections.abc import Awaitable
from collections.abc import Callable
from dataclasses import dataclass
from dataclasses import field
from typing import Any

from agent.common import file_service
from agent.common import files_contract
from agent.common.file_access import note_opened
from agent.common.file_access import note_unopened
from agent.common.pinned_versions import pinned_version
from agent.common.source_kinds import BASE_CORPUS_COLLECTION
from agent.common.source_kinds import current_collection
from agent.common.stored_file import INDEX_FALLBACK_REASONS
from agent.common.stored_file import TOLD_REFUSALS
from agent.common.stored_file import StoredFile
from agent.common.stored_file import StoredFileUnavailable
from agent.common.stored_file import told_refusal_message
from agent.common.version_ref import ServedVersion
from agent.common.version_ref import VersionSelector

logger = logging.getLogger(__name__)

FETCH_TIMEOUT_SECONDS = 6.0
OPENING_PAGES = 20

SOURCE_TEXT_LAYER = "text_layer"
SOURCE_OCR = "ocr"
SOURCE_VLM_READING = "vlm_reading"

CONTENT_TYPES: dict[str, str] = {"drawing": "drawing", "table": "table", "photo": "image"}


@dataclass(frozen=True)
class Page:
    number: int
    text: str
    source: str = SOURCE_TEXT_LAYER
    content_types: tuple[str, ...] = ()

    @property
    def is_drawing(self) -> bool:
        return self.source == SOURCE_VLM_READING or "drawing" in self.content_types


@dataclass
class PageText:
    pages: list[Page]
    origin: str
    page_count: int
    by_number: dict[int, Page] = field(default_factory=dict, repr=False)
    served: ServedVersion | None = None

    def __post_init__(self) -> None:
        self.by_number = {page.number: page for page in self.pages}

    @property
    def rebuilt(self) -> bool:
        return self.origin == "chunks"


Locator = Callable[..., Awaitable[StoredFile | None]]


BASE_CORPUS_EDITIONS = (
    "'{name}' is a base-corpus file: each edition is its own file and has no versions. Read it without @."
)


class StoredReadRefused(Exception):
    """The document service refused this read. Said to the model as it is, never answered from the index."""


def _refused(file_name: str, version: VersionSelector | None, reason: str) -> StoredReadRefused:
    if reason in TOLD_REFUSALS:
        return StoredReadRefused(told_refusal_message(file_name, version, reason))
    if reason == "ambiguous":
        from agent.common.stored_file import ambiguous_name_message

        return StoredReadRefused(ambiguous_name_message(file_name))
    asked = f"{file_name}@{version.shown()}" if version is not None else file_name
    return StoredReadRefused(f"'{asked}' may not be read in this conversation ({reason}).")


ChunkReader = Callable[[str, str, str | None], list[tuple[Any, str, dict[str, Any]]] | None]


async def _locate(
    collection: str, file_name: str, document_id: str | None = None, version: VersionSelector | None = None
) -> StoredFile | None:
    from .view_image import locate

    return await locate(collection, file_name, document_id=document_id, version=version, strict=True)


def _read_chunks(
    collection: str, file_name: str, document_id: str | None = None
) -> list[tuple[Any, str, dict[str, Any]]] | None:
    from agent.knowledge.collection_pages import _document_hits
    from agent.knowledge.collection_pages import own_page_texts

    hits = _document_hits(collection, file_name, document_id=document_id)
    rows = [
        (hit.payload.get("page_label"), text, dict(hit.payload or {}))
        for hit, text in zip(hits, own_page_texts(hits), strict=True)
        if text
    ]
    return rows or None


def page_of(served: files_contract.PageText) -> Page:
    read = served.read
    transcript = (read.transcript or "").strip() if read else ""
    depicted = read.depiction.words.strip() if read and read.depiction else ""
    printed = transcript or served.text.strip()
    kind = read.look.kind if read and read.look else None
    if transcript:
        source = SOURCE_OCR
    elif depicted and not printed:
        source = SOURCE_VLM_READING
    else:
        source = SOURCE_TEXT_LAYER
    return Page(
        number=served.number,
        text="\n\n".join(part for part in (printed, depicted) if part),
        source=source,
        content_types=(CONTENT_TYPES[kind],) if kind in CONTENT_TYPES else (),
    )


def _served(stored: StoredFile, wanted: set[int] | None, opening: bool) -> PageText:
    organization, file_id = stored.organization_id, stored.file_id
    if opening and wanted is None:
        served = file_service.first_pages(organization, file_id, limit=OPENING_PAGES, timeout=FETCH_TIMEOUT_SECONDS)
    else:
        served = file_service.page_texts(organization, file_id, timeout=FETCH_TIMEOUT_SECONDS, wanted=wanted)
    if not served.count:
        return PageText(pages=[], origin="stored", page_count=0, served=stored.served)
    return PageText(
        pages=[page_of(page) for page in served.pages],
        origin="stored",
        page_count=served.count,
        served=stored.served,
    )


def _pages_of(label: Any, metadata: dict[str, Any]) -> range:
    try:
        first = max(1, int(str(label).strip()))
    except TypeError, ValueError:
        first = 1
    end = str((metadata or {}).get("page_end") or "").strip()
    return range(first, max(first, int(end) if end.isdigit() else first) + 1)


def pages_from_chunks(rows: list[tuple[Any, str, dict[str, Any]]]) -> list[Page]:
    texts: dict[int, list[str]] = {}
    types: dict[int, set[str]] = {}
    for label, text, metadata in rows:
        content_type = str((metadata or {}).get("content_type") or "").strip()
        for number in _pages_of(label, metadata):
            texts.setdefault(number, []).append(text.strip())
            types.setdefault(number, set()).update([content_type] if content_type else [])
    return [
        Page(
            number=number,
            text="\n\n".join(part for part in texts[number] if part),
            source="chunks",
            content_types=tuple(sorted(types.get(number, ()))),
        )
        for number in sorted(texts)
    ]


async def read_stored(
    collection: str,
    file_name: str,
    *,
    wanted: set[int] | None = None,
    locate: Locator | None = None,
    document_id: str | None = None,
    opening: bool = False,
    version: VersionSelector | None = None,
) -> PageText | None:
    """None means "not stored yet, the store is down, or the base corpus": then the index serves the current version."""
    if current_collection(collection) == BASE_CORPUS_COLLECTION:
        if version is not None:
            raise StoredReadRefused(BASE_CORPUS_EDITIONS.format(name=file_name))
        return None
    finder = locate or _locate
    lookup = (
        finder(collection, file_name, document_id)
        if version is None
        else finder(collection, file_name, document_id, version=version)
    )
    try:
        stored = await asyncio.wait_for(lookup, FETCH_TIMEOUT_SECONDS)
    except TimeoutError:
        logger.info("stored_pages: the lookup of a document did not finish")
        if version is not None:
            note_unopened(file_name, "read_failed")
            message = f"'{file_name}@{version.shown()}' could not be read right now; try again."
            raise StoredReadRefused(message) from None
        return None
    except StoredFileUnavailable as unavailable:
        if version is None and unavailable.reason in INDEX_FALLBACK_REASONS:
            return None
        note_unopened(file_name, unavailable.reason)
        raise _refused(file_name, version, unavailable.reason) from unavailable
    if stored is None:
        return None
    try:
        served = await asyncio.to_thread(_served, stored, wanted, opening)
    except Exception:
        note_unopened(file_name, "read_failed")
        raise
    note_opened(file_name)
    return served


async def rebuild(
    collection: str, file_name: str, *, read_chunks: ChunkReader | None = None, document_id: str | None = None
) -> PageText | None:
    rows = await asyncio.to_thread(read_chunks or _read_chunks, collection, file_name, document_id)
    if not rows:
        return None
    pages = pages_from_chunks(rows)
    return PageText(pages=pages, origin="chunks", page_count=max((page.number for page in pages), default=0))


async def read_pages(
    collection: str,
    file_name: str,
    *,
    wanted: set[int] | None = None,
    locate: Locator | None = None,
    read_chunks: ChunkReader | None = None,
    document_id: str | None = None,
    opening: bool = False,
    version: VersionSelector | None = None,
) -> PageText | None:
    version = version or pinned_version(document_id)
    found = await read_stored(
        collection, file_name, wanted=wanted, locate=locate, document_id=document_id, opening=opening, version=version
    )
    if found is not None or version is not None:
        return found
    return await rebuild(collection, file_name, read_chunks=read_chunks, document_id=document_id)
