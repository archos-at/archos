import pytest
from pydantic import ValidationError

from agent.cards.look_card import LookCard
from agent.drawings.sheet_count import MAX_LISTED
from agent.drawings.sheet_count import Count
from agent.tools.look.cards import place_answer_places
from agent.tools.look.counts import RINGED
from agent.tools.look.counts import note_count
from agent.tools.look.counts import place_counts
from agent.tools.look.counts import take_counts

PLAN_ID = "11111111-0000-4000-8000-000000000001"
PLAN = {"id": PLAN_ID, "name": "EG_Elektro.pdf", "shelf": "stored"}
SOCKETS = Count(
    1,
    None,
    ((0.1, 0.2, 0.01, 0.01), (0.3, 0.2, 0.01, 0.01)),
    2,
    unsure=((0.5, 0.6, 0.01, 0.01),),
    within=(0.0, 0.0, 1.0, 1.0),
    looked_for="Steckdose",
)


def _cards(registry) -> list[dict]:
    return [card for card in registry.snapshot() if card["type"] == "look"]


def test_a_count_the_answer_states_lands_on_its_documents_card_with_a_ring_per_place(registry):
    assert note_count(PLAN_ID, "EG_Elektro.pdf", SOCKETS)

    assert place_counts("Auf dem Plan sind 2 Steckdosen, eine weitere ist zu prüfen.", take_counts()) == 1
    [card] = _cards(registry)
    assert card["document"] == PLAN and card["items"] == []
    [count] = card["counts"]
    assert (count["page"], count["what"], count["total"], count["unsure"]) == (1, "Steckdose", 2, 1)
    assert "within" not in count
    assert [ring.get("unsure", False) for ring in count["rings"]] == [False, False, True]
    assert count["rings"][0]["region"] == [0.1, 0.2, 0.01, 0.01]


@pytest.mark.parametrize("said", ["Es sind 3 Steckdosen, eine davon unsicher.", "Ich zähle 2 sichere Steckdosen."])
def test_the_sure_number_or_sure_and_unsure_together_is_a_stated_count(registry, said):
    note_count(PLAN_ID, "EG_Elektro.pdf", SOCKETS)

    assert place_counts(said, take_counts()) == 1


@pytest.mark.parametrize(
    "said", ["Ich habe nachgesehen: keine Angabe zu Steckdosen.", "Der Raum misst 2,5 m.", "Maßstab 1:20."]
)
def test_a_count_the_answer_does_not_state_keeps_no_rings(registry, said):
    note_count(PLAN_ID, "EG_Elektro.pdf", SOCKETS)

    assert place_counts(said, take_counts()) == 0
    assert _cards(registry) == []


def test_a_count_in_words_is_a_stated_count(registry):
    note_count(PLAN_ID, "EG_Elektro.pdf", SOCKETS)

    assert place_counts("Ich sehe zwei Steckdosen.", take_counts()) == 1


@pytest.mark.parametrize(
    "said",
    [
        "Raum 2 hat Steckdosen.",
        "Auf Seite 2 sind 6 Steckdosen.",
        "Plan 2 zeigt das Erdgeschoss. Dort sind 6 Steckdosen.",
        "Im 2. OG sind 6 Steckdosen.",
    ],
)
def test_a_page_storey_or_other_number_beside_the_count_is_no_stated_count(registry, said):
    note_count(PLAN_ID, "EG_Elektro.pdf", SOCKETS)

    assert place_counts(said, take_counts()) == 0


POINTED_AT = (0.7, 0.7, 0.01, 0.01)


def test_the_symbol_pointed_at_is_ringed_first_when_the_answer_counts_it(registry):
    note_count(PLAN_ID, "EG_Elektro.pdf", Count(1, POINTED_AT, SOCKETS.boxes, 2, looked_for="Steckdose"))

    assert place_counts("Mit der gezeigten sind es 3 Steckdosen.", take_counts()) == 1
    [count] = _cards(registry)[0]["counts"]
    assert count["total"] == 3
    assert [ring["region"] for ring in count["rings"]][:2] == [list(POINTED_AT), [0.1, 0.2, 0.01, 0.01]]


@pytest.mark.parametrize(("said", "landed"), [("Es sind 3 Steckdosen.", 0), ("Es sind 2 Steckdosen.", 1)])
def test_a_legend_sample_pointed_at_is_never_counted_or_ringed(registry, said, landed):
    sample = Count(1, POINTED_AT, SOCKETS.boxes, 2, looked_for="Steckdose", example_in_legend=True)
    note_count(PLAN_ID, "EG_Elektro.pdf", sample)

    assert place_counts(said, take_counts()) == landed
    rings = [ring["region"] for card in _cards(registry) for ring in card["counts"][0]["rings"]]
    assert list(POINTED_AT) not in rings


