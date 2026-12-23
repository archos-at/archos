from __future__ import annotations

import json
import re
from dataclasses import dataclass
from typing import Any

from agent.citations.references import REFERENCE_HEADING_LINE_RE
from agent.citations.references import ends_reference_section
from agent.citations.references import expand_grouped_citations
from agent.citations.references import is_reference_entry

HEADER_KEYS = ("topic", "verdict")
_LINE_HOLD = 30
_SHORT_LINE_RE = re.compile(rf"[^\S\n]*(?:\S[^\S\n]*){{0,{_LINE_HOLD}}}\Z")
_FENCE_RE = re.compile(r"[^\S\n]{0,3}(`{3,}|~{3,})[^\S\n]*([^`\s]*)[^`\n]*")
_HEADER_LINE_RE = re.compile(rf"[^\S\n]*({'|'.join(HEADER_KEYS)})[^\S\n]*:[^\S\n]*(\S.*?)[^\S\n]*", re.IGNORECASE)
_HEADER_START_RE = re.compile(rf"[^\S\n]*({'|'.join(HEADER_KEYS)})[^\S\n]*:", re.IGNORECASE)
_MARKER_PREFIX_RE = re.compile(
    r"\[(?:\d[\d,\s–-]*|\^?S(?:\d[^\[\]\n]{0,80})?|\[(?:c(?:a(?:r(?:d(?::\s*\d*\s*\]?)?)?)?)?)?)?$"
)
CARD_FENCE_INFO = "card"
FRONT_MATTER_DELIMITER = "---"


def card_placeholder(number: int) -> str:
    return f"[[card:{number}]]"


def header_line(line: str) -> tuple[str, str] | None:
    match = _HEADER_LINE_RE.fullmatch(line.rstrip("\r\n"))
    return None if match is None else (match.group(1).lower(), match.group(2))


def is_delimiter_prefix(partial: str) -> bool:
    text = partial.strip()
    return bool(text) and FRONT_MATTER_DELIMITER.startswith(text)


def may_be_header_line(partial: str) -> bool:
    if _HEADER_START_RE.match(partial):
        return True
    word = partial.lstrip().lower()
    return any(f"{key}:".startswith(word) for key in HEADER_KEYS)


def card_payload(body: str) -> dict[str, Any] | None:
    try:
        parsed = json.loads(body)
    except ValueError:
        return None
    return parsed if isinstance(parsed, dict) else None


def fence_opener(line: str) -> tuple[str, str] | None:
    match = _FENCE_RE.fullmatch(line.rstrip("\r\n"))
    if match is None:
        return None
    return match.group(1), match.group(2).lower()


def closes_fence(line: str, opener: str) -> bool:
    stripped = line.strip()
    return len(stripped) >= len(opener) and set(stripped) == {opener[0]}


def is_sources_heading(line: str) -> bool:
    return REFERENCE_HEADING_LINE_RE.fullmatch(line.rstrip()) is not None


def is_short(line: str) -> bool:
    return len(line) <= _LINE_HOLD or _SHORT_LINE_RE.match(line) is not None


def held_marker_tail(text: str) -> int:
    match = _MARKER_PREFIX_RE.search(text)
    return 0 if match is None else len(text) - match.start()


@dataclass(frozen=True)
class MarkdownAnswer:
    fields: dict[str, str] | None
    prose: str
    sources_text: str
    cards: tuple[dict[str, Any] | None, ...]


def read_answer(text: str, *, first_card: int = 1) -> MarkdownAnswer:
    reader = MarkdownAnswerStream(first_card=first_card)
    reader.feed(text)
    reader.finish()
    return reader.answer()


