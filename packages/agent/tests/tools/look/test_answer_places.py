from types import SimpleNamespace

import pytest
from langchain_core.messages import AIMessage
from langchain_core.messages import HumanMessage
from pydantic import ValidationError

from agent.cards.look_card import LookItem
from agent.tools.look.cards import ANSWER_LOOKS
from agent.tools.look.cards import earlier_looks
from agent.tools.look.cards import kept_looks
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


FOLLOW_UP = "Die Tür daneben :place[A]{page=2 x=0.3 y=0.2 w=0.05 h=0.1} ist T30."


def _look(document: dict, page: int, revision: str) -> dict:
    item = {"origin": "look", "page": page, "frame": "page", "scope": "overview", "revision_id": revision}
    return {"document": document, "item": item}


def _answered(*turns: list[dict]) -> list:
    return [
        message
        for held in turns
        for message in (HumanMessage("?"), AIMessage("…", response_metadata={ANSWER_LOOKS: kept_looks(held)}))
    ]


def test_an_answer_keeps_the_newest_look_of_each_page_it_looked_at():
    gesture = {"document": PLAN, "item": {"origin": "reference", "page": 2, "frame": "page", "scope": "point"}}
    held = [_look(PLAN, 2, "v1"), gesture, _look(PLAN, 2, "v2"), _look(SECTION, 1, "s1")]

    assert kept_looks(held) == [
        {"document": PLAN, "page": 2, "revision_id": "v2"},
        {"document": SECTION, "page": 1, "revision_id": "s1"},
    ]


def test_a_follow_up_lands_its_places_on_the_newest_look_an_earlier_turn_held_of_that_page(registry):
    earlier = earlier_looks(_answered([_look(PLAN, 2, "v1")], [_look(SECTION, 1, "s1")], [_look(PLAN, 2, "v2")]))

    assert place_answer_places(FOLLOW_UP, [], focus="Grundriss_EG.pdf", earlier=earlier) == 1
    [card] = _cards(registry)
    [door] = card["items"]
    assert card["document"] == PLAN
    assert (door["letter"], door["page"], door["revision_id"]) == ("A", 2, "v2")


def test_this_turns_look_of_the_page_outranks_an_earlier_one(registry):
    earlier = earlier_looks(_answered([_look(PLAN, 2, "v1")]))

    assert place_answer_places(FOLLOW_UP, [_look(PLAN, 2, "v3")], focus="Grundriss_EG.pdf", earlier=earlier) == 1
    [card] = _cards(registry)
    assert [item["revision_id"] for item in card["items"]] == ["v3"]


def test_an_earlier_look_of_the_page_outranks_this_turns_look_of_another_page(registry):
    earlier = earlier_looks(_answered([_look(PLAN, 2, "B")]))

    assert place_answer_places(FOLLOW_UP, [_look(PLAN, 5, "C")], focus="Grundriss_EG.pdf", earlier=earlier) == 1
    [card] = _cards(registry)
    assert [item["revision_id"] for item in card["items"]] == ["B"]


OTHER_PLAN = {**PLAN, "id": "11111111-0000-4000-8000-0000000000a1"}


def test_a_follow_up_place_lands_on_the_open_document_not_on_another_with_its_file_name(registry):
    earlier = earlier_looks(_answered([_look(OTHER_PLAN, 2, "a1")]))

    held = [_look(PLAN, 5, "b1")]
    assert place_answer_places(FOLLOW_UP, held, focus="Grundriss_EG.pdf", earlier=earlier, focus_id=PLAN["id"]) == 1
    [card] = _cards(registry)
    assert card["document"] == PLAN
    assert [item["revision_id"] for item in card["items"]] == ["b1"]


