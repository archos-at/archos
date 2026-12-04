from __future__ import annotations

import re
from collections.abc import Sequence
from dataclasses import dataclass

from agent.drawings import sheet_figures
from agent.drawings.room_words import any_of
from agent.drawings.sheet_types import Figure
from agent.drawings.sheet_types import Sheet
from agent.drawings.sheet_types import inert

MAX_LINES = 8
MAX_TEXT = 80

_AREA = re.compile(r"(?<![\d.,])(\d{1,5}(?:[.,]\d{1,3})?)\s?(?:m²|m2|qm)\b", re.IGNORECASE)
_FINISH_LABEL = re.compile(rf"^(?:{any_of('stamp_finish_label')})\s*[:=.]?\s+(?P<value>.+)$", re.IGNORECASE)
_FINISH_CODE = re.compile(r"^FB\s?-?\d{1,3}[a-z]?$", re.IGNORECASE)
_FINISH_WORDS = re.compile(rf"^(?:{any_of('stamp_finish_material')})\b", re.IGNORECASE)
_OTHER = re.compile(rf"^(?:{any_of('stamp_measure_label')})\s*[:=.]?\s*[\d+\-±−]", re.IGNORECASE)
_LEVEL = re.compile(r"^[+\-±−]\s?\d{1,4}[.,]\d{1,3}")
_PREFIX = rf"(?:(?:{any_of('room_prefix')})\s*)?"
_TOKEN = r"[A-Z]{0,3}[.\-/]?\d{1,4}(?:[.\-/]\d{1,3}){0,2}[a-z]?"
_NUMBER_ONLY = re.compile(rf"^{_PREFIX}(?P<number>{_TOKEN})$", re.IGNORECASE)
_NUMBER_FIRST = re.compile(rf"^{_PREFIX}(?P<number>{_TOKEN})\s+(?P<name>.*[^\W\d_].*)$", re.IGNORECASE)
_NUMBER_LAST = re.compile(
    r"^(?P<name>.*[^\W\d_].*?)\s+(?P<number>[A-Z]{0,3}\d{1,4}[.\-/]\d{1,3}(?:[.\-/]\d{1,3})?[a-z]?)$",
    re.IGNORECASE,
)


@dataclass(frozen=True)
class MeasuredArea:
    value: float
    low: float
    high: float
    provenance: str
    scale_ratio: float | None


@dataclass(frozen=True)
class PlanRoom:
    number: str | None
    name: str | None
    area: float | None
    area_text: str | None
    finish: str | None
    page: int
    box: tuple[float, float, float, float]
    lines: tuple[str, ...]
    source: str = ""
    measured: MeasuredArea | None = None


@dataclass
class _Parts:
    number: str | None = None
    name: str | None = None
    area: float | None = None
    area_text: str | None = None
    finish: str | None = None


def decimal(text: str) -> float | None:
    cleaned = text.strip().replace(" ", "")
    if "," in cleaned:
        cleaned = cleaned.replace(".", "").replace(",", ".")
    try:
        return float(cleaned)
    except ValueError:
        return None


def _area(line: str, parts: _Parts) -> bool:
    found = _AREA.search(line)
    if found is None:
        return False
    if parts.area is None:
        parts.area, parts.area_text = decimal(found.group(1)), found.group(0)
    return True


def _finish(line: str, parts: _Parts) -> bool:
    labelled = _FINISH_LABEL.match(line)
    value = (
        labelled.group("value") if labelled else line if _FINISH_CODE.match(line) or _FINISH_WORDS.match(line) else None
    )
    if value is None:
        return False
    parts.finish = parts.finish or value.strip()
    return True


def _number_and_name(line: str, parts: _Parts) -> bool:
    for pattern in (_NUMBER_ONLY, _NUMBER_FIRST, _NUMBER_LAST):
        found = pattern.match(line)
        if found is None or parts.number is not None:
            continue
        parts.number = found.group("number")
        named = found.groupdict().get("name")
        if named and parts.name is None:
            parts.name = named.strip()
        return True
    return False


def _read_line(line: str, parts: _Parts) -> None:
    if _area(line, parts) or _OTHER.match(line) or _LEVEL.match(line) or _finish(line, parts):
        return
    if _number_and_name(line, parts):
        return
    if parts.name is None and any(char.isalpha() for char in line):
        parts.name = line


def read_stamp(lines: Sequence[str]) -> _Parts:
    parts = _Parts()
    for line in lines[:MAX_LINES]:
        _read_line(line, parts)
    return parts


def _union(figures: Sequence[Figure]) -> tuple[float, float, float, float]:
    return (
        min(figure.box[0] for figure in figures),
        min(figure.box[1] for figure in figures),
        max(figure.box[2] for figure in figures),
        max(figure.box[3] for figure in figures),
    )


def _room(sheet: Sheet, block: Sequence[int], page: int, source: str) -> PlanRoom | None:
    figures = [sheet.figures[index] for index in block]
    lines = tuple(inert(figure.text, MAX_TEXT) for figure in figures)
    parts = read_stamp(lines)
    if parts.area is None and (parts.number is None or parts.name is None):
        return None
    return PlanRoom(
        number=parts.number,
        name=parts.name,
        area=parts.area,
        area_text=parts.area_text,
        finish=parts.finish,
        page=page,
        box=sheet.share_box(_union(figures)),
        lines=lines[:MAX_LINES],
        source=source,
    )


def plan_rooms(sheet: Sheet, page: int, source: str = "") -> list[PlanRoom]:
    blocks = [block for block in sheet_figures.text_blocks(sheet.figures) if sheet.figures[block[0]].angle == 0]
    return [room for block in blocks if (room := _room(sheet, block, page, source)) is not None]
