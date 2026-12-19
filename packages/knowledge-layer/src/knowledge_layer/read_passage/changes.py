from __future__ import annotations

import re
import unicodedata
from collections.abc import Sequence
from dataclasses import dataclass
from dataclasses import field
from typing import Any

from agent.common.change_marks import CHANGES_ONLY
from agent.common.change_marks import EARLIER_EDITION
from agent.common.change_marks import stored_against
from agent.common.change_marks import stored_marks
from agent.common.change_marks import unread_for_marks
from agent.common.quoted_lines import named

from .fetch import _fetch_all
from .models import PassageTarget
from .outline import _clause_of
from .outline import _whole_document_filters
from .ranges import _range_order
from .ranges import _without_overlap

_MAX_CHANGE_CHUNKS = 600

_GAP = "[…]"
_ITEM = re.compile(r"^(?:(?P<letter>[a-z]\))|(?P<dash>[-−–•]))\s")
_FIRST_ITEM = re.compile(r"^a\)\s")
_MAX_SENTENCE_LINES = 4
_HEADING = re.compile(r"^\d+(?:\.\d+)*\.?\s+\S")
_HEADING_WORDS = 8
_LEAD_REACH = 40
_RENUMBERED = "renumbered"
_PUNCTUATION = "punctuation"


@dataclass(frozen=True)
class Changed:
    chunks: list[Any]
    against: str | None
    unread: list[Any]
    failures: list[BaseException]
    slight: list[tuple[Any, str]] = field(default_factory=list)
    scope: list[Any] = field(default_factory=list)


async def changed(targets: list[PassageTarget], clause: str | None, query: str) -> Changed:
    fetched = await _fetch_all(targets, _whole_document_filters, query, _MAX_CHANGE_CHUNKS)
    scope = [chunk for chunk in fetched.chunks if _within(chunk, clause)]
    read = [chunk for chunk in scope if stored_marks(chunk.metadata) is not None]
    marked = [chunk for chunk in fetched.chunks if stored_marks(chunk.metadata) is not None]
    against = stored_against(marked[0].metadata) if marked else None
    ordered = _without_overlap(_range_order(read))
    slight = [(chunk, kind) for chunk in ordered if (kind := _slight(chunk))]
    lines = [only for chunk in ordered if not _slight(chunk) and (only := _marked_lines(chunk)) is not None]
    lines = _without_bare_headers(lines)
    unread = [chunk for chunk in scope if unread_for_marks(chunk)] if marked else []
    whole = _without_overlap(_range_order(scope))
    return Changed(chunks=lines, against=against, unread=unread, failures=fetched.failures, slight=slight, scope=whole)


def _without_bare_headers(chunks: Sequence[Any]) -> list[Any]:
    kept: list[Any] = []
    for chunk in chunks:
        lines = [line for line in (chunk.content or "").split("\n") if line.strip()]
        shown = [(other.content or "").split("\n") for other in kept if _clause_of(other) == _clause_of(chunk)]
        bare = len(lines) == 1 and lines[0].startswith("|") and any(lines[0] in other for other in shown)
        kept += [] if bare else [chunk]
    return kept


def _within(chunk: Any, clause: str | None) -> bool:
    if not clause:
        return True
    names = {_clause_of(chunk), *map(str, (chunk.metadata or {}).get("clause_ids") or [])}
    return any(name == clause or name.startswith(f"{clause}.") for name in names)


def _slight(chunk: Any) -> str | None:
    text = chunk.content or ""
    marks = [mark for mark in stored_marks(chunk.metadata) or () if text[mark.start : mark.end].strip()]
    own = str(_clause_of(chunk) or "").strip()
    kinds = {_slight_kind(text, mark, own) for mark in marks}
    if not kinds or None in kinds:
        return None
    return _RENUMBERED if _RENUMBERED in kinds else _PUNCTUATION


def _slight_kind(text: str, mark: Any, own: str) -> str | None:
    run = text[mark.start : mark.end].strip()
    if all(char.isspace() or unicodedata.category(char).startswith("P") for char in run):
        return _PUNCTUATION
    return (
        _RENUMBERED
        if own and run.rstrip(".") == own and _heading_at(text, own) == _line_start(text, mark.start)
        else None
    )


def _line_start(text: str, at: int) -> int:
    start = text.rfind("\n", 0, at) + 1
    return start if not text[start:at].strip() else -1


def _heading_at(text: str, own: str) -> int:
    found = re.search(rf"^[ \t]*{re.escape(own)}\.?(?:\s|$)", text, re.MULTILINE)
    return found.start() if found else -2


