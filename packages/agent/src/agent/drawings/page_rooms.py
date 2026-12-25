"""Every room of a page read once: the cells its walls leave, the faces its line weights draw, a referee between."""

from __future__ import annotations

from dataclasses import dataclass
from dataclasses import field
from dataclasses import replace

import numpy as np
import shapely
from shapely.geometry import Point as ShapelyPoint
from shapely.geometry import Polygon
from shapely.strtree import STRtree

from agent.drawings import sheet_figures
from agent.drawings import sheet_lines
from agent.drawings import sheet_reading
from agent.drawings.page_cells import PageCells
from agent.drawings.page_cells import TooDense
from agent.drawings.page_cells import page_cells
from agent.drawings.page_cells import weight_cells
from agent.drawings.room_hatch import hatched
from agent.drawings.room_levels import MIN_CLEAR_WIDTH_M
from agent.drawings.room_levels import Level
from agent.drawings.room_levels import Levels
from agent.drawings.room_levels import label_point
from agent.drawings.room_levels import room_sized
from agent.drawings.room_levels import sheet_furniture
from agent.drawings.room_levels import stamps_inside
from agent.drawings.room_referee import Dispute
from agent.drawings.room_referee import settle
from agent.drawings.rooms_found import ASSUMED
from agent.drawings.rooms_found import MAX_ROOMS
from agent.drawings.rooms_found import FoundRoom
from agent.drawings.rooms_found import GeometryScale
from agent.drawings.rooms_found import RoomsFound
from agent.drawings.rooms_found import Seen
from agent.drawings.rooms_found import geometry_scales
from agent.drawings.rooms_found import note_covers_page
from agent.drawings.rooms_found import scale_here
from agent.drawings.rooms_found import scale_key
from agent.drawings.rooms_found import unmeasured
from agent.drawings.sheet_answers import NoNumber
from agent.drawings.sheet_measure import Request
from agent.drawings.sheet_room import AREA_TEXT
from agent.drawings.sheet_room import Outline
from agent.drawings.sheet_room import measured_outline
from agent.drawings.sheet_room import outline_points
from agent.drawings.sheet_room import page_stamps
from agent.drawings.sheet_types import Point
from agent.drawings.sheet_types import Sheet
from agent.drawings.sheet_walls import WHOLE_PAGE_SEGMENTS
from agent.drawings.wall_rooms import Links
from agent.drawings.wall_rooms import annexes
from agent.drawings.wall_rooms import door_links
from agent.drawings.walled_room import WalledRoom
from agent.drawings.walled_room import walled_of

DISPUTED_IOU = 0.9
CODED_PAGE = 3  # numbered room labels that make a page one whose rooms are numbered
TOO_DENSE_REMEDY = "click inside one room with 'room' instead"
UNSETTLED = (
    "The walls and the line weights outline this room differently and the referee did not settle which is right: "
    "both outlines are kept, the walls' one measured."
)


@dataclass(frozen=True)
class Candidate:
    polygon: Polygon  # the outline, on the faces of the walls
    walls: WalledRoom | None  # when read from the walls, with its judgements
    weight: float = 0.0


@dataclass(frozen=True)
class PageRoom:
    chosen: Candidate
    anchor: Point
    other: Candidate | None = None  # the outline the other method reads, while nobody settled which is right
    label: str | None = None
    name: str | None = None
    use: sheet_reading.Use | None = None
    several: int = 1  # labels or stamps inside the outline


@dataclass
class _Page:
    sheet: Sheet
    plan: PageCells
    kept: list[int]  # room-sized cells, the sheet's frame and title block left out
    links: tuple[Links, Links]
    marks: list[ShapelyPoint]  # what names a room: a cell holding one is no annex
    mains: list[int] = field(init=False)  # the cells that may be rooms, each annex merged into its room
    annex: dict[int, list[int]] = field(init=False)

    def __post_init__(self) -> None:
        annex = annexes(self.plan.cells, self.links, self.metres, self.marks)
        merged = {j for group in annex.values() for j in group}
        self.mains = [k for k in self.kept if k not in merged]
        self.annex = {k: group for k, group in annex.items() if k in self.mains}

    @property
    def metres(self) -> float:
        return self.plan.metres

    def marked(self, marks: list[ShapelyPoint]) -> _Page:
        return _Page(self.sheet, self.plan, self.kept, self.links, marks)

    def outline(self, k: int) -> Candidate:
        if not self.plan.walls:
            return Candidate(self.plan.cells[k], None, self.plan.weight)
        parts = [self.plan.cells[k], *(self.plan.cells[j] for j in self.annex.get(k, []))]
        walled = walled_of(self.plan.walls, self.plan.cells, parts, self.metres, self.marks)
        return Candidate(walled.polygon, walled)

    def cell_at(self, place: Point) -> int | None:
        here = ShapelyPoint(place)
        return next((k for k in self.mains if self.plan.cells[k].contains(here)), None)


