from __future__ import annotations

import csv
import io
import re
from collections.abc import Sequence
from dataclasses import asdict
from dataclasses import dataclass
from typing import Any

from agent.drawings import room_match
from agent.drawings import room_schedule
from agent.drawings.room_areas import with_measured_areas
from agent.drawings.room_schedule import RawTable
from agent.drawings.room_schedule import ScheduleReading
from agent.drawings.room_stamps import PlanRoom
from agent.drawings.room_stamps import plan_rooms
from agent.knowledge.revision_geometry import read_page

MAX_PLAN_PAGES = 60
MAX_SCHEDULE_PAGES = 20
MAX_SHEET_COLUMNS = 60
MAX_SHEET_ROWS = 5000
SPREADSHEETS = (".xlsx", ".xlsm")
TEXT_TABLES = (".csv", ".tsv", ".txt")
_DECIMALS = re.compile(r"\.(0+)")


@dataclass(frozen=True)
class PlanFile:
    source: str
    data: bytes
    pages: tuple[int, ...] | None = None


@dataclass(frozen=True)
class ScheduleFile:
    source: str
    file_name: str
    data: bytes


def _unread(source: str, reason: str, page: int | None = None) -> dict[str, Any]:
    return {"source": source, "page": page, "reason": reason}


def page_count(pdf: bytes) -> int:
    import pypdfium2 as pdfium

    document = pdfium.PdfDocument(pdf)
    try:
        return len(document)
    finally:
        document.close()


def _pages_of(plan: PlanFile, budget: int) -> tuple[list[int], list[dict[str, Any]]]:
    count = page_count(plan.data)
    wanted = list(dict.fromkeys(plan.pages)) if plan.pages else list(range(1, count + 1))
    unread = [_unread(plan.source, "page_missing", page) for page in wanted if page > count]
    present = [page for page in wanted if page <= count]
    if len(present) > budget:
        unread += [_unread(plan.source, "pages_capped", page) for page in present[budget:]]
    return present[:budget], unread


def _rooms_on(plan: PlanFile, page: int) -> tuple[list[PlanRoom], list[dict[str, Any]]]:
    try:
        sheet = read_page(plan.data, page)
    except Exception:  # noqa: BLE001 - a page the reader cannot open is named, never dropped
        return [], [_unread(plan.source, "unreadable", page)]
    if sheet.scan:
        return [], [_unread(plan.source, "scan", page)]
    rooms = with_measured_areas(sheet, plan_rooms(sheet, page, plan.source), page)
    if not rooms:
        return rooms, [_unread(plan.source, "no_stamps", page)]
    if not any(room.area is not None for room in rooms):
        return rooms, [_unread(plan.source, "no_printed_areas", page)]
    return rooms, []


def read_plans(plans: Sequence[PlanFile]) -> tuple[list[PlanRoom], list[dict[str, Any]]]:
    rooms: list[PlanRoom] = []
    unread: list[dict[str, Any]] = []
    budget = MAX_PLAN_PAGES
    for plan in plans:
        try:
            pages, skipped = _pages_of(plan, budget)
        except Exception:  # noqa: BLE001 - a file the reader cannot open is named, never dropped
            unread.append(_unread(plan.source, "unreadable"))
            continue
        budget -= len(pages)
        unread += skipped
        for page in pages:
            found, missed = _rooms_on(plan, page)
            rooms += found
            unread += missed
    return rooms, unread


def _number_cell(value: Any, number_format: str | None) -> str:
    places = _DECIMALS.search(number_format or "") if isinstance(value, float) else None
    if places:
        return f"{value:.{min(len(places.group(1)), 4)}f}"
    if isinstance(value, float) and value.is_integer():
        return str(int(value))
    return "" if value is None else str(value).strip()


def _sheet_rows(sheet: Any) -> tuple[tuple[int, tuple[str, ...]], ...]:
    rows = []
    for number, row in enumerate(sheet.iter_rows(max_row=MAX_SHEET_ROWS, max_col=MAX_SHEET_COLUMNS), start=1):
        cells = tuple(_number_cell(cell.value, getattr(cell, "number_format", None)) for cell in row)
        if any(cells):
            rows.append((number, cells))
    return tuple(rows)


def spreadsheet_tables(data: bytes) -> list[RawTable]:
    from openpyxl import load_workbook

    workbook = load_workbook(io.BytesIO(data), read_only=True, data_only=True)
    try:
        sheets = [sheet for sheet in workbook.worksheets if getattr(sheet, "sheet_state", "visible") == "visible"]
        named = len(sheets) > 1
        return [RawTable(sheet=sheet.title if named else None, rows=_sheet_rows(sheet)) for sheet in sheets]
    finally:
        workbook.close()


