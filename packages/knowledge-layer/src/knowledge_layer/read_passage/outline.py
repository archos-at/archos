from __future__ import annotations

import re
from collections.abc import Sequence
from dataclasses import dataclass
from dataclasses import replace
from typing import Any

from agent.common.door_calls import PASSAGE_READ
from agent.common.door_calls import door_call
from agent.common.quoted_lines import one_line
from agent.common.quoted_lines import quote

from .fetch import _fetch_all
from .models import PassageTarget
from .ranges import _clause_spellings

_MAX_OUTLINE_CHUNKS = 160

_MAX_OUTLINE_LINES = 80

_OUTLINE_DEPTHS = (1, 2)

_OUTLINE_NOTE = "Contents are an index, not evidence: cite the passages above."

_NO_CLAUSES_LINE = (
    "This document has no numbered clauses, so no contents: above are its first passages. `page` opens a further page."
)

_EXCERPT_CHARS = 120

_MAX_FRAGMENT_CHARS = 100

_SENTENCE_TAILS = (",", ";", ":", ".", "-")

_NUMBERED_RE = re.compile(r"^\d+(?:\.\d+)*$")

_FINITE_VERB_RE = re.compile(r"\b(?:ist|sind|muss|müssen|gilt|gelten|kann|können|darf|dürfen|wird|werden|beträgt)\b")


def _outline_filters(target: PassageTarget) -> dict[str, Any]:
    return {
        "$and": [
            target.selector,
            {
                "$or": [
                    {"clause_id": {"$eq": "0"}},
                    {"clause_depth": {"$in": list(_OUTLINE_DEPTHS)}},
                    {"clause_depth": {"$in": [str(depth) for depth in _OUTLINE_DEPTHS]}},
                ]
            },
        ]
    }


def _whole_document_filters(target: PassageTarget) -> dict[str, Any]:
    return target.selector


def _covers_page(chunk: Any, page: int) -> bool:
    metadata = getattr(chunk, "metadata", None) or {}
    label = str(metadata.get("page_label") or getattr(chunk, "page_number", "") or "")
    if not label.isdigit():
        return False
    end = str(metadata.get("page_end") or "")
    last = int(end) if end.isdigit() else int(label)
    return int(label) <= page <= max(last, int(label))


def _addresses(chunk: Any, clause: str | None, page: int | None) -> bool:
    metadata = getattr(chunk, "metadata", None) or {}
    if clause:
        named = {str(metadata.get("clause_id") or ""), *map(str, metadata.get("clause_ids") or [])}
        if named.isdisjoint(_clause_spellings(clause)):
            return False
    return page is None or _covers_page(chunk, page)


def _clause_number(raw: str) -> tuple[int, ...]:
    try:
        return tuple(int(part) for part in raw.split(".")) if raw else ()
    except ValueError:
        return ()


def _clause_of(chunk: Any) -> str:
    return str((getattr(chunk, "metadata", None) or {}).get("clause_id") or "")


def _clause_sort_key(chunk: Any) -> tuple:
    raw = _clause_of(chunk)
    page = getattr(chunk, "page_number", None) or 0
    return (
        page,
        _clause_number(raw),
        _document_order(chunk),
        raw,
        *_order_on_the_page(chunk),
    )


def _document_order(chunk: Any) -> tuple[int, int]:
    from agent.knowledge.base import section_position

    return section_position(getattr(chunk, "metadata", None))[:2]


def _order_on_the_page(chunk: Any) -> tuple[int, int, int, str]:
    from agent.knowledge.base import document_position

    return document_position(getattr(chunk, "metadata", None), getattr(chunk, "chunk_id", ""))[3:]


def _clause_depth(chunk: Any) -> int | None:
    raw = (getattr(chunk, "metadata", None) or {}).get("clause_depth")
    if isinstance(raw, bool) or raw is None:
        return None
    try:
        return int(str(raw).strip())
    except ValueError:
        return None


def _is_outline_chunk(chunk: Any) -> bool:
    return _clause_of(chunk) == "0" or _clause_depth(chunk) in _OUTLINE_DEPTHS


@dataclass(frozen=True)
class OutlineEntry:
    clause_id: str
    title: str
    page: str
    depth: int
    excerpt: str = ""
    order: tuple[int, int] = (0, 0)
    headed: bool = True

    @property
    def shown(self) -> str:
        return self.title if self.headed else _fragment(self.title)

    @property
    def parent(self) -> str:
        return self.clause_id.rpartition(".")[0]


def _fragment(title: str) -> str:
    text = one_line(title)
    if text.endswith(".") and len(text) <= _MAX_FRAGMENT_CHARS:
        return text
    if text.endswith("-"):
        text = text.rpartition(" ")[0] or text.rstrip("-")
    text = text.rstrip(",;: ")
    if len(text) > _MAX_FRAGMENT_CHARS:
        text = text[:_MAX_FRAGMENT_CHARS].rpartition(" ")[0]
    return f"{text} …"


def _reads_on(clause_id: str, title: str, content: str) -> bool:
    title = one_line(title)
    if not title or not _NUMBERED_RE.match(clause_id):
        return False
    if title.endswith(_SENTENCE_TAILS) or _FINITE_VERB_RE.search(title):
        return True
    flat = " ".join(content.split())
    at = flat.find(title)
    return at >= 0 and flat[at + len(title) :].lstrip()[:1].islower()