def _line_spans(text: str) -> list[tuple[int, int]]:
    spans, at = [], 0
    for line in text.split("\n"):
        spans.append((at, at + len(line)))
        at += len(line) + 1
    return spans


def _marked_lines(chunk: Any) -> Any | None:
    text = chunk.content or ""
    marks = [mark for mark in stored_marks(chunk.metadata) or () if text[mark.start : mark.end].strip()]
    spans = _line_spans(text)
    lines = [text[start:end].strip() for start, end in spans]
    touched = {at for at, span in enumerate(spans) if any(_meets(mark, span) for mark in marks)}
    if not touched:
        return None
    first = touched | {line for at in touched for line in _sentence(lines, at)}
    with_leads = first | {lead for at in first for lead in _leads(lines, at)}
    whole = {line for at in with_leads for line in _sentence(lines, at)}
    kept = [(at, spans[at]) for at in sorted(with_leads | whole)]
    content, moved, last = "", [], None
    for at, (start, end) in kept:
        gap = "" if last is None else ("\n" if at == last + 1 else f"\n{_GAP}\n")
        content += gap
        shift = len(content) - start
        moved += [_moved(mark, start, end, shift) for mark in marks if _meets(mark, (start, end))]
        content += text[start:end]
        last = at
    metadata = {**chunk.metadata, "change_marks": moved, CHANGES_ONLY: True}
    return chunk.model_copy(update={"content": content, "metadata": metadata})


def _sentence(lines: Sequence[str], at: int) -> list[int]:
    if lines[at].startswith("|"):
        return []
    found, before, after = [], at, at
    while before > 0 and len(found) < _MAX_SENTENCE_LINES and _runs_on(lines[before - 1], lines[before]):
        before -= 1
        found.append(before)
    while after + 1 < len(lines) and len(found) < 2 * _MAX_SENTENCE_LINES and _runs_on(lines[after], lines[after + 1]):
        after += 1
        found.append(after)
    return found


def _runs_on(line: str, below: str) -> bool:
    ended = line.endswith((".", ";", ":", "!", "?")) or _is_heading(line, below)
    return bool(line and below) and not ended and not below.startswith("|") and not _ITEM.match(below)


def _is_heading(line: str, below: str) -> bool:
    numbered = _HEADING.match(line) is not None and len(line.split()) <= _HEADING_WORDS
    return numbered and below[:1].isupper()


def _leads(lines: Sequence[str], at: int) -> list[int]:
    item = _ITEM.match(lines[at])
    if item is None:
        return []
    found: list[int] = []
    wanted_letter = item["dash"] is not None
    for above in range(at - 1, max(at - _LEAD_REACH, -1), -1):
        line = lines[above]
        if not line or line.startswith("|"):
            break
        opened = _ITEM.match(line)
        if wanted_letter and opened is not None and opened["letter"]:
            found.append(above)
            wanted_letter = False
        elif opened is None and (line.endswith(":") or _FIRST_ITEM.match(lines[above + 1])):
            return [*found, above]
    return found


def _meets(mark: Any, span: tuple[int, int]) -> bool:
    return mark.start < span[1] and mark.end > span[0]


def _moved(mark: Any, start: int, end: int, shift: int) -> dict[str, Any]:
    return {"start": max(mark.start, start) + shift, "end": min(mark.end, end) + shift, "kind": mark.kind}


def slight_line(slight: Sequence[tuple[Any, str]]) -> str:
    if not slight:
        return ""
    listed = ", ".join(f"{_clause_of(chunk) or '-'} p.{chunk.page_number} ({kind})" for chunk, kind in slight)
    return f"Changed in number or punctuation only, not quoted: {listed}."


def unmarked_message(document: str, clause: str | None, against: str | None) -> str:
    if against is None:
        return (
            f"{named(document)} carries no change marks: only a change list whose PDF states which colour marks "
            "a change in content and which an editorial one has them, and one read before marks were kept has "
            "them once it is read again."
        )
    where = f"Punkt {clause} of {named(document)}" if clause else named(document)
    return f"No change is marked in {where} against {against or EARLIER_EDITION}."


def changes_trailer(unread: Sequence[Any]) -> str:
    if not unread:
        return ""
    pages = sorted({chunk.page_number for chunk in unread if chunk.page_number})
    listed = ", ".join(f"p.{page}" for page in pages)
    return (
        f"Not read for marks: {len(unread)} passage(s) ({listed}); their colours could not be read, as on a page "
        "read from its picture, so compare them with the edition before."
    )
