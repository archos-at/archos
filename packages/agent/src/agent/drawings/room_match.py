from __future__ import annotations

import re
from collections import defaultdict
from collections.abc import Callable
from collections.abc import Hashable
from collections.abc import Sequence
from dataclasses import dataclass
from dataclasses import field
from typing import Literal

from agent.drawings.room_schedule import ScheduleRow
from agent.drawings.room_schedule import fold
from agent.drawings.room_stamps import MeasuredArea
from agent.drawings.room_stamps import PlanRoom
from agent.drawings.room_words import ROOM_NAME_ABBREVIATIONS
from agent.drawings.room_words import any_of

Check = Literal["matches", "differs", "undecided", "not_compared"]
Status = Literal["matches", "differs", "undecided"]
MatchedBy = Literal["number", "name"]

AREA_TOLERANCE_SHARE = 0.005
AREA_TOLERANCE_FLOOR_M2 = 0.05
SHORTEST_PREFIX = 3

_PARTS = re.compile(r"\d+|[A-Z]+")
_ROOM_PREFIX = re.compile(rf"^(?:{any_of('room_prefix')})\s*", re.IGNORECASE)


@dataclass(frozen=True)
class Pair:
    room: PlanRoom
    row: ScheduleRow
    matched_by: MatchedBy
    checks: dict[str, Check]
    status: Status
    area_difference: float | None


@dataclass(frozen=True)
class Ambiguous:
    number: str
    rooms: tuple[PlanRoom, ...]
    rows: tuple[ScheduleRow, ...]


@dataclass
class Matching:
    pairs: list[Pair] = field(default_factory=list)
    only_in_plan: list[PlanRoom] = field(default_factory=list)
    only_in_schedule: list[ScheduleRow] = field(default_factory=list)
    ambiguous: list[Ambiguous] = field(default_factory=list)


def number_key(text: str | None) -> tuple[str, ...] | None:
    if not text:
        return None
    parts = _PARTS.findall(_ROOM_PREFIX.sub("", text.strip()).upper())
    return tuple(str(int(part)) if part.isdigit() else part for part in parts) or None


def compact_key(text: str | None) -> str | None:
    if not text:
        return None
    return "".join(_PARTS.findall(_ROOM_PREFIX.sub("", text.strip()).upper())) or None


def _words(text: str) -> list[tuple[str, bool]]:
    pieces = re.findall(r"[^\W_]+\.?", text.lower().replace("ß", "ss"))
    return [(fold(piece), piece.endswith(".")) for piece in pieces if fold(piece)]


def _same_word(first: tuple[str, bool], second: tuple[str, bool], position: int) -> bool:
    (one, one_dot), (two, two_dot) = sorted((first, second), key=lambda word: len(word[0]))
    if one == two or two.startswith(ROOM_NAME_ABBREVIATIONS.get(one, "\0")):
        return True
    if not two.startswith(one):
        return False
    return one_dot or len(one) >= SHORTEST_PREFIX or position > 0


def same_text(first: str | None, second: str | None) -> bool:
    if not first or not second:
        return False
    one, two = _words(first), _words(second)
    if "".join(word for word, _ in one) == "".join(word for word, _ in two):
        return True
    return len(one) == len(two) and all(
        _same_word(a, b, position) for position, (a, b) in enumerate(zip(one, two, strict=True))
    )


def area_tolerance(schedule_area: float) -> float:
    return max(AREA_TOLERANCE_FLOOR_M2, AREA_TOLERANCE_SHARE * abs(schedule_area))


def _measured_check(measured: MeasuredArea, schedule_area: float) -> tuple[Check, float | None]:
    difference = round(measured.value - schedule_area, 3)
    tolerance = area_tolerance(schedule_area)
    held = measured.low - tolerance <= schedule_area <= measured.high + tolerance
    if measured.provenance != "vector_verified":
        return "undecided", difference
    return ("matches" if held else "differs"), difference