def _with_sibling_headings(entries: list[OutlineEntry]) -> list[OutlineEntry]:
    siblings: dict[str, list[OutlineEntry]] = {}
    for entry in entries:
        if entry.depth == 2:
            siblings.setdefault(entry.parent, []).append(entry)
    unheaded = {
        parent for parent, group in siblings.items() if sum(not entry.headed for entry in group) * 2 > len(group)
    }
    return [
        replace(entry, headed=False) if entry.depth == 2 and entry.parent in unheaded else entry for entry in entries
    ]


def _excerpt_of(chunk: Any) -> str:
    text = str(getattr(chunk, "content", "") or "")
    body = text.split("\n\n", 1)[1] if "\n\n" in text else text
    body = " ".join(body.split())
    if not body:
        return ""
    sentence = re.split(r"(?<=[.!?])\s", body, maxsplit=1)[0]
    if len(sentence) > _EXCERPT_CHARS:
        return sentence[:_EXCERPT_CHARS].rstrip() + "…"
    return sentence


def _outline_entries(chunks: Sequence[Any]) -> list[OutlineEntry]:
    entries: dict[str, OutlineEntry] = {}
    for chunk in sorted(chunks, key=_clause_sort_key):
        metadata = getattr(chunk, "metadata", None) or {}
        clause_id = _clause_of(chunk)
        depth = _clause_depth(chunk)
        if depth not in _OUTLINE_DEPTHS or not clause_id or clause_id in entries:
            continue
        title = str(metadata.get("clause_title") or "").strip()
        entries[clause_id] = OutlineEntry(
            clause_id=clause_id,
            title=title,
            page=str(metadata.get("page_label") or getattr(chunk, "page_number", "") or ""),
            depth=depth,
            excerpt=_excerpt_of(chunk) if depth == 1 else "",
            order=_document_order(chunk),
            headed=not _reads_on(clause_id, title, str(getattr(chunk, "content", "") or "")),
        )
    ordered = sorted(
        entries.values(), key=lambda entry: (_clause_number(entry.clause_id), entry.order, entry.clause_id)
    )
    return _with_sibling_headings(ordered)


def _scope_chunks(chunks: Sequence[Any]) -> list[Any]:
    ordered = sorted(chunks, key=_clause_sort_key)
    zero = [chunk for chunk in ordered if _clause_of(chunk) == "0"]
    if zero:
        return zero
    top = [chunk for chunk in ordered if _clause_depth(chunk) == 1]
    if not top:
        return ordered[:1]
    first = min((_clause_number(_clause_of(chunk)), _document_order(chunk), _clause_of(chunk)) for chunk in top)[2]
    return [chunk for chunk in top if _clause_of(chunk) == first]


def _outline_lines(
    entries: Sequence[OutlineEntry], limit: int = _MAX_OUTLINE_LINES, *, excerpts: bool = True
) -> list[str]:
    shown = list(entries)[:limit]
    lines = []
    for entry in shown:
        indent = "  " if entry.depth == 2 else ""
        title = f" {entry.shown}" if entry.title and not entry.clause_id.endswith(entry.title) else ""
        page = f", p.{entry.page}" if entry.page else ""
        excerpt = f" — {entry.excerpt}" if excerpts and entry.excerpt else ""
        lines.append(quote(one_line(f"{entry.clause_id}{title}{page}{excerpt}")).replace("> ", f"> {indent}", 1))
    remaining = len(entries) - len(shown)
    if remaining > 0:
        lines.append(f"({remaining} more clauses not listed)")
    return lines


def _worth_reading(entries: Sequence[OutlineEntry]) -> str | None:
    parents = {entry.parent for entry in entries if entry.depth == 2}
    opened = [entry.clause_id for entry in entries if entry.clause_id != "0"]
    return next((clause for clause in opened if clause in parents), opened[0] if opened else None)


def contents_note(document: str, entries: Sequence[OutlineEntry]) -> list[str]:
    clause = _worth_reading(entries)
    if clause is None:
        return [_OUTLINE_NOTE]
    return [_OUTLINE_NOTE, f"One clause: {door_call(PASSAGE_READ, document=document, clause=clause)}"]


def _outline_block(document: str, entries: Sequence[OutlineEntry]) -> str:
    return "\n".join(["Contents:", *_outline_lines(entries), *contents_note(document, entries)])


@dataclass(frozen=True)
class Outline:
    chunks: list[Any]
    entries: list[OutlineEntry]
    failures: list[BaseException]
    structural: bool
    complete: bool = True


async def outline_for(targets: list[PassageTarget], query: str) -> Outline:
    fetched = await _fetch_all(targets, _outline_filters, query, _MAX_OUTLINE_CHUNKS)
    chunks = [chunk for chunk in fetched.chunks if _is_outline_chunk(chunk)]
    complete = len(fetched.chunks) < _MAX_OUTLINE_CHUNKS and not fetched.failures
    return Outline(chunks, _outline_entries(chunks), fetched.failures, fetched.structural, complete)
