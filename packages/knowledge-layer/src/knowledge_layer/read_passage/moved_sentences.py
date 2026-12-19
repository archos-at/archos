from __future__ import annotations

import re
from collections.abc import Callable
from collections.abc import Sequence

from knowledge_layer.chunk_positions import BREADCRUMB_SEP

from .sentence_breaks import period_continues
from .wording import _raw_sentences
from .wording import _sentences

_TOKEN = re.compile(r"\d+(?:[.,]\d+)*\s*[%‰]|[<>≤≥]|\d+(?:[.,]\d+)*|\w+")
_LEADING_NUMBER = re.compile(r"\s*\d+(?:\.\d+)*[a-z]?(?![\w,])")
_LABEL = re.compile(r"\s*(?:[a-z]\)|[-−–•])\s")
_LABEL_LINE = re.compile(r"[ \t]*(?:\S+[ \t]+){0,5}\d+(?:\.\d+)+:?[ \t]*\n")
_HEADING_LINES = 3
_MEASURE_WORDS = frozenset(
    {
        "personen",
        "meter",
        "metern",
        "zentimeter",
        "millimeter",
        "kilometer",
        "quadratmeter",
        "kubikmeter",
        "prozent",
        "grad",
        "minuten",
        "minute",
        "sekunden",
        "sekunde",
        "stunden",
        "stunde",
        "kilogramm",
        "gramm",
        "liter",
        "stück",
        "stueck",
        "m",
        "cm",
        "mm",
        "km",
        "kg",
        "g",
        "l",
        "t",
        "h",
        "min",
        "s",
        "m²",
        "m³",
        "m2",
        "m3",
        "cm²",
        "cm³",
        "mm²",
        "mm³",
        "dm²",
        "dm³",
        "km²",
        "km³",
        "mm2",
        "mm3",
        "dm2",
        "dm3",
        "km2",
        "km3",
        "cm2",
        "cm3",
        "qm",
        "ml",
        "dl",
        "cl",
        "dm",
        "ha",
        "m²a",
        "m³a",
        "m2a",
        "m3a",
        "n/mm²",
        "n/mm2",
        "m²k",
        "kwh",
        "mwh",
        "kw",
        "kwp",
        "w",
        "db",
        "lx",
        "stk",
        "lfm",
    }
)
Token = tuple[str, int, int]


def body(text: str, label: str = "") -> int:
    head, separator, _rest = text.partition("\n\n")
    heading = separator and BREADCRUMB_SEP in head and head.count("\n") < _HEADING_LINES
    start = len(head) + len(separator) if heading else 0
    line = _LABEL_LINE.match(text, start) if heading else None
    start = line.end() if line else start
    if label:
        found = _label_match(text, start, label)
        return found if found is not None else start
    number = _LEADING_NUMBER.match(text, start)
    return number.end() if number else start


def tokens(text: str, start: int = 0) -> list[Token]:
    return [
        ("".join(found[0].casefold().split()), found.start(), found.end()) for found in _TOKEN.finditer(text, start)
    ]


def words(text: str, label: str = "") -> list[str]:
    return [word for word, _start, _end in tokens(text, body(text, label))]


def _joined(found: Sequence[str]) -> str:
    return f" {' '.join(found)} "


def _base_start(sentence: str) -> int:
    bullet = _LABEL.match(sentence)
    if bullet:
        return bullet.end()
    head, separator, _rest = sentence.partition("\n\n")
    heading = separator and BREADCRUMB_SEP in head and head.count("\n") < _HEADING_LINES
    start = len(head) + len(separator) if heading else 0
    line = _LABEL_LINE.match(sentence, start) if heading else None
    return line.end() if line else start


def _label_match(sentence: str, start: int, label: str) -> int | None:
    found = re.match(
        rf"\s*{re.escape(label)}(?![\w,.])\s+([0-9„“‚‘’«»\"'(\[]|[A-Za-zÄÖÜäöüß][\wÄÖÜäöüß/-]*)",
        sentence[start:],
    )
    if not found:
        return None
    token = found.group(1)
    if token[0].isalpha() and token.casefold() in _MEASURE_WORDS:
        return None
    return start + found.start(1)