def _area_check(room: PlanRoom, row: ScheduleRow) -> tuple[Check, float | None]:
    if room.area is None and room.measured is not None and row.area is not None:
        return _measured_check(room.measured, row.area)
    if room.area is None or row.area is None:
        return "undecided", None
    difference = round(room.area - row.area, 3)
    within = abs(difference) <= area_tolerance(row.area) + 1e-9
    return ("matches" if within else "differs"), difference


def _text_check(first: str | None, second: str | None) -> Check:
    if not first or not second:
        return "not_compared"
    return "matches" if same_text(first, second) else "differs"


def compare_pair(room: PlanRoom, row: ScheduleRow, matched_by: MatchedBy) -> Pair:
    area, difference = _area_check(room, row)
    number: Check = "matches" if matched_by == "number" else "not_compared"
    if matched_by == "name" and room.number and row.number:
        number = "matches" if number_key(room.number) == number_key(row.number) else "differs"
    checks: dict[str, Check] = {
        "number": number,
        "name": _text_check(room.name, row.name),
        "area": area,
        "finish": _text_check(room.finish, row.finish),
    }
    status: Status = "differs" if "differs" in checks.values() else "undecided" if area == "undecided" else "matches"
    return Pair(room, row, matched_by, checks, status, difference)


def _grouped[T](items: Sequence[T], key: Callable[[T], Hashable | None]) -> dict[Hashable, list[T]]:
    groups: dict[Hashable, list[T]] = defaultdict(list)
    for item in items:
        value = key(item)
        if value is not None:
            groups[value].append(item)
    return groups


def _prefer_stamped(rooms: list[PlanRoom]) -> list[PlanRoom]:
    stamped = [room for room in rooms if room.area is not None]
    return stamped if len(rooms) > 1 and stamped else rooms


def _pair_by(
    rooms: list[PlanRoom],
    rows: list[ScheduleRow],
    room_key: Callable[[PlanRoom], Hashable | None],
    row_key: Callable[[ScheduleRow], Hashable | None],
    matching: Matching,
    matched_by: MatchedBy,
) -> tuple[list[PlanRoom], list[ScheduleRow]]:
    by_room, by_row = _grouped(rooms, room_key), _grouped(rows, row_key)
    taken_rooms: set[int] = set()
    taken_rows: set[int] = set()
    for key in by_room.keys() & by_row.keys():
        found, listed = _prefer_stamped(by_room[key]), by_row[key]
        if len(found) == 1 and len(listed) == 1:
            matching.pairs.append(compare_pair(found[0], listed[0], matched_by))
        elif matched_by == "number":
            matching.ambiguous.append(Ambiguous(listed[0].number or found[0].number or "", tuple(found), tuple(listed)))
        else:
            continue
        taken_rooms.update(id(room) for room in found)
        taken_rows.update(id(row) for row in listed)
    return [room for room in rooms if id(room) not in taken_rooms], [row for row in rows if id(row) not in taken_rows]


def _name_key(text: str | None) -> str | None:
    return "".join(word for word, _ in _words(text)) if text else None


def match_rooms(rooms: Sequence[PlanRoom], rows: Sequence[ScheduleRow]) -> Matching:
    matching = Matching()
    left, waiting = _pair_by(
        list(rooms),
        list(rows),
        lambda room: number_key(room.number),
        lambda row: number_key(row.number),
        matching,
        "number",
    )
    left, waiting = _pair_by(
        left, waiting, lambda room: compact_key(room.number), lambda row: compact_key(row.number), matching, "number"
    )
    stamped = [room for room in left if room.area is not None]
    left, waiting = _pair_by(
        stamped, waiting, lambda room: _name_key(room.name), lambda row: _name_key(row.name), matching, "name"
    )
    matching.only_in_plan = left
    matching.only_in_schedule = waiting
    order = {id(row): index for index, row in enumerate(rows)}
    matching.pairs.sort(key=lambda pair: order[id(pair.row)])
    return matching
