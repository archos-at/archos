from __future__ import annotations

import pytest
from agent_testing import drawing_sheets

from agent.drawings import sheet_scale
from agent.knowledge import revision_geometry


def _reading(state, ratio: int):
    def scale_at(sheet, point, calibrations=()):
        return sheet_scale.ScaleReading(
            state, ratio * sheet_scale.METRES_PER_POINT_ON_PAPER, (0, 0, 1, 1), "scale_note", f"1:{ratio}"
        )

    return scale_at


def _moves(tmp_path):
    older, newer = drawing_sheets.floor_plan(tmp_path, "B"), drawing_sheets.floor_plan(tmp_path, "C")
    return revision_geometry.compare_pages(older, newer, 1).moves


def _no_scale(sheet, point, calibrations=()):
    return sheet_scale.ScaleReading("uncalibrated", None, (0, 0, 1, 1), "none", "")


class TestAMovedDoor:
    def test_the_drawn_plan_bears_out_its_own_scale_so_the_shift_is_said_in_metres(self, tmp_path):
        (move,) = _moves(tmp_path)

        assert move.scale == 100 and move.shift_m == pytest.approx((1.1, 0.0), abs=0.01)

    def test_without_a_scale_that_holds_the_shift_is_said_on_the_sheet_only(self, tmp_path, monkeypatch):
        monkeypatch.setattr(revision_geometry.sheet_scale, "scale_at", _no_scale)

        (move,) = _moves(tmp_path)
        row = revision_geometry.move_row(1, move)

        assert row["shift_mm"] == {"x": 11.0, "y": 0.0}
        assert row["shift_m"] is None and row["scale"] is None
        assert row["after"]["x"] - row["before"]["x"] == pytest.approx(move.after[0] - move.before[0])
        assert row["after"]["w"] == pytest.approx(row["before"]["w"])

    def test_where_the_scale_holds_the_shift_is_said_in_metres_of_the_building(self, tmp_path, monkeypatch):
        monkeypatch.setattr(revision_geometry.sheet_scale, "scale_at", _reading("estimated", 100))

        (move,) = _moves(tmp_path)

        assert move.scale == 100
        assert move.shift_m == pytest.approx((1.1, 0.0), abs=0.01)
        assert revision_geometry.move_row(1, move)["shift_m"] == {"x": move.shift_m[0], "y": move.shift_m[1]}

    def test_a_scale_note_nothing_on_the_sheet_bears_out_gives_no_metres(self, tmp_path, monkeypatch):
        monkeypatch.setattr(revision_geometry.sheet_scale, "scale_at", _reading("uncalibrated", 100))

        (move,) = _moves(tmp_path)

        assert move.shift_m is None and move.scale is None
