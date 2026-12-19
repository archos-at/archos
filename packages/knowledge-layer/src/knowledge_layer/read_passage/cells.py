from __future__ import annotations

import re
from collections.abc import Sequence
from dataclasses import dataclass

Span = tuple[int, int]
_RULE = re.compile(r"^\|(?:\s*:?-+:?\s*\|)+\s*$")
_ROW = re.compile(r"^\|.*\|[ \t]*$", re.MULTILINE)
_NOTE = re.compile(r"^\(\d+\)(?:\s|$)")
_TOKEN = re.compile(r"[^\s/]+")
_LETTER = re.compile(r"[^\W\d_]")
_PART = re.compile(r"[^•;]+")
_EDGES = ",.;:()[]{}\"'„“”"
_MARKS = str.maketrans({"’": "'", "ʼ": "'", "´": "'", "`": "'", "′": "'", "‘": "'", "²": "2", "³": "3"})
_FOOTNOTE = re.compile(r"^(?:\((?:1?\d|20)(?:,\s[1-9]\d?)*\)|\d{1,2}\)|[¹²³⁴⁵⁶⁷⁸⁹⁰]+)$")
_SUPERSCRIPT = re.compile(r"[¹⁴⁵⁶⁷⁸⁹⁰]|(?<![mM])[²³]")
_UNIT_AFTER = re.compile(r"^(\d[\d.,]*)(m2|m3|m|cm|mm|kw|kwh|%)$")
_BROKEN = re.compile(r"^[^\W\d_]{2,}-$")
_ROW_NUMBERS = re.compile(r"(?<![\w.,])\d{1,2}(?:\.\d{1,2})+(?![\w.,])")
_HEADER_CELLS = 2


@dataclass(frozen=True)
class Cell:
    text: str
    start: int
    end: int


@dataclass(frozen=True)
class Layout:
    header: str
    columns: tuple[Cell, ...]
    width: int
    size: int


@dataclass(frozen=True)
class Row:
    label: str
    labels: tuple[str, ...]
    own: tuple[Cell, ...]
    cells: tuple[Cell, ...]
    layout: Layout
    joined: bool


def table_spans(text: str) -> list[Span]:
    return [found.span() for found in _ROW.finditer(text)]


def without_tables(text: str) -> str:
    kept = list(text)
    for start, end in table_spans(text):
        kept[start:end] = " " * (end - start)
    return "".join(kept)


def tokens(text: str) -> list[tuple[str, Span]]:
    found: list[tuple[str, Span]] = []
    broken = False
    for match in _TOKEN.finditer(text):
        word = _key_of(match[0])
        if not word or (_FOOTNOTE.match(match[0]) and not _bracketed(text, match.start())):
            continue
        glued = match[0][:1] == "-" and len(match[0]) > 1 and found and text[match.start() - 1 : match.start()] == " "
        if glued or (broken and match[0][:1].islower()):
            found[-1] = ((found[-1][0][:-1] if broken else found[-1][0]) + word, (found[-1][1][0], match.end()))
            broken = False
            continue
        broken = bool(_BROKEN.match(match[0]))
        found += _with_unit(word, match.span())
    return found


def _bracketed(text: str, at: int) -> bool:
    return text.count("(", 0, at) > text.count(")", 0, at)


def key(text: str) -> str:
    return " ".join(word for word, _span in tokens(text))


def parts(text: str) -> list[tuple[str, Span]]:
    found = []
    for part in _PART.finditer(text):
        raw = part[0]
        start, end = part.start() + len(raw) - len(raw.lstrip()), part.start() + len(raw.rstrip())
        if end > start and key(text[start:end]):
            found.append((key(text[start:end]), (start, end)))
    return found


def read_rows(text: str) -> list[Row]:
    rows: list[Row] = []
    layout: Layout | None = None
    skipped: set[str] = set()
    for headed, lines in _blocks(text):
        layout, body = _layout_of(headed, lines, layout, skipped)
        if layout is not None:
            rows += _rows(body, layout, skipped, rows[-1] if rows and rows[-1].layout is layout else None)
    return rows


def _key_of(raw: str) -> str:
    return _SUPERSCRIPT.sub("", raw).translate(_MARKS).strip(_EDGES).casefold()


def _with_unit(word: str, span: Span) -> list[tuple[str, Span]]:
    split = _UNIT_AFTER.match(word)
    if split is None:
        return [(word, span)]
    cut = span[0] + len(split[1])
    return [(split[1], (span[0], cut)), (split[2], (cut, span[1]))]