def read_rooms(sheet: Sheet, request: Request) -> RoomsFound | NoNumber:
    if sheet.scan:
        return NoNumber(
            "the page is a scan: it has no linework to find rooms in", "read it with look", request.page, cause="scan"
        )
    scales = geometry_scales(sheet, request)
    keys = {scale_key(scale) for scale in scales}
    reading: sheet_reading.SheetReading | None = None
    rooms: list[PageRoom] = []
    unclosed: list[Seen] = []
    used: list[GeometryScale] = []
    for number, scale in enumerate(_passes(sheet, request, scales)):
        plan = page_cells(sheet, scale.metres_per_point)
        if isinstance(plan, TooDense):
            return _too_dense(plan, request)
        page = _page(sheet, plan)
        if not page.mains:
            page = _by_weight(sheet, plan.metres) or page
        if number == 0:
            reading = _reading(page)
        found, seen = _rooms(page, reading)
        held = [room for room in found if _held(sheet, room.anchor, scale, keys, request)]
        rooms += held
        unclosed += [one for one in seen if _held(sheet, one.place, scale, keys, request)]
        if scale in scales or held:
            used.append(scale)
    rooms = _refereed(sheet, rooms)
    found_rooms = [_found(sheet, room, request) for room in rooms[:MAX_ROOMS]]
    found_rooms += [unmeasured(sheet, seen, request) for seen in unclosed]
    found_rooms = found_rooms[:MAX_ROOMS]
    found_rooms.sort(key=lambda room: (round(room.label_at[1] * sheet.height_pt / 20), room.label_at[0]))
    capped = len(rooms) + len(unclosed) > MAX_ROOMS
    return RoomsFound(request.page, tuple(found_rooms), tuple(used), capped=capped, read=reading is not None)


def _too_dense(plan: TooDense, request: Request) -> NoNumber:
    return NoNumber(
        f"one part of the page holds {plan.segments} lines, more than {WHOLE_PAGE_SEGMENTS} are read for rooms at once",
        TOO_DENSE_REMEDY,
        request.page,
        cause="too_dense",
    )


def _passes(sheet: Sheet, request: Request, scales: list[GeometryScale]) -> list[GeometryScale]:
    whole = [(order, held) for order, held in enumerate(request.calibrations) if _covers(sheet, held.box)]
    if whole:
        _, page = min(whole, key=lambda found: (_area(found[1].box), -found[0]))
        details = [held for held in request.calibrations if not _covers(sheet, held.box)]
        holding = [round(held.metres_per_point, 9) for held in (page, *details)]
        by_key = {scale_key(scale): scale for scale in scales}
        return [by_key[key] for key in dict.fromkeys(holding)]
    if scale_key(ASSUMED) in {scale_key(scale) for scale in scales} or note_covers_page(sheet):
        return scales
    return [*scales, ASSUMED]


def _area(box: tuple[float, float, float, float]) -> float:
    return (box[2] - box[0]) * (box[3] - box[1])


def _covers(sheet: Sheet, box: tuple[float, float, float, float]) -> bool:
    return box[0] <= 1 and box[1] <= 1 and box[2] >= sheet.width_pt - 1 and box[3] >= sheet.height_pt - 1


def _held(sheet: Sheet, place: Point, scale: GeometryScale, keys: set[float], request: Request) -> bool:
    here, own = scale_here(sheet, place, request), scale_key(scale)
    return here == own or (here not in keys and own == scale_key(ASSUMED))


def _page(sheet: Sheet, plan: PageCells) -> _Page:
    page_area = sheet.width_pt * sheet.height_pt
    skipped = sheet_furniture(sheet, plan.cells)
    kept = [
        k
        for k, cell in enumerate(plan.cells)
        if k not in skipped and room_sized(Polygon(cell.exterior), plan.metres, page_area)
    ]
    marks = [ShapelyPoint(*figure.centre) for figure in sheet.figures if figure.text.strip()]
    return _Page(sheet, plan, kept, door_links(plan.walls, plan.cells, plan.metres), marks)


def _by_weight(sheet: Sheet, metres: float) -> _Page | None:
    levels = _levels(sheet, metres)
    plan = weight_cells(levels) if levels is not None else None
    return _page(sheet, plan) if plan is not None else None


