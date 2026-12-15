from __future__ import annotations

import pytest

from agent.tools.canvas.calls import Refused
from agent.tools.canvas.marks import create_payload
from agent.tools.canvas.marks import propose_payload
from agent.tools.canvas.marks import render_list

ON_TEXT = {"passage": "Raumhöhe  2,50 m", "kind": "question", "body": "Gilt das auch im Dachgeschoss?"}


def test_a_mark_on_a_text_quotes_its_words_and_is_a_point_on_page_one() -> None:
    [mark] = propose_payload([ON_TEXT])["proposals"]

    assert mark["passage"] == {"exact": "Raumhöhe 2,50 m"}
    assert (mark["page"], mark["shape"], mark["x"], mark["y"]) == (1, "point", 0.5, 0.5)
    assert "viewpoint" not in mark


def test_the_words_win_over_a_page_place_the_text_cannot_have() -> None:
    [mark] = create_payload([{**ON_TEXT, "page": 2, "shape": "region", "x": 0.1, "y": 0.1, "w": 0.2, "h": 0.2}])[
        "marks"
    ]

    assert (mark["page"], mark["shape"]) == (1, "point")
    assert "w" not in mark


def test_a_mark_sits_on_a_model_or_a_text_not_both() -> None:
    with pytest.raises(Refused, match="not on both"):
        propose_payload([{**ON_TEXT, "elements": ["2O2Fr$t4X7Zf8NOew3FLOH"]}])


def test_a_text_takes_no_finding_and_no_whole_chapter() -> None:
    with pytest.raises(Refused, match="not on a model's elements or a text's words"):
        propose_payload([{**ON_TEXT, "finding": "deviation"}])
    with pytest.raises(Refused, match="at most 2000 characters"):
        propose_payload([{**ON_TEXT, "passage": "Wort " * 500}])


def test_the_list_names_the_words_a_mark_is_on_instead_of_a_place_on_the_page() -> None:
    item = {"id": "a1", "number": 3, "page": 1, "shape": "point", "box": [0.5, 0.5, 0.5, 0.5], "kind": "question"}
    text = render_list({"annotations": [{**item, "status": "open", "body": "Höhe?", "passage": "Raumhöhe 2,50 m"}]})

    assert "on the words „Raumhöhe 2,50 m“ · id a1" in text
    assert "point x" not in text