def test_the_open_documents_own_earlier_look_of_the_page_still_outranks_its_look_of_another_page(registry):
    earlier = earlier_looks(_answered([_look(OTHER_PLAN, 2, "a1"), _look(PLAN, 2, "b0")]))

    held = [_look(PLAN, 5, "b1")]
    assert place_answer_places(FOLLOW_UP, held, focus="Grundriss_EG.pdf", earlier=earlier, focus_id=PLAN["id"]) == 1
    [card] = _cards(registry)
    assert card["document"] == PLAN
    assert [item["revision_id"] for item in card["items"]] == ["b0"]


@pytest.mark.parametrize(
    ("text", "focus"),
    [
        (":place[A]{page=3 x=0.3 y=0.2}", "Grundriss_EG.pdf"),
        (':place[A]{page=2 x=0.3 y=0.2 doc="Ansicht Nord.pdf"}', "Grundriss_EG.pdf"),
        (":place[A]{page=2 x=0.3 y=0.2}", "Grundriss_OG.pdf"),
    ],
)
def test_a_follow_up_place_on_a_page_no_turn_looked_at_lands_nowhere(registry, text, focus):
    earlier = earlier_looks(_answered([_look(PLAN, 2, "v1")]))

    assert place_answer_places(text, [], focus=focus, earlier=earlier) == 0
    assert _cards(registry) == []


def test_looks_kept_in_a_shape_this_code_does_not_write_are_ignored():
    odd = AIMessage("…", response_metadata={ANSWER_LOOKS: [{"page": "2"}, "Grundriss", {"document": PLAN}]})

    assert earlier_looks([odd, AIMessage("…", response_metadata={ANSWER_LOOKS: "x"}), AIMessage("…")]) == []


UPPER_PLAN = {"id": "11111111-0000-4000-8000-000000000003", "name": "Grundriss_OG.pdf", "shelf": "stored"}
BESIDE = ("Grundriss_OG.pdf", UPPER_PLAN["id"])


def test_a_follow_up_with_no_open_document_lands_its_places_on_the_plan_beside_the_chat(registry):
    earlier = earlier_looks(_answered([_look(PLAN, 2, "e1")], [_look(UPPER_PLAN, 2, "o1")]))

    assert place_answer_places(FOLLOW_UP, [], earlier=earlier) == 0
    assert place_answer_places(FOLLOW_UP, [], earlier=earlier, beside=BESIDE) == 1
    [card] = _cards(registry)
    assert card["document"] == UPPER_PLAN
    assert [item["revision_id"] for item in card["items"]] == ["o1"]


def test_the_plan_beside_the_chat_never_outranks_the_open_document_or_the_one_a_place_names(registry):
    earlier = earlier_looks(_answered([_look(PLAN, 2, "e1")], [_look(UPPER_PLAN, 2, "o1")]))
    named = ':place[A]{page=2 x=0.3 y=0.2 doc="Grundriss_EG.pdf"}'

    focused = place_answer_places(
        FOLLOW_UP, [], focus="Grundriss_EG.pdf", earlier=earlier, focus_id=PLAN["id"], beside=BESIDE
    )
    assert focused == 1
    assert place_answer_places(named, [], earlier=earlier, beside=BESIDE) == 1
    assert {card["document"]["id"] for card in _cards(registry)} == {PLAN["id"]}


def test_a_plan_this_turn_looked_at_outranks_the_plan_beside_the_chat_an_earlier_turn_looked_at(registry):
    earlier = earlier_looks(_answered([_look(UPPER_PLAN, 2, "o1")]))

    assert place_answer_places(FOLLOW_UP, _held(SECTION), earlier=earlier, beside=BESIDE) == 1
    [card] = _cards(registry)
    assert card["document"] == SECTION


def test_a_place_on_a_page_of_the_plan_beside_the_chat_no_turn_looked_at_lands_nowhere(registry):
    earlier = earlier_looks(_answered([_look(PLAN, 2, "e1"), _look(SECTION, 2, "s1")]))

    assert place_answer_places(FOLLOW_UP, [], earlier=earlier, beside=BESIDE) == 0
    assert _cards(registry) == []
