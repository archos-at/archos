from __future__ import annotations

import re
from collections.abc import Callable
from collections.abc import Iterable
from collections.abc import Iterator
from collections.abc import Sequence
from dataclasses import dataclass
from typing import Any

from agent.knowledge.title_block import normalise_revision
from agent.knowledge.title_block import revision_rank
from knowledge_layer.sheet.figures import group_figures
from knowledge_layer.sheet.reader import read_characters

Box = tuple[float, float, float, float]

BOX_PAD_SHARE = 0.015
RIGHT_REACH_HEIGHTS = 25.0
BELOW_REACH_HEIGHTS = 3.0
COLUMN_REACH_HEIGHTS = 20.0
LINE_TOLERANCE = 0.6
NEIGHBOURS_TRIED = 3
MAX_NUMBER_CHARS = 40

_NUMBER_LABEL = re.compile(
    r"(?:plan|zeichnungs?|zeichn|blatt|drawing|dwg|sheet)\.?\s*[-_]?\s*(?:nr|nummer|no|number|#)\b\.?\s*:?",
    re.IGNORECASE,
)
_INDEX_LABEL = re.compile(r"(?<![\w-])(?:plan[-\s]?)?(?:index|idx|rev(?:ision)?)\b\.?\s*:?", re.IGNORECASE)
_SCALE_LABEL = re.compile(r"(?<![\w-])(?:ma(?:ß|ss)stab|scale|m)\b\.?\s*:?", re.IGNORECASE)
_SCALE = re.compile(r"(?<![\d.,])1\s*:\s*\d{1,5}(?:[.,]\d+)?(?![\d])")
_NUMBER_VALUE = re.compile(r"^[A-Za-z0-9ÄÖÜäöü][A-Za-z0-9ÄÖÜäöü._/\-]*$")
_INDEX_VALUE = re.compile(r"^(?:[A-Za-z]|\d{1,3})$")

_ORDINAL_WORDS = ("first", "second", "third", "fourth", "fifth", "sixth", "seventh", "eighth", "ninth", "tenth")
_LOWER_LEVELS = ("ug", "untergeschoss", "basement")
_STOREY_NUMBERED = re.compile(
    r"(?<![\w.])(?:(\d{1,2})\s*(?:\.|st|nd|rd|th)?|(" + "|".join(_ORDINAL_WORDS) + r"))\s*"
    r"(OG|UG|Obergescho(?:ss|ß)|Untergescho(?:ss|ß)|Stock|floor|level|basement)\b",
    re.IGNORECASE,
)
_STOREY_WORDS = {
    "ground": ("eg", "erdgeschoss", "ground floor"),
    "basement": ("kg", "kellergeschoss", "keller", "basement", "cellar"),
    "lower_ground": ("ug", "untergeschoss", "lower ground floor"),
    "upper": ("og", "obergeschoss", "upper floor"),
    "attic": ("dg", "dachgeschoss", "attic"),
    "mezzanine": ("zg", "zwischengeschoss", "mezzanine"),
}
_STOREY_SPELLINGS = {
    spelt for words in _STOREY_WORDS.values() for word in words for spelt in (word, word.replace("ss", "ß"))
}
_STOREY_WORD = re.compile(
    r"(?<![\w.])(" + "|".join(sorted(_STOREY_SPELLINGS, key=len, reverse=True)) + r")\b",
    re.IGNORECASE,
)
_FLOOR_PLAN_LINE = re.compile(r"grundriss|floor\s*plan", re.IGNORECASE)


@dataclass(frozen=True)
class TitleBlockText:
    drawing_number: str | None = None
    revision_index: str | None = None
    scale: str | None = None
    storey: str | None = None
    lines: tuple[str, ...] = ()


def padded_box_pt(box: Box, width_pt: float, height_pt: float) -> Box:
    left, top, right, bottom = box
    left, top = max(0.0, left - BOX_PAD_SHARE), max(0.0, top - BOX_PAD_SHARE)
    right, bottom = min(1.0, right + BOX_PAD_SHARE), min(1.0, bottom + BOX_PAD_SHARE)
    return left * width_pt, top * height_pt, (right - left) * width_pt, (bottom - top) * height_pt


def _inside(figures: Iterable[dict[str, Any]], box_pt: Box) -> list[dict[str, Any]]:
    left, top, width, height = box_pt
    return [
        figure
        for figure in figures
        if left <= figure["centre"][0] <= left + width and top <= figure["centre"][1] <= top + height
    ]


def _clean(text: str) -> str:
    return " ".join(text.split()).strip(" :;,")


def _right_of(label: dict[str, Any], other: dict[str, Any]) -> float | None:
    size = max(label["height"], other["height"], 1.0)
    if abs(other["centre"][1] - label["centre"][1]) > LINE_TOLERANCE * size:
        return None
    gap = other["box"][0] - label["box"][2]
    return gap if -0.5 * size <= gap <= RIGHT_REACH_HEIGHTS * size else None


