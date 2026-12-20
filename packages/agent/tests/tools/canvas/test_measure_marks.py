from __future__ import annotations

import pytest

from agent.common.turn_file_kinds import stating
from agent.tools.canvas.marks import render_list
from agent.tools.canvas.writes import mark_body
from agent.tools.canvas.written import set_item
from agent.tools.workspace.presenters import PresenterRefusal

LINE = {"page": 2, "shape": "line", "points": [[0.21, 0.4], [0.36, 0.4]], "kind": "hint", "body": "Lichte Breite"}


def test_a_measurement_goes_with_its_points_where_the_turn_measures_a_pdf() -> None:
    with stating(frozenset({"pdf"})):
        assert mark_body(LINE) == LINE


def test_a_measurement_is_refused_where_the_turn_measures_no_pdf() -> None:
    with pytest.raises(PresenterRefusal, match="PDF drawing"):
        mark_body(LINE)


def test_a_kept_measurement_reads_with_its_reading_and_shows_as_its_box() -> None:
    item = {
        "id": "a1",
        "number": 4,
        "page": 2,
        "shape": "polygon",
        "box": [0.1, 0.1, 0.3, 0.4],
        "points": [[0.1, 0.1], [0.3, 0.1], [0.3, 0.4]],
        "reading": {"value": 12.5, "unit": "m2", "low": 12.3, "high": 12.7, "provenance": "vector_verified"},
        "kind": "hint",
        "status": "open",
        "authorKind": "person",
        "body": "Raum 1",
    }

    listed = render_list({"documentName": "EG.pdf", "annotations": [item]})
    shown = set_item({**item, "x": 0.1, "y": 0.1})

    assert "polygon through 3 points, 12.500 m² (interval 12.300 to 12.700, vector_verified)" in listed
    assert shown["shape"] == "region" and (shown["x"], shown["y"]) == (0.1, 0.1)
    assert shown["w"] == pytest.approx(0.2) and shown["h"] == pytest.approx(0.3)
