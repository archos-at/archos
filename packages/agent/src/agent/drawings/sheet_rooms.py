"""Every room of a page: read once from its walls (`page_rooms`), and said as the list the agent and the person get."""

from __future__ import annotations

from agent.drawings import page_rooms
from agent.drawings import sheet_reading
from agent.drawings import sheet_room
from agent.drawings.rooms_found import ASSUMED
from agent.drawings.rooms_found import MAX_ROOMS
from agent.drawings.rooms_found import NOT_CLOSED_REMEDY
from agent.drawings.rooms_found import FoundRoom
from agent.drawings.rooms_found import GeometryScale
from agent.drawings.rooms_found import RoomsFound
from agent.drawings.rooms_found import geometry_scales
from agent.drawings.sheet_answers import CONFIRM_THE_SCALE
from agent.drawings.sheet_answers import Measurement
from agent.drawings.sheet_answers import NoNumber
from agent.drawings.sheet_answers import render
from agent.drawings.sheet_measure import Request
from agent.drawings.sheet_room import MAX_OPENING_M
from agent.drawings.sheet_scale import display_ratio
from agent.drawings.sheet_types import Sheet
from agent.drawings.sheet_types import inert
from agent.drawings.wall_types import MAX_OPENING

__all__ = [
    "ASSUMED",
    "MAX_ROOMS",
    "FoundRoom",
    "GeometryScale",
    "RoomsFound",
    "detect_rooms",
    "geometry_line",
    "geometry_scales",
    "render_rooms",
]


def detect_rooms(sheet: Sheet, request: Request) -> RoomsFound | NoNumber:
    return page_rooms.read_rooms(sheet, request)


def geometry_line(found: RoomsFound) -> str:
    scales = "; ".join(f"1:{display_ratio(scale.metres_per_point):.4g} ({scale.basis})" for scale in found.geometry)
    outlined = [room for room in found.rooms if room.outlined]
    if outlined and all(room.method == "weights" for room in outlined):
        return f"Outlines from the heaviest lines closing rooms, doors up to {MAX_OPENING_M:g} m closed, at {scales}."
    return (
        "Outlines on the faces of the walls, each wall read as two parallel lines and each door or window up to "
        f"{MAX_OPENING:g} m closed along the wall's line, at {scales}."
    )


MAX_ROOMS_LISTED = 40
MAX_OUTLINE_POINTS_LISTED = 16


def _square_metres(value: float) -> str:
    return f"{value:.3f} m²"


def _named(room: FoundRoom) -> str:
    if room.name:
        label = f" (labelled {inert(room.label)})" if room.label and room.label != room.name else ""
        return f"{inert(room.name)}{label}"
    if room.stamp and room.stamp.lines:
        return " / ".join(inert(line) for line in room.stamp.lines)
    if room.use:
        return f"unlabelled, looks like: {sheet_reading.USES[room.use]}"
    return "no stamp"


def _printed(room: FoundRoom) -> str:
    if room.stamp is None or room.stamp.area_text is None:
        return ""
    answer = room.answer
    agrees = answer.printed.agrees if isinstance(answer, Measurement) and answer.printed is not None else None
    said = {True: "agrees", False: "DISAGREES", None: "not compared"}[agrees]
    return f"; its stamp prints {inert(room.stamp.area_text)} ({said})"


def _outline(room: FoundRoom) -> str:
    if len(room.points) > MAX_OUTLINE_POINTS_LISTED:
        return f" Outline: {len(room.points)} corners; 'room' at the point inside returns them."
    return " Outline: " + " -> ".join(f"[{x:.5f}, {y:.5f}]" for x, y in room.points) + "."


def _room_line(number: int, room: FoundRoom) -> str:
    answer = room.answer
    where = f" Point inside: [{room.label_at[0]:.5f}, {room.label_at[1]:.5f}].{_outline(room) if room.points else ''}"
    if room.alternative:
        where += " Its outline is in doubt: the walls and the line weights read it differently."
    if not room.outlined:
        return f"  {number}. {_named(room)}: seen on the sheet, area not measured ({answer.reason}).{where}"
    if isinstance(answer, NoNumber):
        return f"  {number}. {_named(room)}: no number ({answer.reason}){_printed(room)}.{where}"
    low, high = answer.interval
    said = (
        f"{_square_metres(answer.value)} (interval {_square_metres(low)} to {_square_metres(high)}), "
        f"{answer.provenance} at 1:{answer.scale.ratio:.4g}"
    )
    return f"  {number}. {_named(room)}: {said}{_printed(room)}.{where}"


def _total_lines(found: RoomsFound) -> list[str]:
    rooms = [room for room in found.rooms if room.outlined]
    measured = [room.answer for room in rooms if isinstance(room.answer, Measurement)]
    lines = []
    if not measured:
        lines.append(f"No area is stated: {CONFIRM_THE_SCALE}.")
    else:
        total = sum(answer.value for answer in measured)
        low, high = sum(answer.interval[0] for answer in measured), sum(answer.interval[1] for answer in measured)
        estimated = any(answer.provenance == "vector_estimated" for answer in measured)
        lines.append(
            f"Total of the {len(measured)} measured room(s): {_square_metres(total)} (interval {_square_metres(low)} "
            f"to {_square_metres(high)})"
            + (", at an ESTIMATED scale: state it with that caveat." if estimated else ".")
        )
    left = len(rooms) - len(measured)
    if measured and left:
        lines.append(f"{left} room(s) without a number are not in the total.")
    unmeasured = len(found.rooms) - len(rooms)
    if unmeasured:
        lines.append(
            f"{unmeasured} room(s) seen on the sheet have no outline in the linework and are not in the total; "
            f"remedy: {NOT_CLOSED_REMEDY}."
        )
    return lines


def render_rooms(found: RoomsFound | NoNumber) -> str:
    if isinstance(found, NoNumber):
        return render(found)
    head = f"rooms_detected: {len(found.rooms)} room(s) on page {found.page}, {len(found.measured)} with an area."
    lines = [head, geometry_line(found), _reading_line(found)]
    if not found.rooms:
        return "\n".join([*lines, f"No closed room was found. Remedy: {sheet_room.NO_ROOM_REMEDY}."])
    shown = found.rooms[:MAX_ROOMS_LISTED]
    capped = f" (the first {len(shown)} of {len(found.rooms)})" if len(shown) < len(found.rooms) else ""
    lines.append(f"Rooms, top to bottom{capped}:")
    lines.extend(_room_line(number, room) for number, room in enumerate(shown, start=1))
    lines.extend(_total_lines(found))
    if found.capped:
        lines.append(f"The page holds more than {MAX_ROOMS} rooms; only the first {MAX_ROOMS} were measured.")
    lines.append(
        "Each outline runs on the faces of its walls as drawn; no rule for what counts as floor area is applied. "
        "Wall fills, hatches, door swings, cubicles, the sheet frame and the title block are left out."
    )
    return "\n".join(lines)


def _reading_line(found: RoomsFound) -> str:
    if found.read:
        return (
            "Which texts label rooms, and what a legend on the sheet says they mean, was read from the whole page by "
            "the decision model: every name is printed on the sheet, every area comes from the linework."
        )
    return "The page was not read by the decision model: rooms are the closed outlines of the linework."
