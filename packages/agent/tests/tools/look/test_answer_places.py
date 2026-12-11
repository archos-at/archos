from types import SimpleNamespace

import pytest
from pydantic import ValidationError

from agent.cards.look_card import LookItem
from agent.tools.look.cards import place_answer_places

PLAN = {"id": "11111111-0000-4000-8000-000000000001", "name": "Grundriss_EG.pdf", "shelf": "stored"}
SECTION = {"id": "11111111-0000-4000-8000-000000000002", "name": "Schnitt A-A.pdf", "shelf": "stored"}
NAMED = "Die Tür :place[A]{page=2 x=0.1 y=0.2 w=0.05 h=0.1} ist T30, die zweite :place[B]{page=2 x=0.6 y=0.2} nicht."


def _held(*documents: dict) -> list[dict]:
    item = {"origin": "look", "page": 2, "frame": "page", "scope": "overview"}
    return [{"document": document, "item": dict(item)} for document in documents]


def _cards(registry) -> list[dict]:
    return [card for card in registry.snapshot() if card["type"] == "look"]


def test_the_places_an_answer_names_land_lettered_on_the_open_documents_card(registry):
    assert place_answer_places(NAMED, _held(PLAN, SECTION), focus="Grundriss_EG.pdf") == 2
    [card] = _cards(registry)
    assert card["document"] == PLAN
    door, other = card["items"]
    assert (door["origin"], door["letter"], door["page"], door["scope"]) == ("answer", "A", 2, "region")
    assert door["region"] == [0.1, 0.2, 0.05, 0.1] and door["where"]
    assert (other["letter"], other["scope"], other["point"]) == ("B", "point", [0.6, 0.2])


def test_a_place_on_another_document_lands_on_that_documents_card(registry):
    text = ':place[A]{page=1 x=0.5 y=0.5 doc="Schnitt A-A.pdf"}'
    assert place_answer_places(text, _held(PLAN, SECTION), focus="Grundriss_EG.pdf") == 1
    [card] = _cards(registry)
    assert card["document"] == SECTION


@pytest.mark.parametrize(
    ("text", "held", "focus"),
    [
        (':place[A]{page=1 x=0.5 y=0.5 doc="Ansicht Nord.pdf"}', [PLAN], "Grundriss_EG.pdf"),
        (NAMED, [PLAN, SECTION], None),
        (NAMED, [], "Grundriss_EG.pdf"),
        ("Die Tür bei A ist T30.", [PLAN], "Grundriss_EG.pdf"),
    ],
)
def test_a_place_on_no_document_looked_at_this_turn_lands_nowhere(registry, text, held, focus):
    assert place_answer_places(text, _held(*held), focus=focus) == 0
    assert _cards(registry) == []


def test_without_an_open_document_the_one_document_looked_at_holds_the_places(registry):
    assert place_answer_places(NAMED, _held(SECTION), focus=None) == 2
    [card] = _cards(registry)
    assert card["document"] == SECTION


@pytest.mark.parametrize(
    "item",
    [
        {"origin": "reference", "letter": "A", "page": 1, "scope": "point", "point": [0.1, 0.1]},
        {"origin": "look", "letter": "A", "page": 1, "scope": "point", "point": [0.1, 0.1]},
        {"origin": "answer", "letter": "AB", "page": 1, "scope": "point", "point": [0.1, 0.1]},
    ],
)
def test_only_a_place_the_answer_is_about_has_a_letter(item):
    with pytest.raises(ValidationError):
        LookItem.model_validate(item)


FRAMED = SimpleNamespace(page=2, box=(0.3, 0.4, 0.1, 0.05))


def test_an_answer_that_names_no_place_keeps_the_place_the_question_framed_without_a_letter(registry):
    assert place_answer_places("Das ist die Küche, 17,77 m².", _held(PLAN), "Grundriss_EG.pdf", FRAMED) == 1
    [card] = _cards(registry)
    [asked] = card["items"]
    assert card["document"] == PLAN
    assert (asked["origin"], asked["page"], asked["scope"], asked["region"]) == (
        "answer",
        2,
        "region",
        [0.3, 0.4, 0.1, 0.05],
    )
    assert "letter" not in asked and asked["where"]


def test_an_answer_that_names_its_places_keeps_only_those(registry):
    assert place_answer_places(NAMED, _held(PLAN), "Grundriss_EG.pdf", FRAMED) == 2
    [card] = _cards(registry)
    assert [item.get("letter") for item in card["items"]] == ["A", "B"]


def test_the_framed_place_lands_only_on_the_document_it_was_framed_on(registry):
    assert place_answer_places("Das ist die Küche.", _held(SECTION), "Grundriss_EG.pdf", FRAMED) == 0
    assert _cards(registry) == []


def test_a_place_keeps_the_revision_its_document_was_looked_at_on(registry):
    held = [
        {
            "document": PLAN,
            "item": {"origin": "look", "page": 2, "frame": "page", "scope": "overview", "revision_id": "v2"},
        }
    ]

    assert place_answer_places(NAMED, held, focus="Grundriss_EG.pdf") == 2
    [card] = _cards(registry)
    assert [item["revision_id"] for item in card["items"]] == ["v2", "v2"]