class MarkdownAnswerStream:
    def __init__(self, *, first_card: int = 1) -> None:
        self._first_card = first_card
        self._state = "header"  # header -> prose | code | card | heading | sources | late header
        self._buf = ""
        self._mid_line = False  # part of the current prose line is already shown
        self._fence = ""
        self._card_lines: list[str] = []
        self._heading: list[str] = []
        self._late: list[str] = []
        self._emitted: list[str] = []
        self._sources: list[str] = []
        self.cards: list[dict[str, Any] | None] = []
        self._fields: dict[str, str] = {}
        self._fenced = False
        self.masthead: dict[str, str] | None = None
        self.header_read = False
        self.closed = False

    @property
    def emitted(self) -> str:
        return "".join(self._emitted)

    @property
    def sources_text(self) -> str:
        return "".join(self._sources)

    def answer(self) -> MarkdownAnswer:
        return MarkdownAnswer(self.masthead, self.emitted, self.sources_text, tuple(self.cards))

    def feed(self, text: str) -> str:
        if self.closed or not text:
            return ""
        self._buf += text
        return self._advance(final=False)

    def finish(self) -> str:
        if self.closed:
            return ""
        shown = self._advance(final=True)
        if self._state == "card":
            self.cards.append(card_payload("".join(self._card_lines)))
        self.closed = True
        return shown

    def _advance(self, *, final: bool) -> str:
        if self._state == "header" and not self._header(final):
            return ""
        shown = "".join(self._lines(final)) + (self._no_late_header() if final else "")
        self._emitted.append(shown)
        return shown

    def _header(self, final: bool) -> bool:
        if not self._fields and not self._fenced:
            self._buf = self._buf.lstrip("\r\n")
            line, newline, rest = self._buf.partition("\n")
            if not newline and not final and is_delimiter_prefix(line):
                return False  # the opening `---` still being written
            if newline and line.strip() == FRONT_MATTER_DELIMITER:
                self._buf, self._fenced = rest, True
        while True:
            line, newline, rest = self._buf.partition("\n")
            if not newline and not final and (may_be_header_line(line) or self._fenced and is_delimiter_prefix(line)):
                return False  # a header line still being written
            if self._fenced and line.strip() == FRONT_MATTER_DELIMITER:
                self._buf = rest
                break
            field = header_line(line)
            if field is None or field[0] in self._fields:
                break
            self._fields[field[0]] = field[1]
            self._buf = rest
            if not newline:
                break
        if self._fields and self._buf.partition("\n")[0].strip() == "" and "\n" in self._buf:
            self._buf = self._buf.partition("\n")[2]  # the blank line that ends the header
        self.masthead = dict(self._fields) or None
        self.header_read = True
        self._state = "prose"
        return True

    def _lines(self, final: bool):
        while (newline := self._buf.find("\n")) >= 0:
            line, self._buf = self._buf[: newline + 1], self._buf[newline + 1 :]
            yield self._line(line)
        if self._buf and final:
            line, self._buf = self._buf, ""
            yield self._line(line)
        elif self._buf:
            yield self._partial()

    def _line(self, line: str) -> str:
        if self._mid_line:
            self._mid_line = False
            return line if self._state == "code" else _prose(line)
        if self._state in {"heading", "sources"}:
            return self._below_heading(line)
        if self._state == "late header":
            return self._late_header(line)
        if self._state == "card":
            if closes_fence(line, self._fence):
                self.cards.append(card_payload("".join(self._card_lines)))
                self._state, self._card_lines = "prose", []
                return "\n" if line.endswith("\n") else ""
            self._card_lines.append(line)
            return ""
        if self._state == "code":
            if is_short(line) and closes_fence(line, self._fence):
                self._state = "prose"
            return line
        if not is_short(line):
            return _prose(line)
        if line.strip() == FRONT_MATTER_DELIMITER and self.masthead is None:
            self._state = "late header"
            self._late.append(line)
            return ""
        if is_sources_heading(line):
            self._state = "heading"
            self._heading.append(line)
            return ""
        fence = fence_opener(line)
        if fence is None:
            return _prose(line)
        self._fence = fence[0]
        if fence[1] == CARD_FENCE_INFO:
            self._state = "card"
            return card_placeholder(self._first_card + len(self.cards))
        self._state = "code"
        return line

    def _late_header(self, line: str) -> str:
        """Between its `---` lines it is the header below the first words too; one `---` alone is a rule."""
        field = header_line(line)
        if field is not None and field[0] not in self._fields:
            self._fields[field[0]] = field[1]
            self._late.append(line)
            return ""
        if line.strip() == FRONT_MATTER_DELIMITER and self._fields:
            self.masthead, self._late, self._state = dict(self._fields), [], "prose"
            return ""
        return self._no_late_header() + self._line(line)

    def _no_late_header(self) -> str:
        if self._state != "late header":
            return ""
        held, self._late, self._fields, self._state = "".join(self._late), [], {}, "prose"
        return _prose(held)

    def _below_heading(self, line: str) -> str:
        if self._state == "sources":
            if not ends_reference_section(line):
                self._sources.append(line)
                return ""
            self._state = "prose"
            return self._line(line)
        if not line.strip():
            self._heading.append(line)
            return ""
        held, self._heading = self._heading, []
        if is_reference_entry(line):
            self._state = "sources"
            self._sources += [*held, line]
            return ""
        self._state = "prose"
        return "".join(held) + self._line(line)

    def _partial(self) -> str:
        if self._state == "late header":
            if may_be_header_line(self._buf) or is_delimiter_prefix(self._buf):
                return ""  # a line of the header still being written
            return self._no_late_header() + self._partial()
        if self._state in {"card", "heading", "sources"} or (not self._mid_line and is_short(self._buf)):
            return ""  # a closing fence, a heading or an opener may still be on its way
        if self._state == "code":
            shown, self._buf = self._buf, ""
            self._mid_line = True
            return shown
        held = held_marker_tail(self._buf)
        shown, self._buf = self._buf[: len(self._buf) - held], self._buf[len(self._buf) - held :]
        if shown:
            self._mid_line = True
        return _prose(shown)


def _prose(text: str) -> str:
    return expand_grouped_citations(text)
