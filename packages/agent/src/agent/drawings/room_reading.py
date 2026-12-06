from __future__ import annotations

from collections.abc import Sequence
from dataclasses import dataclass

import numpy as np
import shapely
from shapely.geometry import Point as ShapelyPoint
from shapely.geometry import Polygon
from shapely.strtree import STRtree

from agent.drawings import sheet_figures
from agent.drawings import sheet_reading
from agent.drawings.room_hatch import hatched
from agent.drawings.room_levels import MIN_CLEAR_WIDTH_M
from agent.drawings.room_levels import Face
from agent.drawings.room_levels import Level
from agent.drawings.room_levels import Levels
from agent.drawings.room_levels import label_point
from agent.drawings.room_levels import stamps_inside
from agent.drawings.sheet_types import Point
from agent.drawings.sheet_types import Sheet

WALLED_SLACK = 1.1


@dataclass(frozen=True)
class Seen:
    place: Point
    label: str
    name: str


def _walled(levels: Levels, face: Polygon) -> bool:
    heavier = levels.weights[:-1]
    if not heavier:
        return True
    place, area = face.representative_point(), Polygon(face.exterior).area
    for weight in heavier:
        around = next((other for other in levels.at(weight).faces if Polygon(other.exterior).contains(place)), None)
        if around is not None and Polygon(around.exterior).area <= WALLED_SLACK * area:
            return True
    return False


def _space_faces(sheet: Sheet, levels: Levels, places: Sequence[Point]) -> list[Polygon]:
    level, metres = levels.lightest, levels.metres
    spaces: list[Polygon] = []
    for face in sorted(level.faces if level else [], key=lambda face: -face.area):
        filled = Polygon(face.exterior)
        if any(filled.contains(ShapelyPoint(place)) for place in places):
            continue
        if any(Polygon(other.exterior).contains(face.representative_point()) for other in spaces):
            continue
        _, clear = label_point(face)
        if 2 * clear * metres < MIN_CLEAR_WIDTH_M or hatched(sheet, face) or not _walled(levels, face):
            continue
        spaces.append(face)
        if len(spaces) == sheet_reading.MAX_SPACES:
            break
    return spaces


def reading(sheet: Sheet, levels: Levels) -> sheet_reading.SheetReading | None:
    if not sheet_reading.available():
        return None
    lightest = levels.lightest
    if lightest is None:
        return None
    wide = levels.wider().lightest
    light = [Polygon(face.exterior) for level in (lightest, wide) if level for face in level.faces]
    tree = STRtree(light) if light else None

    def inside(place: Point) -> bool:
        return tree is not None and len(tree.query(ShapelyPoint(place), predicate="within")) > 0

    labels = sheet_reading.label_candidates(sheet, inside)
    places = [place for label in labels for place in label.places]
    spaces = [
        sheet_reading.SpaceCandidate(sheet_reading.tag_name(number), label_point(face)[0])
        for number, face in enumerate(_space_faces(sheet, levels, places))
    ]
    return sheet_reading.read(sheet, labels, spaces)


def _face_at(level: Level, place: Point) -> Polygon | None:
    here = ShapelyPoint(place)
    return next((face for face in level.faces if Polygon(face.exterior).contains(here)), None)


def _block_of(sheet: Sheet) -> dict[Point, int]:
    kept = sheet.memo.get("text_block_of")
    if kept is None:
        blocks = sheet_figures.text_blocks(sheet.figures)
        kept = sheet.memo["text_block_of"] = {
            sheet.figures[index].centre: number for number, block in enumerate(blocks) for index in block
        }
    return kept


def _outline_for(levels: Levels, place: Point, others: np.ndarray, owners: list[int]) -> tuple[Polygon, float] | None:
    for level in (*levels, *levels.wider()):
        face = _face_at(level, place)
        if face is None:
            continue
        inside = shapely.contains_xy(Polygon(face.exterior), others[:, 0], others[:, 1])
        if len({owners[index] for index in np.flatnonzero(inside)}) == 1:
            return face, level.weight
    return None


def read_rooms(sheet: Sheet, levels: Levels, reading: sheet_reading.SheetReading) -> tuple[list[Face], list[Seen]]:
    named = [(label, place) for label in reading.labels if label.is_room for place in label.places]
    block_of = _block_of(sheet)
    owners = [block_of.get(place, -1 - number) for number, (_, place) in enumerate(named)]
    others = np.asarray([place for _, place in named], dtype=float).reshape(-1, 2)
    faces: list[Face] = []
    unclosed: list[Seen] = []
    done: set[int] = set()
    for (label, place), owner in zip(named, owners, strict=True):
        if owner in done:
            continue
        done.add(owner)
        found = _outline_for(levels, place, others, owners)
        if found is None:
            unclosed.append(Seen(place, label.text, label.name))
            continue
        face, weight = found
        filled = Polygon(face.exterior)
        anchor = label_point(face)[0]
        faces.append(Face(face, filled, weight, anchor, stamps_inside(sheet, filled, anchor), label.text, label.name))
    lightest = levels.lightest
    for space in reading.spaces:
        if space.is_room < sheet_reading.LIKELY or lightest is None:
            continue
        face = _face_at(lightest, space.anchor)
        if face is None or any(room.filled.contains(face.representative_point()) for room in faces):
            continue
        filled = Polygon(face.exterior)
        stamps = stamps_inside(sheet, filled, space.anchor)
        faces.append(Face(face, filled, lightest.weight, space.anchor, stamps, use=space.use))
    return faces, unclosed
