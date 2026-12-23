from __future__ import annotations

import os
import re
from dataclasses import dataclass

from agent.common.change_marks import stored_marks
from agent.common.page_text import without_furniture

from .garbled_text import MIN_JUDGEABLE_CHARS
from .garbled_text import text_quality
from .page_furniture import Furniture
from .page_furniture import furniture_for

MIN_DEBRIS_SHARE = 0.5
MAX_FRAGMENT_GLYPHS = 4
MIN_ALNUM_SHARE = 0.5
MIN_SHREDDED_TOKENS = 4
MIN_SINGLE_GLYPH_SHARE = 0.6
MIN_JUDGEABLE_GLYPHS = MIN_JUDGEABLE_CHARS
_VALUE_MARKS = frozenset("≤≥±×÷%°²³‰")

_JUDGED_CONTENT_TYPES = frozenset({"text"})


@dataclass(frozen=True)
class NoiseVerdict:
    glyphs: int
    debris_glyphs: int
    garbled: bool = False

    @property
    def debris_share(self) -> float:
        return self.debris_glyphs / self.glyphs if self.glyphs else 0.0

    @property
    def is_noise(self) -> bool:
        if self.glyphs < MIN_JUDGEABLE_GLYPHS:
            return False
        return self.garbled or self.debris_share >= MIN_DEBRIS_SHARE


def _is_debris_line(tokens: list[str], glyphs: int) -> bool:
    if glyphs <= MAX_FRAGMENT_GLYPHS:
        return True
    alnum = sum(ch.isalnum() or ch in _VALUE_MARKS for token in tokens for ch in token)
    if alnum / glyphs < MIN_ALNUM_SHARE:
        return True
    if len(tokens) < MIN_SHREDDED_TOKENS:
        return False
    single = sum(1 for token in tokens if len(token) == 1 and not token.isdigit())
    return single / len(tokens) >= MIN_SINGLE_GLYPH_SHARE


def judge_text(text: str | None) -> NoiseVerdict:
    glyphs = 0
    debris = 0
    for line in (text or "").splitlines():
        tokens = line.split()
        line_glyphs = sum(len(token) for token in tokens)
        glyphs += line_glyphs
        if line_glyphs and _is_debris_line(tokens, line_glyphs):
            debris += line_glyphs
    return NoiseVerdict(glyphs=glyphs, debris_glyphs=debris, garbled=text_quality(text).garbled)


def _content_type(chunk) -> str:
    value = getattr(chunk, "content_type", None)
    return str(getattr(value, "value", value) or "")


def is_noise_chunk(chunk) -> bool:
    if _content_type(chunk) not in _JUDGED_CONTENT_TYPES:
        return False
    return judge_text(getattr(chunk, "content", None)).is_noise


def without_noise(chunks) -> tuple[list, int]:
    kept = [chunk for chunk in chunks if not is_noise_chunk(chunk)]
    return kept, len(chunks) - len(kept)


_BREADCRUMB_MARK = "\u203a"
_CLAUSE_CHUNKING = "clause"
_MAX_LEAD_LINES = 2


_BASE_SHELF = "base"
_PAGE_CHUNKINGS = (None, "page")
MAX_HOLLOW_PAGE_CHARS = 400
MIN_PROSE_WORDS = 8
_SENTENCE_END = re.compile(r"[.:;!?)]$")
_STATEMENT_END = re.compile(r"[.;!?]$")
_CAPTION = re.compile(r"(?:Tabelle|Table)\s+\d+[a-z]?\s*:", re.IGNORECASE)
_ADDRESS = re.compile(r"^(?:https?://)?(?:www\.)?[\w-]+(?:\.[\w-]+)*\.[a-z]{2,6}/?$", re.IGNORECASE)


def _is_prose(line: str) -> bool:
    if _ADDRESS.match(line):
        return False
    words = len(line.split())
    return words >= MIN_PROSE_WORDS or (words >= 2 and bool(_SENTENCE_END.search(line)))