def _below(label: dict[str, Any], other: dict[str, Any]) -> float | None:
    size = max(label["height"], other["height"], 1.0)
    drop = other["box"][1] - label["box"][3]
    if not -0.3 * size <= drop <= BELOW_REACH_HEIGHTS * size:
        return None
    overlaps = other["box"][0] <= label["box"][2] + size and other["box"][2] >= label["box"][0] - size
    return drop if overlaps else None


def _neighbours(label: dict[str, Any], figures: Sequence[dict[str, Any]]) -> tuple[list[str], list[str]]:
    beside = sorted(
        ((gap, figure) for figure in figures if figure is not label and (gap := _right_of(label, figure)) is not None),
        key=lambda pair: pair[0],
    )
    under = sorted(
        ((drop, figure) for figure in figures if figure is not label and (drop := _below(label, figure)) is not None),
        key=lambda pair: pair[0],
    )
    return (
        [_clean(figure["text"]) for _, figure in beside[:NEIGHBOURS_TRIED]],
        [_clean(figure["text"]) for _, figure in under[:NEIGHBOURS_TRIED]],
    )


def _labels(figures: Sequence[dict[str, Any]], label: re.Pattern[str]) -> Iterator[tuple[dict[str, Any], str]]:
    for figure in figures:
        text = _clean(figure["text"])
        found = label.search(text)
        if found is not None:
            yield figure, _clean(text[found.end() :])


def _first(candidates: Iterable[str], accept: Callable[[str], str | None]) -> str | None:
    return next((value for candidate in candidates if (value := accept(candidate))), None)


def _labelled(
    figures: Sequence[dict[str, Any]], label: re.Pattern[str], accept: Callable[[str], str | None]
) -> str | None:
    for figure, rest in _labels(figures, label):
        beside, under = _neighbours(figure, figures)
        value = accept(rest) if rest else _first([*beside, *under], accept)
        if value:
            return value
    return None


def _number(text: str) -> str | None:
    token = text.split(" ", maxsplit=1)[0] if " " in text and not re.search(r"\d", text.split(" ", 1)[1]) else text
    token = token.strip()
    if len(token) > MAX_NUMBER_CHARS or not _NUMBER_VALUE.match(token) or not re.search(r"\d", token):
        return None
    return token


def _index(text: str) -> str | None:
    token = text.split(" ", maxsplit=1)[0]
    if not _INDEX_VALUE.match(token):
        return None
    return normalise_revision(token.upper() if token.isalpha() else token)


def _in_column(label: dict[str, Any], figure: dict[str, Any]) -> bool:
    size = max(label["height"], 1.0)
    drop = figure["box"][1] - label["box"][3]
    overlaps = figure["box"][0] <= label["box"][2] + size and figure["box"][2] >= label["box"][0] - size
    return figure is not label and -0.3 * size <= drop <= COLUMN_REACH_HEIGHTS * size and overlaps


def _column_under(label: dict[str, Any], figures: Sequence[dict[str, Any]]) -> list[str]:
    values = (_index(_clean(figure["text"])) for figure in figures if _in_column(label, figure))
    return [value for value in values if value]


def _latest(values: Sequence[str]) -> str | None:
    ranks = [revision_rank(value) for value in values]
    known = [(rank, value) for rank, value in zip(ranks, values, strict=True) if rank is not None]
    if len(known) != len(values) or len({rank[0] for rank, _ in known}) != 1:
        return None
    return max(known, key=lambda pair: pair[0][1])[1]


def _index_near(label: dict[str, Any], figures: Sequence[dict[str, Any]]) -> str | None:
    column = _column_under(label, figures)
    if len(column) > 1:
        return _latest(column)
    beside = _first(_neighbours(label, figures)[0], _index)
    return beside or (column[0] if column else None)


def _revision_index(figures: Sequence[dict[str, Any]]) -> str | None:
    for figure, rest in _labels(figures, _INDEX_LABEL):
        value = _index(rest) if rest else _index_near(figure, figures)
        if value:
            return value
    return None


def _scales(text: str) -> list[str]:
    return [re.sub(r"\s+", "", match.group(0)) for match in _SCALE.finditer(text)]


def _scale_value(text: str) -> str | None:
    found = list(dict.fromkeys(_scales(text)))
    return ", ".join(found) if found else None


def _scale(figures: Sequence[dict[str, Any]]) -> str | None:
    labelled = _labelled(figures, _SCALE_LABEL, _scale_value)
    if labelled:
        return labelled
    found = list(dict.fromkeys(scale for figure in figures for scale in _scales(figure["text"])))
    return found[0] if len(found) == 1 else None