def _clear(page: _Page, k: int) -> bool:
    cell = page.plan.cells[k]
    _, clear = label_point(cell)
    return 2 * clear * page.metres >= MIN_CLEAR_WIDTH_M and not hatched(page.sheet, cell)


def _reading(page: _Page) -> sheet_reading.SheetReading | None:
    if not sheet_reading.available():
        return None
    shapes = [page.plan.cells[k] for k in page.mains]
    tree = STRtree(shapes) if shapes else None

    def inside(place: Point) -> bool:
        return tree is not None and len(tree.query(ShapelyPoint(place), predicate="within")) > 0

    labels = sheet_reading.label_candidates(page.sheet, inside)
    places = [ShapelyPoint(place) for label in labels for place in label.places]
    open_cells = sorted(
        (k for k in page.mains if not any(page.plan.cells[k].contains(place) for place in places)),
        key=lambda k: -page.plan.cells[k].area,
    )
    spaces = [k for k in open_cells if _clear(page, k)][: sheet_reading.MAX_SPACES]
    candidates = [
        sheet_reading.SpaceCandidate(sheet_reading.tag_name(number), label_point(page.plan.cells[k])[0])
        for number, k in enumerate(spaces)
    ]
    return sheet_reading.read(page.sheet, labels, candidates)


def _rooms(page: _Page, reading: sheet_reading.SheetReading | None) -> tuple[list[PageRoom], list[Seen]]:
    if reading is None:
        return _stamped(page), []
    labels = room_labels(reading)
    parts = {place for label in reading.labels if label.is_room and label not in labels for place in label.places}
    page = page.marked([mark for mark in page.marks if (mark.x, mark.y) not in parts])
    rooms, seen, used = _labelled(page, labels)
    for space in reading.spaces:
        k = page.cell_at(space.anchor)
        if space.is_room < sheet_reading.LIKELY or k is None or k in used:
            continue
        used.add(k)
        rooms.append(PageRoom(page.outline(k), space.anchor, use=space.use))
    return rooms, seen


def _stamped(page: _Page) -> list[PageRoom]:
    rooms = []
    for k in page.mains:
        anchor = label_point(page.plan.cells[k])[0]
        stamps = stamps_inside(page.sheet, Polygon(page.plan.cells[k].exterior), anchor)
        if stamps or _clear(page, k):
            rooms.append(PageRoom(page.outline(k), anchor, several=max(1, len(stamps))))
    return rooms


def room_labels(reading: sheet_reading.SheetReading) -> list[sheet_reading.Label]:
    """The labels that name rooms. An area names none; on a page of numbered rooms a word names a part of one."""
    rooms = [label for label in reading.labels if label.is_room and not AREA_TEXT.search(label.text)]
    coded = [label for label in rooms if any(char.isdigit() for char in label.text)]
    return coded if len(coded) >= CODED_PAGE and 2 * len(coded) > len(rooms) else rooms


def _labelled(page: _Page, labels: list[sheet_reading.Label]) -> tuple[list[PageRoom], list[Seen], set[int]]:
    named = [(label, place) for label in labels for place in label.places]
    block_of = _block_of(page.sheet)
    owners = [block_of.get(place, -1 - number) for number, (_, place) in enumerate(named)]
    others = np.asarray([place for _, place in named], dtype=float).reshape(-1, 2)
    cells = [page.cell_at(place) for _, place in named]
    holding = _holding(page.sheet, named, cells)
    levels = _levels(page.sheet, page.metres) if page.plan.walls else None
    rooms: list[PageRoom] = []
    seen: list[Seen] = []
    used: set[int] = set()
    done: set[int] = set()
    for (label, place), owner, k in zip(named, owners, cells, strict=True):
        if owner in done or (k is not None and label.text not in holding[k]):
            continue
        done.add(owner)
        alone = k is not None and holding[k] == {label.text}
        if alone and k in used:
            continue  # the same label printed again in its room
        walls = page.outline(k) if alone and k is not None else None
        weights = _weights(levels, place, others, owners)
        room = _room(walls, weights, place, label)
        if room is None:  # two labels whose walls do not part them: neither area is the room's
            seen.append(Seen(place, label.text, label.name))
            continue
        if alone and k is not None:
            used.add(k)
        rooms.append(room)
    return rooms, seen, used


def _holding(
    sheet: Sheet, named: list[tuple[sheet_reading.Label, Point]], cells: list[int | None]
) -> dict[int, set[str]]:
    """The labels in each cell; where several, the one in an area stamp names it and the rest is its contents."""
    holding: dict[int, set[str]] = {}
    for k, (label, _) in zip(cells, named, strict=True):
        if k is not None:
            holding.setdefault(k, set()).add(label.text)
    stamped = {centre for stamp, centres in page_stamps(sheet) if stamp.area_text for centre in centres}
    for k, texts in holding.items():
        in_stamps = {
            label.text for (label, place), at in zip(named, cells, strict=True) if at == k and place in stamped
        }
        if len(texts) > 1 and len(in_stamps) == 1:
            holding[k] = in_stamps
    return holding


