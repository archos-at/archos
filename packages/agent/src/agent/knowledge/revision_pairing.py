"""Each sheet of a newer Fassung with the sheet of the older one it continues: by number, by order, by texts."""

from __future__ import annotations

import re
from collections import Counter
from collections.abc import Sequence
from contextlib import closing
from dataclasses import dataclass
from dataclasses import field
from typing import Any
from typing import Literal

from agent.common.pdfium import open_pdf
from agent.common.pdfium import pdfium_pause

ORDER_AGREES = 0.5
TEXTS_AGREE = 0.3

PairedBy = Literal["number", "order", "texts", "only"]

DRAWING_NUMBER = re.compile(r"^(?=[^\s]*\d)(?=[^\s]*[A-Z])[A-Z0-9]{1,8}(?:[-_.][A-Z0-9]{1,8}){1,5}$")


@dataclass(frozen=True)
class Paired:
    older: int
    newer: int
    by: PairedBy


@dataclass(frozen=True)
class Pairing:
    pairs: tuple[Paired, ...]
    came: tuple[int, ...]
    went: tuple[int, ...]
    numbers: dict[str, dict[int, str]]


@dataclass
class _Pairs:
    older: list[set[str]]
    newer: list[set[str]]
    found: dict[int, Paired] = field(default_factory=dict)
    taken: set[int] = field(default_factory=set)

    def add(self, older: int, newer: int, by: PairedBy) -> None:
        self.found[newer] = Paired(older, newer, by)
        self.taken.add(older)

    def free(self, older: int, newer: int) -> bool:
        return newer not in self.found and older not in self.taken

    def agreement(self, older: int, newer: int) -> float:
        a, b = self.older[older - 1], self.newer[newer - 1]
        return len(a & b) / max(1, min(len(a), len(b)))


def _text(page: Any) -> str:
    with closing(page), closing(page.get_textpage()) as text:
        return text.get_text_range()


def _lines(pdf: bytes) -> list[list[str]]:
    texts: list[str] = []
    with open_pdf(pdf) as document:
        for index in range(len(document)):
            texts.append(_text(document[index]))
            pdfium_pause()
    return [[" ".join(line.split()) for line in text.splitlines() if line.strip()] for text in texts]


def _once(lines: Sequence[str]) -> set[str]:
    return {line for line, count in Counter(lines).items() if count == 1}


def drawing_numbers(pages: Sequence[set[str]]) -> dict[int, str]:
    candidates = [{line for line in once if DRAWING_NUMBER.match(line)} for once in pages]
    seen = Counter(line for found in candidates for line in found)
    own = [sorted(line for line in found if seen[line] == 1) for found in candidates]
    return {index + 1: lines[0] for index, lines in enumerate(own) if len(lines) == 1}


def _by_number(pairs: _Pairs, numbers: dict[str, dict[int, str]]) -> None:
    older = {number: page for page, number in numbers["older"].items()}
    for page, number in numbers["newer"].items():
        if number in older:
            pairs.add(older[number], page, "number")


def _by_order(pairs: _Pairs) -> None:
    if len(pairs.older) != len(pairs.newer):
        return
    for page in range(1, len(pairs.newer) + 1):
        if pairs.free(page, page) and pairs.agreement(page, page) >= ORDER_AGREES:
            pairs.add(page, page, "order")


def _by_texts(pairs: _Pairs) -> None:
    scored = sorted(
        (
            (pairs.agreement(older, newer), older, newer)
            for newer in range(1, len(pairs.newer) + 1)
            for older in range(1, len(pairs.older) + 1)
            if pairs.free(older, newer)
        ),
        reverse=True,
    )
    for agree, older, newer in scored:
        if agree >= TEXTS_AGREE and pairs.free(older, newer):
            pairs.add(older, newer, "texts")


def pair_sheets(older_pdf: bytes, newer_pdf: bytes) -> Pairing:
    pairs = _Pairs([_once(lines) for lines in _lines(older_pdf)], [_once(lines) for lines in _lines(newer_pdf)])
    numbers = {"older": drawing_numbers(pairs.older), "newer": drawing_numbers(pairs.newer)}
    if len(pairs.older) == 1 and len(pairs.newer) == 1:
        return Pairing((Paired(1, 1, "only"),), (), (), numbers)
    _by_number(pairs, numbers)
    _by_order(pairs)
    _by_texts(pairs)
    came = tuple(page for page in range(1, len(pairs.newer) + 1) if page not in pairs.found)
    went = tuple(page for page in range(1, len(pairs.older) + 1) if page not in pairs.taken)
    return Pairing(tuple(pairs.found[page] for page in sorted(pairs.found)), came, went, numbers)
