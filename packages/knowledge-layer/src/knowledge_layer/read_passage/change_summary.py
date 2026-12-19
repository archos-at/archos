from __future__ import annotations

import re
from collections.abc import Iterator
from collections.abc import Sequence
from dataclasses import dataclass
from typing import Any

from agent.common.change_marks import CONTENT
from agent.common.change_marks import ChangeMark
from agent.common.change_marks import stored_marks
from knowledge_layer.chunk_positions import split_prefix

from .ranges import _range_order
from .ranges import _without_overlap
from .wording import quoted as _quoted

_NOTE_MARK = re.compile(r"\(\d+\)")
_FOOTNOTE = re.compile(r"\((\d+)\)\s")
_RULE = re.compile(r"[\s|:-]+")
MAX_QUOTED_RUNS = 3
MAX_PIECE_CHARS = 100
EDITORIAL_ONLY = "editorial changes only"
_CONTEXT_WORDS = 3
_NEW_SHARE = 0.95


@dataclass(frozen=True)
class _Span:
    start: int
    end: int
    text: str


@dataclass
class _Summary:
    pieces: dict[str, None]
    notes: dict[str, None]
    runs: dict[str, None]
    taken: list[_Span]
    editorial: bool = False

    def take(self, piece: str, *spans: _Span) -> None:
        self.pieces.setdefault(piece)
        self.taken.extend(spans)

    def holds(self, text: str, mark: ChangeMark) -> bool:
        lines = [line for line in _lines(text[mark.start : mark.end]) if line.text]
        return all(self._within(mark.start + line.start, mark.start + line.end) for line in lines)

    def _within(self, start: int, end: int) -> bool:
        return any(span.start <= start and end <= span.end for span in self.taken)


def is_new(chunks: Sequence[Any]) -> bool:
    body = covered = 0
    for chunk in _without_overlap(_range_order(chunks)):
        text = getattr(chunk, "content", None) or ""
        marks = stored_marks(getattr(chunk, "metadata", None))
        if marks is None:
            return False
        start = split_prefix(chunk)[0]
        content = [mark for mark in marks if mark.kind == CONTENT]
        shown = [at for at in range(start, len(text)) if not text[at].isspace()]
        body += len(shown)
        covered += sum(any(mark.start <= at < mark.end for mark in content) for at in shown)
    return body > 0 and covered >= _NEW_SHARE * body


def what_changed(chunks: Sequence[Any], quoted: int = MAX_QUOTED_RUNS) -> str | None:
    summary = _Summary({}, {}, {}, [])
    read = False
    for chunk in chunks:
        marks = stored_marks(getattr(chunk, "metadata", None))
        read = read or marks is not None
        _read_chunk(summary, getattr(chunk, "content", None) or "", marks or ())
    if not read:
        return None
    return _worded(summary, quoted)


def _worded(summary: _Summary, quoted: int) -> str:
    runs = list(summary.runs)
    more = len(runs) - quoted
    notes = list(summary.notes)
    footnotes = [f"new footnote{'s' if len(notes) > 1 else ''} {_listed(notes)}"] if notes else []
    shown = [*summary.pieces, *footnotes, *runs[:quoted], *([f"{more} more"] if more > 0 else [])]
    if not shown:
        return EDITORIAL_ONLY if summary.editorial else ""
    return ", ".join(shown) + ("; editorial changes besides" if summary.editorial else "")


def _read_chunk(summary: _Summary, text: str, marks: Sequence[ChangeMark]) -> None:
    visible = [_trimmed(text, mark) for mark in marks if text[mark.start : mark.end].strip()]
    content = [mark for mark in visible if mark.kind == CONTENT]
    summary.editorial = summary.editorial or len(content) < len(visible)
    if not content:
        return
    _read_lines(summary, text, content)
    for mark in content:
        if not summary.holds(text, mark) and not _NOTE_MARK.fullmatch(text[mark.start : mark.end].strip()):
            summary.runs.setdefault(f"added {_in_context(text, mark)}")


def _read_lines(summary: _Summary, text: str, content: Sequence[ChangeMark]) -> None:
    header: list[_Span] | None = None
    for line in _lines(text):
        cells = _cells(line)
        if not cells:
            _read_note(summary, [line], content)
        elif header is None:
            header = cells
            _read_header(summary, text, cells, content)
        elif not _RULE.fullmatch(line.text):
            _read_row(summary, cells, content)


def _read_header(summary: _Summary, text: str, cells: list[_Span], content: Sequence[ChangeMark]) -> None:
    for at, cell in enumerate(cells):
        if cell.text and _covered(cell, content):
            column = [row[at] for row in (_cells(line) for line in _lines(text)) if len(row) > at]
            summary.take(f"new column {_quoted(cell.text, MAX_PIECE_CHARS)}", *column)


def _read_row(summary: _Summary, cells: list[_Span], content: Sequence[ChangeMark]) -> None:
    filled = [cell for cell in cells if cell.text]
    if not filled or not _covered(filled[0], content):
        return
    if _read_note(summary, filled[:1], content):
        return
    if all(_covered(cell, content) for cell in filled):
        summary.take(f"new row {_quoted(filled[0].text, MAX_PIECE_CHARS)}", *filled)


def _read_note(summary: _Summary, spans: list[_Span], content: Sequence[ChangeMark]) -> bool:
    span = spans[0]
    note = _FOOTNOTE.match(span.text)
    if note is None or not _covered(span, content):
        return False
    summary.notes.setdefault(f"({note[1]})")
    summary.taken.append(span)
    return True


def _trimmed(text: str, mark: ChangeMark) -> ChangeMark:
    run = text[mark.start : mark.end]
    lead = len(run) - len(run.lstrip())
    return ChangeMark(mark.start + lead, mark.start + len(run.rstrip()), mark.kind)


def _covered(span: _Span, content: Sequence[ChangeMark]) -> bool:
    return any(mark.start <= span.start and span.end <= mark.end for mark in content)


def _lines(text: str) -> Iterator[_Span]:
    at = 0
    for line in text.split("\n"):
        yield _stripped(at, line)
        at += len(line) + 1


def _cells(line: _Span) -> list[_Span]:
    if not line.text.startswith("|"):
        return []
    bars = [at for at, char in enumerate(line.text) if char == "|"]
    return [_stripped(line.start + low + 1, line.text[low + 1 : high]) for low, high in zip(bars, bars[1:])]


def _stripped(start: int, text: str) -> _Span:
    lead = len(text) - len(text.lstrip())
    kept = text.strip()
    return _Span(start + lead, start + lead + len(kept), kept)


def _listed(items: Sequence[str]) -> str:
    return items[0] if len(items) == 1 else f"{', '.join(items[:-1])} and {items[-1]}"


def _in_context(text: str, mark: ChangeMark) -> str:
    run = " ".join(text[mark.start : mark.end].split())
    if len(run.split()) > _CONTEXT_WORDS:
        return _quoted(run, MAX_PIECE_CHARS)
    before = re.split(r"[\n|]", text[: mark.start])[-1].split()[-_CONTEXT_WORDS:]
    after = re.split(r"[\n|]", text[mark.end :])[0].split()[:_CONTEXT_WORDS]
    return f"{_quoted(run, MAX_PIECE_CHARS)} in {_quoted(' '.join([*before, run, *after]), MAX_PIECE_CHARS)}"
