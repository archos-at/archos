from __future__ import annotations

from typing import Any

from .document_groups import document_key


def passage_of(chunk: Any) -> tuple[Any, ...] | None:
    metadata = getattr(chunk, "metadata", None) or {}
    kind = getattr(chunk.content_type, "value", chunk.content_type)
    clause = metadata.get("clause_id")
    return (*document_key(chunk), str(clause)) if clause and kind in (None, "text") else None


def _int(value: Any) -> int:
    text = str(value if value is not None else "")
    return int(text) if text.isdigit() else 0


def _reading_key(chunk: Any) -> tuple[int, int, int]:
    metadata = getattr(chunk, "metadata", None) or {}
    page = chunk.page_number or 0
    return page, _int(metadata.get("page_end")) or page, _int(metadata.get("chunk_ordinal"))


def _clause_of(chunk: Any) -> tuple[Any, ...] | None:
    clause = (getattr(chunk, "metadata", None) or {}).get("clause_id")
    return (*document_key(chunk), str(clause)) if clause else None


def in_reading_order(chunks: list) -> list:
    pieces: dict[tuple[Any, ...], list] = {}
    tables: dict[tuple[Any, ...], list] = {}
    for chunk in chunks:
        if (key := passage_of(chunk)) is not None:
            pieces.setdefault(key, []).append(chunk)
        elif (key := _clause_of(chunk)) in pieces:
            tables.setdefault(key, []).append(chunk)
    following = {id(table) for group in tables.values() for table in group}
    shown, placed = [], set()
    for chunk in chunks:
        key = passage_of(chunk)
        if key is None and id(chunk) not in following:
            shown.append(chunk)
        elif key is not None and key not in placed:
            placed.add(key)
            shown.extend([*sorted(pieces[key], key=_reading_key), *tables.get(key, ())])
    return shown
