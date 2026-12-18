from __future__ import annotations

import logging
from functools import lru_cache

from agent.common.page_text import running_furniture
from agent.common.page_text import without_furniture
from knowledge_layer.chunk_positions import title_chars
from knowledge_layer.vector_store import DOCUMENT_ID_FIELD

logger = logging.getLogger(__name__)

FURNITURE_SAMPLE_PAGES = 60
BASE_FURNITURE_DOCUMENTS = 512
_BASE_SHELF = "base"
_NONE: frozenset[str] = frozenset()

Furniture = dict[tuple[str, str], frozenset[str]]


def is_page_cut(chunk) -> bool:
    metadata = chunk.metadata or {}
    kind = getattr(chunk.content_type, "value", chunk.content_type)
    return (
        kind in (None, "text")
        and metadata.get("chunking") in (None, "page")
        and not metadata.get("clause_id")
        and not title_chars(chunk)
    )


def _document(chunk) -> tuple[str, str] | None:
    metadata = chunk.metadata or {}
    collection, document_id = metadata.get("collection"), metadata.get(DOCUMENT_ID_FIELD)
    return (str(collection), str(document_id)) if collection and document_id else None


def _lines(text: str) -> list[str]:
    return [line for line in text.splitlines() if line.strip()]


def _read(collection: str, document_id: str) -> frozenset[str]:
    from knowledge_layer import vector_store

    texts = vector_store.document_page_texts(collection, document_id, FURNITURE_SAMPLE_PAGES)
    return frozenset(running_furniture([_lines(text) for text in texts]))


@lru_cache(maxsize=BASE_FURNITURE_DOCUMENTS)
def _base_read(collection: str, document_id: str) -> frozenset[str]:
    return _read(collection, document_id)


def _furniture_of(collection: str, document_id: str, base: bool) -> frozenset[str]:
    try:
        return (_base_read if base else _read)(collection, document_id)
    except Exception:
        logger.warning("Page furniture of %s in %s unread; its quotes keep their edges", document_id, collection)
        return _NONE


def page_furniture(chunks, *, base_only: bool = False) -> Furniture:
    wanted: dict[tuple[str, str], bool] = {}
    for chunk in chunks:
        key = _document(chunk) if is_page_cut(chunk) else None
        base = (chunk.metadata or {}).get("shelf") == _BASE_SHELF
        if key and (base or not base_only):
            wanted.setdefault(key, base)
    return {key: _furniture_of(*key, base) for key, base in wanted.items()}


def furniture_for(chunk, furniture: Furniture) -> frozenset[str]:
    key = _document(chunk)
    return furniture.get(key, _NONE) if key else _NONE


def quoted_text(chunk, furniture: Furniture) -> str:
    content = chunk.content or ""
    if not is_page_cut(chunk):
        return content
    return "\n".join(without_furniture(content.split("\n"), furniture_for(chunk, furniture))) or content
