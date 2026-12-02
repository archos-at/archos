from __future__ import annotations

import re
from collections.abc import Sequence
from dataclasses import dataclass
from dataclasses import field
from typing import Literal

from agent.drawings.room_stamps import decimal
from agent.drawings.room_words import PRINTED_ROOM_WORDS
from agent.drawings.room_words import any_of
from agent.drawings.room_words import words_pattern
from agent.drawings.sheet_types import Figure
from agent.drawings.sheet_types import Sheet
from agent.drawings.sheet_types import inert

Column = Literal["number", "name", "area", "finish"]
COLUMNS: tuple[Column, ...] = ("number", "name", "area", "finish")
HEADER_SEARCH_ROWS = 25
MAX_ROWS = 2000
MAX_CELL = 120

_FOLD = str.maketrans({"ä": "ae", "ö": "oe", "ü": "ue", "ß": "ss", "²": "2", "³": "3"})
_NOT_WORD = re.compile(r"[^a-z0-9]+")
_AREA_WORDS = words_pattern("header_area")
_FINISH_WORDS = words_pattern("header_finish")
_NUMBER_WORDS = words_pattern("header_number")
_NAME_WORDS = words_pattern("header_name")
_BARE_ROOM = set(PRINTED_ROOM_WORDS["header_bare_room"])
_PREFERRED_AREA = words_pattern("header_area_preferred")
_TOTAL = re.compile(rf"^(?:{any_of('total_row')})\b")
_NUMBER_CELL = re.compile(r"^[A-Za-z]{0,3}[.\-/ ]?\d{1,4}(?:[.\-/ ]\d{1,3}){0,2}[a-z]?$")


@dataclass(frozen=True)
class RawTable:
    sheet: str | None
    rows: tuple[tuple[int, tuple[str, ...]], ...]
    page: int | None = None


@dataclass(frozen=True)
class ScheduleRow:
    row: int
    sheet: str | None
    page: int | None
    number: str | None
    name: str | None
    area: float | None
    area_text: str | None
    finish: str | None


@dataclass
class Header:
    row: int
    cells: tuple[str, ...] = ()
    columns: dict[Column, int] = field(default_factory=dict)
    titles: dict[Column, str] = field(default_factory=dict)
    ignored: list[str] = field(default_factory=list)


@dataclass(frozen=True)
class ScheduleReading:
    rows: tuple[ScheduleRow, ...]
    titles: dict[Column, str]
    ignored: tuple[str, ...]
    sheets: tuple[str, ...]


def fold(text: str) -> str:
    return " ".join(_NOT_WORD.sub(" ", text.lower().translate(_FOLD)).split())


def _kind(title: str) -> Column | Literal["room"] | None:
    folded = fold(title)
    if not folded:
        return None
    if folded in _BARE_ROOM:
        return "room"
    for kind, pattern in (
        ("finish", _FINISH_WORDS),
        ("area", _AREA_WORDS),
        ("number", _NUMBER_WORDS),
        ("name", _NAME_WORDS),
    ):
        if pattern.search(folded):
            return kind
    return None


def _place_area(header: Header, index: int, title: str) -> None:
    current = header.columns.get("area")
    better = (
        current is not None
        and _PREFERRED_AREA.search(fold(title))
        and not _PREFERRED_AREA.search(fold(header.titles["area"]))
    )
    if current is None or better:
        if current is not None:
            header.ignored.append(header.titles["area"])
        header.columns["area"], header.titles["area"] = index, title
        return
    header.ignored.append(title)


def _header_of(number: int, cells: Sequence[str]) -> Header | None:
    header = Header(row=number, cells=tuple(fold(cell) for cell in cells))
    rooms: list[int] = []
    for index, title in enumerate(cells):
        kind = _kind(title)
        if kind == "room":
            rooms.append(index)
        elif kind == "area":
            _place_area(header, index, title)
        elif kind is not None and kind not in header.columns:
            header.columns[kind], header.titles[kind] = index, title
    for index in rooms:
        free = next((kind for kind in ("number", "name") if kind not in header.columns), None)
        if free is not None:
            header.columns[free], header.titles[free] = index, cells[index]
    has_key = "number" in header.columns or "name" in header.columns
    return header if has_key and len(header.columns) >= 2 else None


def find_header(table: RawTable) -> Header | None:
    for number, cells in table.rows[:HEADER_SEARCH_ROWS]:
        header = _header_of(number, cells)
        if header is not None:
            return header
    return None