def _decoded(data: bytes) -> str:
    try:
        return data.decode("utf-8-sig")
    except UnicodeDecodeError:
        return data.decode("cp1252", errors="replace")


def _delimiter(text: str) -> str:
    lines = [line for line in text.splitlines()[:10] if line.strip()]
    return next((mark for mark in (";", "\t", ",") if lines and all(mark in line for line in lines)), ",")


def text_table(data: bytes) -> RawTable:
    text = _decoded(data)
    rows = [
        (number, tuple(cell.strip() for cell in cells))
        for number, cells in enumerate(csv.reader(io.StringIO(text), delimiter=_delimiter(text)), start=1)
        if any(cell.strip() for cell in cells)
    ]
    return RawTable(sheet=None, rows=tuple(rows[:MAX_SHEET_ROWS]))


def pdf_tables(data: bytes, source: str) -> tuple[list[RawTable], list[dict[str, Any]]]:
    tables: list[RawTable] = []
    unread: list[dict[str, Any]] = []
    titles = None
    count = page_count(data)
    for page in range(1, min(count, MAX_SCHEDULE_PAGES) + 1):
        sheet = read_page(data, page)
        table, titles = (None, titles) if sheet.scan else room_schedule.page_table(sheet, page, titles)
        if table is None:
            unread.append(_unread(source, "scan" if sheet.scan else "no_header", page))
        else:
            tables.append(table)
    unread += [_unread(source, "pages_capped", page) for page in range(MAX_SCHEDULE_PAGES + 1, count + 1)]
    return tables, unread


def _schedule_tables(schedule: ScheduleFile) -> tuple[list[RawTable], list[dict[str, Any]]]:
    name = schedule.file_name.lower()
    if name.endswith(SPREADSHEETS):
        return spreadsheet_tables(schedule.data), []
    if name.endswith(TEXT_TABLES):
        return [text_table(schedule.data)], []
    if name.endswith(".pdf"):
        return pdf_tables(schedule.data, schedule.source)
    return [], [_unread(schedule.source, "unsupported")]


def read_schedule_file(schedule: ScheduleFile) -> tuple[ScheduleReading | None, list[dict[str, Any]]]:
    try:
        tables, unread = _schedule_tables(schedule)
    except Exception:  # noqa: BLE001 - a list the reader cannot open is said, never an empty result
        return None, [_unread(schedule.source, "unreadable")]
    reading = room_schedule.read_schedule(tables)
    if reading is None and tables:
        unread.append(_unread(schedule.source, "no_header"))
    return reading, unread


def _room(room: PlanRoom) -> dict[str, Any]:
    plain = asdict(room)
    plain["box"] = list(room.box)
    plain["lines"] = list(room.lines)
    return plain


def _pair(pair: room_match.Pair) -> dict[str, Any]:
    return {
        "status": pair.status,
        "matched_by": pair.matched_by,
        "checks": dict(pair.checks),
        "area_difference": pair.area_difference,
        "plan": _room(pair.room),
        "row": asdict(pair.row),
    }


def _counts(matching: room_match.Matching) -> dict[str, int]:
    statuses = [pair.status for pair in matching.pairs]
    return {
        "matches": statuses.count("matches"),
        "differs": statuses.count("differs"),
        "undecided": statuses.count("undecided") + len(matching.ambiguous),
        "only_in_plan": len(matching.only_in_plan),
        "only_in_schedule": len(matching.only_in_schedule),
    }


def result(matching: room_match.Matching, reading: ScheduleReading | None, unread: list[dict[str, Any]]) -> dict:
    return {
        "tolerance": {"share": room_match.AREA_TOLERANCE_SHARE, "floor_m2": room_match.AREA_TOLERANCE_FLOOR_M2},
        "columns": dict(reading.titles) if reading else {},
        "ignored_columns": list(reading.ignored) if reading else [],
        "schedule_rows": len(reading.rows) if reading else 0,
        "counts": _counts(matching),
        "rooms": [_pair(pair) for pair in matching.pairs],
        "only_in_plan": [_room(room) for room in matching.only_in_plan],
        "only_in_schedule": [asdict(row) for row in matching.only_in_schedule],
        "ambiguous": [
            {
                "number": item.number,
                "plan": [_room(room) for room in item.rooms],
                "rows": [asdict(row) for row in item.rows],
            }
            for item in matching.ambiguous
        ],
        "unread": unread,
    }


def compare_files(plans: Sequence[PlanFile], schedule: ScheduleFile) -> dict[str, Any]:
    rooms, plan_unread = read_plans(plans)
    reading, schedule_unread = read_schedule_file(schedule)
    matching = room_match.match_rooms(rooms, reading.rows) if reading else room_match.Matching()
    return result(matching, reading, plan_unread + schedule_unread)