def _levels(sheet: Sheet, metres: float) -> Levels | None:
    if len(sheet.segments) > WHOLE_PAGE_SEGMENTS:
        return None
    return Levels(sheet, sheet_lines.barriers(sheet, range(len(sheet.segments))), metres)


def _weights(levels: Levels | None, place: Point, others: np.ndarray, owners: list[int]) -> Candidate | None:
    if levels is None:
        return None
    for level in levels:  # doors closed only: the wide openings' faces cost most and the walls close those anyway
        face = _face_at(level, place)
        if face is None:
            continue
        inside = shapely.contains_xy(Polygon(face.exterior), others[:, 0], others[:, 1])
        if len({owners[index] for index in np.flatnonzero(inside)}) == 1:
            return Candidate(face, None, level.weight)
    return None


def _room(
    walls: Candidate | None, weights: Candidate | None, place: Point, label: sheet_reading.Label
) -> PageRoom | None:
    if walls is None and weights is None:
        return None
    if walls is None or weights is None:
        return PageRoom(walls or weights, place, label=label.text, name=label.name)  # type: ignore[arg-type]
    other = None if _iou(walls.polygon, weights.polygon) >= DISPUTED_IOU else weights
    return PageRoom(walls, place, other, label.text, label.name)


def _iou(first: Polygon, second: Polygon) -> float:
    union = first.union(second).area
    return first.intersection(second).area / union if union else 0.0


def _refereed(sheet: Sheet, rooms: list[PageRoom]) -> list[PageRoom]:
    disputed = [n for n, room in enumerate(rooms) if room.other is not None]
    disputes = [
        Dispute(rooms[n].label or "", rooms[n].chosen.polygon, rooms[n].other.polygon)  # type: ignore[union-attr]
        for n in disputed
    ]
    settled = list(rooms)
    for n, pick in zip(disputed, settle(sheet, disputes), strict=True):
        room = rooms[n]
        if pick == "walls":
            settled[n] = replace(room, other=None)
        elif pick == "weights":
            settled[n] = replace(room, chosen=room.other, other=None)  # type: ignore[arg-type]
    return settled


def _found(sheet: Sheet, room: PageRoom, request: Request) -> FoundRoom:
    chosen = room.chosen
    islands = chosen.walls.islands if chosen.walls is not None else len(chosen.polygon.interiors)
    outline = Outline(chosen.polygon, sheet_lines.drawn_weight(chosen.weight), islands, walls=chosen.walls)
    simple = outline_points(chosen.polygon)
    stamps = stamps_inside(sheet, Polygon(chosen.polygon.exterior), room.anchor)
    notes = _notes(room, len(stamps))
    answer = measured_outline(sheet, outline, simple, request, stamps[0] if stamps else None, notes)
    other = outline_points(room.other.polygon)[0] if room.other is not None else ()
    name = room.name
    if name and stamps and AREA_TEXT.search(name):
        name = " ".join(line for line in stamps[0].lines if line != room.label) or room.label
    return FoundRoom(
        tuple(sheet.share(place) for place in simple[0]),
        sheet.share(room.anchor),
        stamps[0] if stamps else None,
        len(stamps),
        answer,
        room.label,
        name,
        room.use,
        method="walls" if chosen.walls is not None else "weights",
        alternative=tuple(sheet.share(place) for place in other),
    )


def _notes(room: PageRoom, stamps: int) -> tuple[str, ...]:
    notes: list[str] = []
    several = max(room.several, stamps)
    if several > 1:
        notes.append(
            f"{several} room stamps lie inside this outline: a wall between them may be missing from the linework, "
            "so it may hold more than one room."
        )
    if room.other is not None:
        notes.append(UNSETTLED)
    return tuple(notes)


def _block_of(sheet: Sheet) -> dict[Point, int]:
    kept = sheet.memo.get("text_block_of")
    if kept is None:
        blocks = sheet_figures.text_blocks(sheet.figures)
        kept = sheet.memo["text_block_of"] = {
            sheet.figures[index].centre: number for number, block in enumerate(blocks) for index in block
        }
    return kept


def _face_at(level: Level, place: Point) -> Polygon | None:
    here = ShapelyPoint(place)
    return next((face for face in level.faces if Polygon(face.exterior).contains(here)), None)
