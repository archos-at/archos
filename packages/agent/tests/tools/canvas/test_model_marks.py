from __future__ import annotations

import pytest

from agent.tools.canvas.calls import Refused
from agent.tools.canvas.marks import create_payload
from agent.tools.canvas.marks import propose_payload

WALL = "2O2Fr$t4X7Zf8NOew3FLOH"
SLAB = "1hOSvn6df7F8_7GcBWlRGQ"
ON_MODEL = {"elements": [WALL, SLAB], "kind": "question", "body": "Opening missing in the north wall?"}


def test_a_mark_on_a_model_names_its_elements_as_the_view_and_no_place_on_a_page() -> None:
    [mark] = propose_payload([ON_MODEL])["proposals"]

    assert mark["viewpoint"] == {
        "components": {"selection": [WALL, SLAB], "defaultVisibility": True, "exceptions": [], "coloring": []}
    }
    assert "camera" not in mark["viewpoint"]
    assert (mark["page"], mark["shape"], mark["x"], mark["y"]) == (1, "point", 0.5, 0.5)


def test_the_elements_win_over_a_page_place_the_model_cannot_have() -> None:
    [mark] = create_payload([{**ON_MODEL, "page": 3, "shape": "region", "x": 0.1, "y": 0.1, "w": 0.2, "h": 0.2}])[
        "marks"
    ]

    assert (mark["page"], mark["shape"]) == (1, "point")
    assert "w" not in mark


def test_each_element_is_named_once() -> None:
    [mark] = propose_payload([{**ON_MODEL, "elements": [WALL, f" {WALL} ", SLAB]}])["proposals"]

    assert mark["viewpoint"]["components"]["selection"] == [WALL, SLAB]


def test_an_element_that_is_no_globalid_is_refused_before_the_call() -> None:
    with pytest.raises(Refused, match="no IFC GlobalId"):
        propose_payload([{**ON_MODEL, "elements": ["north wall"]}])


def test_a_model_takes_no_finding() -> None:
    with pytest.raises(Refused, match="not on a model"):
        propose_payload([{**ON_MODEL, "finding": "deviation"}])


def test_a_mark_with_neither_page_nor_elements_says_which_it_needs() -> None:
    with pytest.raises(Refused, match="`page`.*`elements`"):
        propose_payload([{"kind": "hint", "body": "Check this"}])
