from __future__ import annotations

import numpy as np

from agent.drawings import sheet_parts
from agent.drawings.sheet_diff import Alignment
from agent.drawings.sheet_diff import Change
from agent.drawings.sheet_diff import Diffed
from agent.drawings.sheet_diff import FigureChange
from agent.drawings.sheet_diff import FigureChangeKind
from agent.drawings.sheet_moves import Drawn
from agent.drawings.sheet_moves import Move
from agent.drawings.sheet_types import Box

PT = sheet_parts.CELL_PT
SAME = Alignment(1.0, 0.0, (0.0, 0.0), "same_page", 0, 0, 0.0)
SHAPE = (200, 200)


def _box(top: int, left: int, bottom: int, right: int) -> Box:
    return left * PT, top * PT, right * PT, bottom * PT


def _shifted(box: Box, rows: int) -> Box:
    return box[0], box[1] + rows * PT, box[2], box[3] + rows * PT


def _cells(removed: np.ndarray, added: np.ndarray) -> sheet_parts.Cells:
    diffed = Diffed(SAME, (), removed, added, (), Drawn(removed.copy(), added.copy()))
    return sheet_parts.Cells(diffed, np.zeros((0, 4)))


def _empty() -> tuple[np.ndarray, np.ndarray]:
    return np.zeros(SHAPE, dtype=bool), np.zeros(SHAPE, dtype=bool)


def _change(box: Box, *figures: FigureChange) -> Change:
    return Change("changed", box, box, 0.0, 0.0, figures)


def _text(kind: FigureChangeKind, text: str, box: Box) -> FigureChange:
    centre = ((box[0] + box[2]) / 2, (box[1] + box[3]) / 2)
    before = text if kind == "removed" else None
    after = text if kind == "added" else None
    return FigureChange(kind, before, after, centre, box, box if after else None, box if before else None)


def test_a_room_stamp_added_as_a_name_over_its_area_is_one_change():
    name = _text("added", "0.08 Garderobe", _box(50, 50, 53, 80))
    area = _text("added", "4,20 m²", _box(54, 50, 57, 66))
    removed, added = _empty()

    found = sheet_parts.split(_cells(removed, added), [_change(_box(45, 45, 60, 85), name, area)], [])

    assert [(part.kind, [figure.after for figure in part.figures]) for part in found] == [
        ("figure", ["0.08 Garderobe", "4,20 m²"])
    ]


def test_a_run_taken_away_and_the_same_run_drawn_further_along_its_row_is_one_move():
    removed, added = _empty()
    removed[100, 50:59] = True
    added[100, 90:99] = True
    changes = [_change(_box(95, 45, 105, 63)), _change(_box(95, 85, 105, 103))]

    found = sheet_parts.split(_cells(removed, added), changes, [])

    assert [(part.kind, part.move.shift_mm if part.move else None) for part in found] == [("moved", (20.0, 0.0))]


def test_a_region_whose_ink_another_regions_move_took_lists_nothing_of_its_own():
    removed, added = _empty()
    removed[40:50, 40] = removed[40, 40:60] = True
    added[40:50, 140] = added[40, 140:160] = True
    move = Move(_box(40, 40, 50, 60), _box(40, 140, 50, 160), (100 * PT, 0.0), 15.0)
    changes = [_change(_box(35, 35, 55, 65)), _change(_box(35, 135, 55, 165))]

    found = sheet_parts.split(_cells(removed, added), changes, [move])

    assert [part.kind for part in found] == ["moved"]


def test_a_label_inside_a_removed_outline_is_removed_with_it():
    removed, added = _empty()
    removed[100, 100:121] = removed[120, 100:121] = removed[100:121, 100] = removed[100:121, 120] = True
    label = _text("removed", "Boiler", _box(108, 105, 112, 115))

    found = sheet_parts.split(_cells(removed, added), [_change(_box(95, 95, 125, 125), label)], [])

    assert [(part.kind, [figure.before for figure in part.figures]) for part in found] == [("lines", ["Boiler"])]


def test_texts_that_moved_with_a_move_are_not_listed_again():
    removed, added = _empty()
    removed[40, 40:70] = True
    added[52, 40:70] = True
    was = _box(44, 45, 47, 65)
    texts = (_text("removed", "Wärmepumpe", was), _text("added", "Wärmepumpe", _shifted(was, 12)))
    move = Move(_box(40, 40, 48, 70), _box(52, 40, 60, 70), (0.0, 12 * PT), 15.0)

    found = sheet_parts.split(_cells(removed, added), [_change(_box(35, 35, 65, 75), *texts)], [move])

    assert [part.kind for part in found] == ["moved"]


def test_ink_beside_a_move_that_went_the_same_way_is_part_of_the_move():
    removed, added = _empty()
    removed[40, 40:60] = True
    added[52, 40:60] = True
    removed[30, 100:111] = True
    added[42, 100:111] = True
    move = Move(_box(40, 40, 41, 60), _box(52, 40, 53, 60), (0.0, 12 * PT), 10.0)

    found = sheet_parts.split(_cells(removed, added), [_change(_box(25, 35, 60, 115))], [move])

    assert [part.kind for part in found] == ["moved"]
