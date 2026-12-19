from __future__ import annotations

import re
from collections.abc import Iterator
from collections.abc import Sequence

from agent.common.change_marks import without_markers

MAX_LABEL_CHARS = 75
MIN_STATEMENT_WORDS = 6
MAX_LABEL_WORDS = 3
MIN_CAPTIONED_LABELS = 4
MIN_UNCAPTIONED_LABELS = 6
MIN_DEBRIS_LINES = 4
MIN_DEBRIS_MARKS = 3
MAX_CAPTION_TITLE_LINES = 6
MIN_TITLE_LETTERS = 8
MIN_WRAPPED_CHARS = 40

_CAPTION_RE = re.compile(r"^(?:Abbildung|Abb\.|Bild|Figure|Fig\.)\s*\d+[a-z]?\s*(?:[:–—-].*)?$", re.IGNORECASE)
_BARE_CAPTION_RE = re.compile(r"^\D+\d+[a-z]?\s*[:–—-]?$", re.IGNORECASE)
_CAPTION_SOURCE_RE = re.compile(r"^(?:gemäß|gem\.|zu)\s+(?:Punkt|den Punkten|Tabelle|§)", re.IGNORECASE)
_STRUCTURE_RE = re.compile(
    r"^(?:[•·▪*–—-]\s+[^\W\d_]{3}|[a-z]{1,2}\)(?:\s|$)|\(\w{1,3}\)(?:\s|$)|\d+(?:\.\d+)+\.?\s+[^\W\d_]{3}"
    r"|§|Art\.\s*\d|Zu\s+(?:Punkt|den Punkten)\b|Tabelle\s+\d)"
)
_CONTINUED_RE = re.compile(
    r"(?:\b(?:und|oder|bzw\.|sowie|mit|ohne|für|bei|von|vom|zu|zur|zum|der|die|das|des|den|dem|in|im|an|am|auf|aus"
    r"|and|or|of|for|with|in|at)|[,–—-])$",
    re.IGNORECASE,
)
_CONTINUING_RE = re.compile(
    r"^(?:und|oder|bzw\.|sowie|mit|ohne|für|bei|von|vom|zu|zur|zum|in|im|an|am|auf|aus|je|and|or|of|for|with)\s"
)
_SENTENCE_END_RE = re.compile(r"(?<!\bmax)(?<!\bmin)(?<!\bca)[.;:!?]$", re.IGNORECASE)
_DEBRIS_RE = re.compile(r"[~_^{}\\]|-{3,}|[:;'\"<>]{2,}|[<>]\S*['\"]|\w['\"]\w")
_WORD_RE = re.compile(r"[^\W\d_]{2,}")


def without_lettering(text: str) -> tuple[str, bool]:
    lines = [without_markers(line).strip() for line in text.splitlines()]
    dropped = {at for run, after in _runs(lines) for at in _lettering(lines, run, after)}
    if not dropped:
        return text, False
    return "\n".join(line for at, line in enumerate(text.splitlines()) if at not in dropped), True


def _words(line: str) -> int:
    return len(_WORD_RE.findall(line))


def _debris(line: str) -> int:
    return len(_DEBRIS_RE.findall(line))


def _in_figure(line: str) -> bool:
    if _debris(line) >= MIN_DEBRIS_MARKS:
        return True
    if not line or len(line) > MAX_LABEL_CHARS or "|" in line or _STRUCTURE_RE.match(line):
        return False
    sentence = _SENTENCE_END_RE.search(line) and _words(line) > 1 and not line.isupper() and not _debris(line)
    return not sentence


def _continues(lines: Sequence[str], end: int) -> bool:
    line = lines[end] if end < len(lines) else ""
    if not line or len(line) > MAX_LABEL_CHARS or _CAPTION_RE.match(line) or _STRUCTURE_RE.match(line):
        return False
    wrapped = len(lines[end - 1]) >= MIN_WRAPPED_CHARS and _CONTINUING_RE.match(line)
    return bool(_CONTINUED_RE.search(lines[end - 1]) or wrapped)


def _caption_end(lines: Sequence[str], caption: int) -> int:
    end = caption + 1
    while _continues(lines, end) and end - caption <= MAX_CAPTION_TITLE_LINES:
        end += 1
    if not _BARE_CAPTION_RE.match(lines[caption]):
        return end
    while end < len(lines) and end - caption <= MAX_CAPTION_TITLE_LINES:
        letters = sum(char.isalpha() for char in lines[end])
        capitals = lines[end].isupper() and letters >= MIN_TITLE_LETTERS and not _debris(lines[end])
        if not (capitals or _CAPTION_SOURCE_RE.match(lines[end])):
            break
        end += 1
    return end


def _runs(lines: Sequence[str]) -> Iterator[tuple[range, bool]]:
    start = at = 0
    after = False
    while at < len(lines):
        if _CAPTION_RE.match(lines[at]):
            yield range(start, at), after
            start = at = _caption_end(lines, at)
            after = True
        elif _in_figure(lines[at]):
            at += 1
        else:
            yield range(start, at), after
            start = at = at + 1
            after = False
    yield range(start, at), after


def _labels(lines: Sequence[str], run: range) -> Iterator[int]:
    stated = False
    for at in run:
        line = lines[at]
        wrapped = line.endswith(",") and _words(line) > 1
        statement = not _debris(line) and (_words(line) >= MIN_STATEMENT_WORDS or wrapped)
        stated = statement or (stated and line[:1].islower() and not _debris(line))
        if not stated:
            yield at


def _lettering(lines: Sequence[str], run: range, after_caption: bool) -> list[int]:
    captioned = run.stop < len(lines) and bool(_CAPTION_RE.match(lines[run.stop]))
    if captioned and after_caption:
        return [at for at in run if _words(lines[at]) < MIN_STATEMENT_WORDS]
    labels = list(_labels(lines, run))
    if not labels:
        return []
    debris = sum(_debris(lines[at]) > 0 for at in labels)
    plain = sorted(_words(lines[at]) for at in labels)[len(labels) // 2] <= MAX_LABEL_WORDS
    if captioned:
        wordless = all(_words(lines[at]) == 0 for at in labels)
        return labels if plain and (wordless or len(labels) >= MIN_CAPTIONED_LABELS) else []
    return labels if plain and len(labels) >= MIN_UNCAPTIONED_LABELS and debris >= MIN_DEBRIS_LINES else []
