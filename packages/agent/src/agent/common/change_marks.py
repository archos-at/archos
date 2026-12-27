from __future__ import annotations

import re
from collections.abc import Iterable
from collections.abc import Mapping
from dataclasses import dataclass
from typing import Any

CONTENT = "content"
EDITORIAL = "editorial"
_BRACKETS = {CONTENT: ("[+", "+]"), EDITORIAL: ("[~", "~]")}
MARKERS_RE = re.compile(r"\[[+~]|[+~]\]")
EARLIER_EDITION = "the edition before"
CHANGES_ONLY = "changes_only"
PICTURED = frozenset({"drawing", "image", "chart"})
UNREAD_NOTE = (
    "(not read for marks: the colours of this passage could not be read, as on a page read from its picture; "
    "compare it with the edition before)"
)
MARKS_MEANING = (
    "[+…+] in content, [~…~] editorial; text outside the marks is not marked, which does not prove it unchanged, "
    "and text deleted since does not show"
)


@dataclass(frozen=True)
class ChangeMark:
    start: int
    end: int
    kind: str


def unread_for_marks(chunk: Any) -> bool:
    pictured = str(getattr(chunk, "content_type", "") or "") in PICTURED
    return stored_marks(getattr(chunk, "metadata", None)) is None and not pictured


def stored_marks(metadata: Mapping[str, Any] | None) -> tuple[ChangeMark, ...] | None:
    raw = (metadata or {}).get("change_marks")
    if not isinstance(raw, list):
        return None
    return tuple(mark for item in raw if (mark := _mark(item)) is not None)


def _mark(item: Any) -> ChangeMark | None:
    if not isinstance(item, Mapping) or item.get("kind") not in _BRACKETS:
        return None
    start, end = item.get("start"), item.get("end")
    if not isinstance(start, int) or not isinstance(end, int) or not 0 <= start < end:
        return None
    return ChangeMark(start, end, str(item["kind"]))


def stored_against(metadata: Mapping[str, Any] | None) -> str:
    against = (metadata or {}).get("changes_against")
    return str(against).strip() if against else EARLIER_EDITION


def marked_text(text: str, marks: Iterable[ChangeMark]) -> str:
    pieces: list[str] = []
    at = 0
    for mark in sorted(marks, key=lambda mark: mark.start):
        start, end = max(mark.start, at), min(mark.end, len(text))
        if not text[start:end].strip():
            continue
        opening, closing = _BRACKETS[mark.kind]
        pieces.extend((text[at:start], opening, text[start:end], closing))
        at = end
    pieces.append(text[at:])
    return "".join(pieces)


def without_markers(text: str) -> str:
    return MARKERS_RE.sub("", text)


def trimmed(marks: Iterable[ChangeMark], start: int, removed: int) -> list[dict[str, Any]]:
    sides = ((low, high, mark.kind) for mark in marks for low, high in _sides(mark, start, removed))
    return [{"start": low, "end": high, "kind": kind} for low, high, kind in sides if low < high]


def _sides(mark: ChangeMark, start: int, removed: int) -> tuple[tuple[int, int], tuple[int, int]]:
    before = (mark.start, min(mark.end, start))
    after = (max(mark.start, start + removed) - removed, mark.end - removed)
    return before, after


def marks_note(against: str) -> str:
    return f"Changes against {against} are marked: {MARKS_MEANING}."