def _blocks(text: str) -> list[tuple[bool, list[list[Cell]]]]:
    blocks: list[tuple[bool, list[list[Cell]]]] = []
    for start, end in table_spans(text):
        if _RULE.match(text[start:end]):
            last = blocks[-1][1].pop() if blocks and blocks[-1][1] else None
            blocks.append((last is not None, [last] if last is not None else []))
            continue
        blocks += [] if blocks else [(False, [])]
        blocks[-1][1].append(_cells(text, start, end))
    return [(headed, lines) for headed, lines in blocks if lines]


def _layout_of(
    headed: bool, lines: list[list[Cell]], previous: Layout | None, skipped: set[str]
) -> tuple[Layout | None, list[list[Cell]]]:
    lines = [line for line in lines if _filled(line)]
    if headed and lines and previous is not None and _line_key(lines[0]) == previous.header:
        return previous, lines[1:]
    if headed and lines and _filled(lines[0]) >= _HEADER_CELLS:
        return _layout(lines[0], lines[1:], skipped), lines[1:]
    if headed and lines:
        skipped.add(_line_key(lines[0]))
        lines = lines[1:]
    first = lines[0] if lines else None
    if previous is not None and first is not None and len(first) == previous.size:
        return previous, lines
    at = next((at for at, line in enumerate(lines) if _filled(line) >= _HEADER_CELLS), None)
    skipped |= {_line_key(line) for line in lines[: len(lines) if at is None else at]}
    if at is None:
        return previous, []
    return _layout(lines[at], lines[at + 1 :], skipped), lines[at + 1 :]


def _layout(header: list[Cell], body: Sequence[Sequence[Cell]], skipped: set[str]) -> Layout:
    skipped.add(_line_key(header))
    width = _named(_width(header), body, len(header))
    columns = tuple(
        cell if cell.text else Cell(f"column {at + 1}", cell.start, cell.start)
        for at, cell in enumerate(header[width:])
    )
    return Layout(_line_key(header), columns, width, len(header))


def _width(header: Sequence[Cell]) -> int:
    texts = [cell.text for cell in header]
    if not texts[0]:
        lead = next((at for at, text in enumerate(texts) if text), len(texts))
        return min(max(lead, 1), len(texts) - 1)
    empty = next((at for at, text in enumerate(texts[1:]) if text), len(texts) - 1)
    return min(1 + empty, len(texts) - 1)


def _named(width: int, body: Sequence[Sequence[Cell]], size: int) -> int:
    unnamed = [line for line in body if not any(_LETTER.search(cell.text) for cell in line[:width])]
    naming = [line for line in unnamed if width < len(line) and _LETTER.search(line[width].text)]
    return (
        width + 1
        if width < size - 1 and unnamed and 2 * len(naming) > len(unnamed) and 2 * len(unnamed) > len(body)
        else width
    )


def _rows(lines: list[list[Cell]], layout: Layout, skipped: set[str], before: Row | None) -> list[Row]:
    rows: list[Row] = []
    above = list(before.labels) if before else []
    for line in (line for line in lines if _line_key(line) not in skipped):
        labels = [cell.text for cell in line[: layout.width]]
        lead = next((at for at, text in enumerate(labels) if text), len(labels))
        filled = [*above[:lead], *labels[lead:]] if lead else labels
        above = filled
        label = " ".join(text for text in filled if text)
        if label and not _NOTE.match(label):
            joined = len(set(_ROW_NUMBERS.findall(label))) > 1
            own, values = tuple(line[: layout.width]), tuple(line[layout.width :])
            rows.append(Row(label, tuple(filled), own, values, layout, joined))
    return rows


def _filled(line: Sequence[Cell]) -> int:
    return sum(1 for cell in line if key(cell.text))


def _line_key(line: Sequence[Cell]) -> str:
    return " | ".join(key(cell.text) for cell in line)


def _cells(text: str, start: int, end: int) -> list[Cell]:
    line = text[start:end]
    bars = [at for at, char in enumerate(line) if char == "|"]
    return [_cell(text, start + low + 1, start + high) for low, high in zip(bars, bars[1:])]


def _cell(text: str, start: int, end: int) -> Cell:
    raw = text[start:end]
    lead = len(raw) - len(raw.lstrip())
    kept = raw.strip()
    return Cell(kept, start + lead, start + lead + len(kept))