def _sentence_start(sentence: str, label: str = "") -> int:
    start = _base_start(sentence)
    if label:
        found = _label_match(sentence, start, label)
        if found is not None:
            return found
    return start


def _sentence_label(sentence: str, span: tuple[int, int], label: str) -> str:
    if not label or span[0] != 0:
        return ""
    start = _base_start(sentence)
    return label if _label_match(sentence, start, label) is not None else ""


def _text_label(text: str, label: str) -> str:
    prose = _prose_sentences(text)
    if not prose:
        return ""
    span, sentence = prose[0]
    return _sentence_label(sentence, span, label)


def _old_label(old: str, sentence: str, label: str) -> str:
    prose = _prose_sentences(old)
    if not prose:
        return ""
    span, first = prose[0]
    if first.strip() != sentence.strip():
        return ""
    return _sentence_label(first, span, label)


def _sentence_words(sentence: str, label: str = "") -> list[str]:
    return [word for word, _start, _end in tokens(sentence, _sentence_start(sentence, label))]


def _display_sentence(sentence: str, label: str = "") -> str:
    if not label:
        return sentence
    start = _base_start(sentence)
    found = _label_match(sentence, start, label)
    if found is None:
        return sentence
    rest = sentence[found:]
    stripped = rest.lstrip()
    if re.match(rf"{re.escape(label)}(?![\w,.])", stripped) or stripped and not stripped[0].isalpha():
        return rest
    return sentence


def _prose_sentences(text: str) -> list[tuple[tuple[int, int], str]]:
    found = []
    for span, sentence in _sentences(text):
        start = text.rfind("\n", 0, span[0]) + 1
        end = text.find("\n", span[1])
        line = text[start : len(text) if end < 0 else end]
        if "|" not in line:
            found.append((span, sentence))
    return found


def _raw_prose_sentences(text: str) -> list[tuple[tuple[int, int], str]]:
    found = []
    for span, sentence in _raw_sentences(text):
        start = text.rfind("\n", 0, span[0]) + 1
        end = text.find("\n", span[1])
        line = text[start : len(text) if end < 0 else end]
        if "|" not in line:
            found.append((span, sentence))
    return found


def _sentence_keys(text: str, label: str, split: Callable[[str], list[str]]) -> frozenset[str]:
    sentences = split(text)
    first_label = _text_label(text, label)
    return frozenset(
        _joined(_sentence_words(sentence, first_label if index == 0 else ""))
        for index, sentence in enumerate(sentences)
    )


def _target_units(text: str, label: str) -> tuple[str, ...]:
    units = [
        _joined(_sentence_words(sentence, _sentence_label(sentence, span, label)))
        for span, sentence in _prose_sentences(text)
    ]
    for line in text.splitlines():
        if "|" in line:
            units.extend(_table_cells(line))
    return tuple(dict.fromkeys(units))


def _table_cells(line: str) -> list[str]:
    found = []
    for cell in line.split("|"):
        found.extend(_cell_units(cell))
    return found


def _cell_units(cell: str) -> list[str]:
    found = []
    for piece in _cell_pieces(cell):
        parts = [word for word, _start, _end in tokens(piece)]
        if parts:
            found.append(_joined(parts))
    return found


def _cell_pieces(cell: str) -> list[str]:
    pieces = []
    at = 0
    for cut in [*_cell_cuts(cell), len(cell)]:
        piece = cell[at:cut].strip()
        if piece:
            pieces.append(piece)
        at = cut
    return pieces


def _cell_cuts(cell: str) -> list[int]:
    return [index + 1 for index, char in enumerate(cell) if _cell_cut(cell, index, char)]


def _cell_cut(cell: str, index: int, char: str) -> bool:
    if char in ";•▪":
        return True
    if char in "-−–—":
        return _standalone(cell, index)
    if char != ".":
        return False
    return not period_continues(cell, index)


def _standalone(cell: str, index: int) -> bool:
    before = index == 0 or cell[index - 1].isspace()
    after = index + 1 == len(cell) or cell[index + 1].isspace()
    return before and after