def _is_bare_page(text: str, lines: list[str], metadata: dict, furniture: frozenset[str]) -> bool:
    if metadata.get("shelf") != _BASE_SHELF or metadata.get("chunking") not in _PAGE_CHUNKINGS:
        return False
    if metadata.get("clause_id") or len(text) > MAX_HOLLOW_PAGE_CHARS:
        return False
    return not any(_is_prose(line) for line in without_furniture(lines, furniture))


def is_hollow_chunk(chunk, furniture: frozenset[str] = frozenset()) -> bool:
    if _content_type(chunk) not in _JUDGED_CONTENT_TYPES:
        return False
    text = (getattr(chunk, "content", None) or "").strip()
    if not text:
        return True
    lines = [line.strip() for line in text.splitlines() if line.strip()]
    if all(_BREADCRUMB_MARK in line for line in lines):
        return True
    metadata = getattr(chunk, "metadata", None) or {}
    if _is_bare_page(text, lines, metadata, furniture):
        return True
    if metadata.get("chunking") != _CLAUSE_CHUNKING:
        return False
    last = [line.strip() for line in text.rsplit("\n\n", 1)[-1].splitlines() if line.strip()]
    lead_only = "\n\n" not in text and len(lines) <= _MAX_LEAD_LINES and _BREADCRUMB_MARK in lines[-1]
    return lead_only or not stored_marks(metadata) and (_bare_heading(last, metadata) or _captions_only(last))


def _bare_heading(last: list[str], metadata: dict) -> bool:
    title = str(metadata.get("clause_title") or "").strip()
    clause = str(metadata.get("clause_id") or "")
    if len(last) != 1 or not title or not clause or not last[0].endswith(title) or _STATEMENT_END.search(title):
        return False
    return clause in last[0][: len(last[0]) - len(title)]


def _captions_only(last: list[str]) -> bool:
    return bool(last) and bool(_CAPTION.match(last[0])) and not any(_STATEMENT_END.search(line) for line in last)


_DRAWING_CONTENT_TYPE = "drawing"
_DRAWING_MARGIN = 0.05


def drawings_after_text(chunks) -> list:
    ordered = list(chunks)
    keys = []
    for at, chunk in enumerate(ordered):
        outranking = [
            index
            for index in range(at + 1, len(ordered))
            if _content_type(ordered[index]) != _DRAWING_CONTENT_TYPE
            and ordered[index].score >= chunk.score - _DRAWING_MARGIN
        ]
        behind = _content_type(chunk) == _DRAWING_CONTENT_TYPE and bool(outranking)
        keys.append((outranking[-1], 1, at) if behind else (at, 0, at))
    return [chunk for _, chunk in sorted(zip(keys, ordered, strict=True), key=lambda pair: pair[0])]


def hollow_last(chunks, furniture: Furniture | None = None) -> list:
    chunks = list(chunks)
    hollow = [is_hollow_chunk(chunk, furniture_for(chunk, furniture or {})) for chunk in chunks]
    return [chunk for chunk, empty in zip(chunks, hollow, strict=True) if not empty] + [
        chunk for chunk, empty in zip(chunks, hollow, strict=True) if empty
    ]


def readable_first(chunks, furniture: Furniture | None = None) -> list:
    return hollow_last(drawings_after_text(chunks), furniture)


def noise_notice(dropped: int) -> str:
    if dropped <= 0:
        return ""
    return (
        f"Left out {dropped} passage(s) whose text is OCR debris from a drawing's text layer; "
        "a literal search still returns every passage.\n\n"
    )


DROP_OCR_NOISE_ENV = "DROP_OCR_NOISE"

_TRUE_VALUES = frozenset({"1", "true", "yes", "on"})


def noise_filter_enabled(configured: bool | None) -> bool:
    if configured is not None:
        return configured
    return os.environ.get(DROP_OCR_NOISE_ENV, "").strip().lower() in _TRUE_VALUES