def test_a_count_made_again_replaces_the_first_and_two_counts_summed_both_land(registry):
    doors = Count(2, None, ((0.4, 0.4, 0.02, 0.02),) * 3, 3, looked_for="Tür")
    note_count(PLAN_ID, "EG_Elektro.pdf", Count(1, None, ((0.1, 0.1, 0.01, 0.01),), 1, looked_for="Steckdose"))
    note_count(PLAN_ID, "EG_Elektro.pdf", SOCKETS)
    note_count(PLAN_ID, "EG_Elektro.pdf", doors)

    assert place_counts("Zusammen 5: Steckdosen und Türen.", take_counts()) == 2
    [card] = _cards(registry)
    assert [count["total"] for count in card["counts"]] == [2, 3]


def test_a_count_with_no_place_or_on_no_workspace_document_is_not_held(registry):
    assert not note_count(PLAN_ID, "EG_Elektro.pdf", Count(1, None, (), 0, looked_for="Steckdose"))
    assert not note_count("", "EG_Elektro.pdf", SOCKETS)

    assert take_counts() == []


def test_counts_join_the_card_that_holds_the_answers_letters(registry):
    look = {"origin": "look", "page": 1, "frame": "page", "scope": "overview"}
    place_answer_places(":place[A]{page=1 x=0.1 y=0.2}", [{"document": PLAN, "item": look}], focus="EG_Elektro.pdf")
    note_count(PLAN_ID, "EG_Elektro.pdf", SOCKETS)

    place_counts("2 Steckdosen, die erste bei (A).", take_counts())

    [card] = _cards(registry)
    assert [item["letter"] for item in card["items"]] == ["A"] and len(card["counts"]) == 1


def test_a_look_card_holds_a_place_or_a_count():
    with pytest.raises(ValidationError, match="a place or a count"):
        LookCard.model_validate({"type": "look", "document": PLAN, "items": []})


def test_a_count_keeps_the_revision_it_counted_so_its_rings_stay_on_that_revision(registry):
    note_count(PLAN_ID, "EG_Elektro.pdf", SOCKETS, "v2")

    place_counts("Auf dem Plan sind 2 Steckdosen, eine weitere ist zu prüfen.", take_counts())
    [card] = _cards(registry)
    assert card["counts"][0]["revision_id"] == "v2"


def test_a_count_past_what_a_card_can_hold_promises_no_rings(registry):
    kinds = ["Steckdose", "Schalter", "Leuchte", "Melder"]
    for kind in kinds:
        assert note_count(PLAN_ID, "EG_Elektro.pdf", Count(1, None, SOCKETS.boxes, 2, looked_for=kind))

    assert note_count(PLAN_ID, "EG_Elektro.pdf", Count(1, None, SOCKETS.boxes, 2, looked_for="Dose")) == ""
    assert note_count(PLAN_ID, "EG_Elektro.pdf", Count(1, None, SOCKETS.boxes, 2, looked_for="Melder"))


def test_a_count_that_listed_fewer_places_than_it_found_says_only_those_are_ringed(registry):
    listed = tuple((0.001 * i, 0.5, 0.001, 0.001) for i in range(200))
    said = note_count(PLAN_ID, "EG_Elektro.pdf", Count(1, None, listed, 250, looked_for="Steckdose"))

    assert said.startswith("Only some of the places found are ringed")
    assert "Every place" not in said


def test_a_count_whose_places_to_check_were_cut_says_only_some_are_ringed(registry):
    unsure = tuple((0.001 * i, 0.7, 0.001, 0.001) for i in range(MAX_LISTED))
    said = note_count(
        PLAN_ID, "EG_Elektro.pdf", Count(1, None, SOCKETS.boxes, 2, unsure=unsure, looked_for="Steckdose")
    )

    assert said.startswith("Only some of the places found are ringed")


def test_a_count_with_the_symbol_pointed_at_says_every_place_is_ringed_and_names_no_number(registry):
    said = note_count(PLAN_ID, "EG_Elektro.pdf", Count(1, POINTED_AT, SOCKETS.boxes, 2, looked_for="Steckdose"))

    assert said == RINGED
    assert not any(ch.isdigit() for ch in said)
