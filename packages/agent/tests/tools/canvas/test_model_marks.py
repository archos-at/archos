from __future__ import annotations

import pytest

from agent.tools.canvas.writes import mark_body
from agent.tools.workspace.presenters import PresenterRefusal

WALL = "2O2Fr$t4X7Zf8NOew3FLOH"
SLAB = "1hOSvn6df7F8_7GcBWlRGQ"
ON_MODEL = {"elements": [WALL, SLAB], "kind": "question", "body": "Opening missing in the north wall?"}


def test_a_mark_on_a_model_names_its_elements_as_the_view_and_no_place_on_a_page() -> None:
    mark = mark_body(ON_MODEL)

    assert mark["viewpoint"] == {
        "components": {"selection": [WALL, SLAB], "defaultVisibility": True, "exceptions": [], "coloring": []}
    }
    assert "camera" not in mark["viewpoint"]
    assert (mark["page"], mark["shape"], mark["x"], mark["y"]) == (1, "point", 0.5, 0.5)


def test_the_elements_win_over_a_page_place_the_model_cannot_have() -> None:
    mark = mark_body({**ON_MODEL, "page": 3, "shape": "region", "x": 0.1, "y": 0.1, "w": 0.2, "h": 0.2})

    assert (mark["page"], mark["shape"]) == (1, "point")
    assert "w" not in mark and "elements" not in mark


def test_each_element_is_named_once() -> None:
    mark = mark_body({**ON_MODEL, "elements": [WALL, f" {WALL} ", SLAB]})

    assert mark["viewpoint"]["components"]["selection"] == [WALL, SLAB]


def test_an_element_that_is_no_globalid_is_refused_before_the_call() -> None:
    with pytest.raises(PresenterRefusal, match="no IFC GlobalId"):
        mark_body({**ON_MODEL, "elements": ["north wall"]})


def test_a_model_takes_no_finding() -> None:
    with pytest.raises(PresenterRefusal, match="not on a model"):
        mark_body({**ON_MODEL, "finding": "deviation"})