def _numbered_storeys(text: str) -> set[str]:
    found = set()
    for match in _STOREY_NUMBERED.finditer(text):
        number = int(match.group(1)) if match.group(1) else _ORDINAL_WORDS.index(match.group(2).casefold()) + 1
        level = "lower" if match.group(3).casefold() in _LOWER_LEVELS else "upper"
        found.add(f"{level}_{number}" if number else "ground")
    return found


def _named_storeys(text: str) -> set[str]:
    words = (match.group(1).casefold() for match in _STOREY_WORD.finditer(_STOREY_NUMBERED.sub(" ", text)))
    return {next(code for code, names in _STOREY_WORDS.items() if word in names) for word in words}


def storey_in(texts: Iterable[str]) -> str | None:
    numbered: set[str] = set()
    named: set[str] = set()
    for text in texts:
        numbered |= _numbered_storeys(text)
        named |= _named_storeys(text)
    if any(code.startswith("upper_") for code in numbered):
        named.discard("upper")
    found = numbered | named
    return found.pop() if len(found) == 1 else None


def floor_plan_lines(page_text: str) -> list[str]:
    return [line for line in page_text.splitlines() if _FLOOR_PLAN_LINE.search(line)]


def read_title_block(figures: Sequence[dict[str, Any]], box_pt: Box) -> TitleBlockText:
    inside = _inside(figures, box_pt)
    if not inside:
        return TitleBlockText()
    lines = tuple(_clean(figure["text"]) for figure in inside if _clean(figure["text"]))
    return TitleBlockText(
        drawing_number=_labelled(inside, _NUMBER_LABEL, _number),
        revision_index=_revision_index(inside),
        scale=_scale(inside),
        storey=storey_in(lines),
        lines=lines,
    )


@dataclass(frozen=True)
class SheetText:
    figures: tuple[dict[str, Any], ...]
    width_pt: float
    height_pt: float

    def box_pt(self, box: Box, *, pad: bool = True) -> Box:
        if pad:
            return padded_box_pt(box, self.width_pt, self.height_pt)
        left, top, right, bottom = box
        return (
            left * self.width_pt,
            top * self.height_pt,
            (right - left) * self.width_pt,
            (bottom - top) * self.height_pt,
        )

    def inside(self, box: Box, *, pad: bool = True) -> list[dict[str, Any]]:
        return _inside(self.figures, self.box_pt(box, pad=pad))


def read_sheet_text(source: str | bytes, page_number: int) -> SheetText:
    sheet = read_characters(source, page_number)
    page = sheet["page"]
    return SheetText(tuple(group_figures(sheet["characters"])), page["width_pt"], page["height_pt"])


def _field_text(figures: Sequence[dict[str, Any]]) -> str:
    ordered = sorted(figures, key=lambda figure: (round(figure["centre"][1] / 4.0), figure["centre"][0]))
    return " ".join(_clean(figure["text"]) for figure in ordered)


def _after_label(text: str, label: re.Pattern[str]) -> str:
    found = label.search(text)
    return _clean(text[found.end() :]) if found else text


def number_in_field(figures: Sequence[dict[str, Any]]) -> str | None:
    values = {value for figure in figures if (value := _number(_after_label(_clean(figure["text"]), _NUMBER_LABEL)))}
    return values.pop() if len(values) == 1 else None


def index_in_field(figures: Sequence[dict[str, Any]]) -> str | None:
    values = [value for figure in figures if (value := _index(_after_label(_clean(figure["text"]), _INDEX_LABEL)))]
    if len(set(values)) == 1:
        return values[0]
    return _latest(values) if values else None


def scale_in_field(figures: Sequence[dict[str, Any]]) -> str | None:
    return _scale_value(_field_text(figures))


_NOT_A_NUMBER = re.compile(r"^\d{1,2}[./]\d{1,2}[./]\d{2,4}$|^\d{4}-\d{2}-\d{2}$|^1:\d+")


def _shaped_number(token: str) -> str | None:
    value = _number(token)
    if not value or _NOT_A_NUMBER.match(value) or not re.search(r"[A-Za-zÄÖÜäöü._/\-]", value):
        return None
    return value


def number_candidates(figures: Sequence[dict[str, Any]], limit: int) -> list[str]:
    tallest = sorted(figures, key=lambda item: -item["height"])
    tokens = (token for figure in tallest for token in _clean(figure["text"]).split(" "))
    found = dict.fromkeys(value for token in tokens if (value := _shaped_number(token)))
    return list(found)[:limit]


def read_title_block_of_page(source: str | bytes, page_number: int, box: Box) -> TitleBlockText:
    sheet = read_sheet_text(source, page_number)
    return read_title_block(sheet.figures, sheet.box_pt(box))
