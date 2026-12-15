from __future__ import annotations

import pytest

from agent.tools.canvas.marks import render_list
from agent.tools.canvas.writes import mark_body
from agent.tools.workspace.presenters import PresenterRefusal

ON_TEXT = {"passage": "Raumhöhe  2,50 m", "kind": "question", "body": "Gilt das auch im Dachgeschoss?"}


def test_a_mark_on_a_text_quotes_its_words_and_is_a_point_on_page_one() -> None:
    mark = mark_body(ON_TEXT)

    assert mark["passage"] == {"exact": "Raumhöhe 2,50 m"}
    assert (mark["page"], mark["shape"], mark["x"], mark["y"]) == (1, "point", 0.5, 0.5)
    assert "viewpoint" not in mark


def test_the_words_win_over_a_page_place_the_text_cannot_have() -> None:
    mark = mark_body({**ON_TEXT, "page": 2, "shape": "region", "x": 0.1, "y": 0.1, "w": 0.2, "h": 0.2})

    assert (mark["page"], mark["shape"]) == (1, "point")
    assert "w" not in mark


def test_the_door_shape_with_context_is_kept() -> None:
    mark = mark_body({**ON_TEXT, "passage": {"exact": "2,50 m", "prefix": "Raumhöhe ", "suffix": ""}})

    assert mark["passage"] == {"exact": "2,50 m", "prefix": "Raumhöhe ", "suffix": ""}


def test_a_mark_sits_on_a_model_or_a_text_not_both() -> None:
    with pytest.raises(PresenterRefusal, match="not on both"):
        mark_body({**ON_TEXT, "elements": ["2O2Fr$t4X7Zf8NOew3FLOH"]})


def test_a_text_takes_no_finding_and_no_whole_chapter() -> None:
    with pytest.raises(PresenterRefusal, match="not on a text's words"):
        mark_body({**ON_TEXT, "finding": "deviation"})
    with pytest.raises(PresenterRefusal, match="at most 2000 characters"):
        mark_body({**ON_TEXT, "passage": "Wort " * 500})


def test_the_list_names_the_words_a_mark_is_on_instead_of_a_place_on_the_page() -> None:
    item = {"id": "a1", "number": 3, "page": 1, "shape": "point", "box": [0.5, 0.5, 0.5, 0.5], "kind": "question"}
    text = render_list({"annotations": [{**item, "status": "open", "body": "Höhe?", "passage": "Raumhöhe 2,50 m"}]})

    assert "on the words „Raumhöhe 2,50 m“ · id a1" in text
    assert "point x" not in text