def _cell(cells: Sequence[str], header: Header, kind: Column) -> str | None:
    index = header.columns.get(kind)
    if index is None or index >= len(cells):
        return None
    value = inert(cells[index], MAX_CELL)
    return value or None


def _row(number: int, cells: Sequence[str], header: Header, table: RawTable) -> ScheduleRow | None:
    room, name = _cell(cells, header, "number"), _cell(cells, header, "name")
    if room is None and name is None:
        return None
    if any(_TOTAL.match(fold(cell)) for cell in cells if cell) or tuple(fold(cell) for cell in cells) == header.cells:
        return None
    area_text = _cell(cells, header, "area")
    area = decimal(re.sub(r"\s?(?:m²|m2|qm)$", "", area_text, flags=re.IGNORECASE)) if area_text else None
    finish = _cell(cells, header, "finish")
    return ScheduleRow(number, table.sheet, table.page, room, name, area, area_text, finish)


def _swap_room_columns(header: Header, later: Sequence[tuple[int, Sequence[str]]]) -> None:
    index = header.columns.get("number")
    if index is None or fold(header.titles["number"]) not in _BARE_ROOM or "name" in header.columns:
        return
    values = [cells[index].strip() for _, cells in later if index < len(cells) and cells[index].strip()]
    if values and sum(bool(_NUMBER_CELL.match(value)) for value in values) < len(values) / 2:
        header.columns["name"], header.titles["name"] = header.columns.pop("number"), header.titles.pop("number")


def schedule_rows(table: RawTable, header: Header) -> list[ScheduleRow]:
    later = [(number, cells) for number, cells in table.rows if number > header.row][:MAX_ROWS]
    _swap_room_columns(header, later)
    return [row for number, cells in later if (row := _row(number, cells, header, table)) is not None]


def read_schedule(tables: Sequence[RawTable]) -> ScheduleReading | None:
    rows: list[ScheduleRow] = []
    titles: dict[Column, str] = {}
    ignored: list[str] = []
    sheets: list[str] = []
    for table in tables:
        header = find_header(table)
        if header is None:
            continue
        rows.extend(schedule_rows(table, header))
        titles = titles or dict(header.titles)
        ignored.extend(title for title in header.ignored if title not in ignored)
        sheets.extend([table.sheet] if table.sheet else [])
    if not titles:
        return None
    return ScheduleReading(tuple(rows), titles, tuple(ignored), tuple(sheets))


def _lines(figures: Sequence[Figure]) -> list[list[Figure]]:
    level = sorted((figure for figure in figures if figure.angle == 0), key=lambda figure: figure.centre[1])
    lines: list[list[Figure]] = []
    for figure in level:
        last = lines[-1] if lines else None
        if last and abs(figure.centre[1] - last[0].centre[1]) <= 0.6 * max(figure.height, last[0].height):
            last.append(figure)
        else:
            lines.append([figure])
    return [sorted(line, key=lambda figure: figure.box[0]) for line in lines]


def _overlap(figure: Figure, title: Figure) -> float:
    return min(figure.box[2], title.box[2]) - max(figure.box[0], title.box[0])


def _column_of(figure: Figure, titles: Sequence[Figure]) -> int:
    overlaps = [_overlap(figure, title) for title in titles]
    best = max(range(len(titles)), key=lambda index: overlaps[index])
    if overlaps[best] > 0:
        return best
    return min(range(len(titles)), key=lambda index: abs(figure.centre[0] - titles[index].centre[0]))


def _projected(line: Sequence[Figure], titles: Sequence[Figure]) -> tuple[str, ...]:
    cells = [""] * len(titles)
    for figure in line:
        index = _column_of(figure, titles)
        cells[index] = f"{cells[index]} {figure.text}".strip()
    return tuple(cells)


def _header_line(lines: Sequence[Sequence[Figure]]) -> int | None:
    for number, line in enumerate(lines[: HEADER_SEARCH_ROWS * 4]):
        if _header_of(0, [figure.text for figure in line]) is not None:
            return number
    return None


def page_table(
    sheet: Sheet, page: int, titles: Sequence[Figure] | None = None
) -> tuple[RawTable | None, Sequence[Figure] | None]:
    lines = _lines(sheet.figures)
    found = _header_line(lines)
    if found is not None:
        titles, lines = lines[found], lines[found + 1 :]
    if titles is None:
        return None, None
    rows = [(0, tuple(figure.text for figure in titles))]
    rows += [(later, _projected(row, titles)) for later, row in enumerate(lines, start=1)]
    return RawTable(sheet=None, rows=tuple(rows), page=page), titles
