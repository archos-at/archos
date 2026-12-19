from __future__ import annotations

import pytest

from agent.common.edition_bindings import EditionBinding
from agent.common.edition_bindings import EditionBindings
from agent.common.knowledge_context import door_editions
from agent.knowledge.law_lookup.address import parse_address
from agent.knowledge.law_lookup.edition_in_force import edition_in_force_answer
from agent.knowledge.law_lookup.source import law_source

_LAW = law_source("at-ris")


def _bound(*lands: str) -> tuple[EditionBinding, ...]:
    return tuple(
        EditionBinding(territory=land, work_id="work:bautechnik", title="Bautechnikverordnung") for land in lands
    )


_EDITIONS = (
    EditionBindings("edition:oib-rl-2-2019", "Ausgabe April 2019", _bound("Burgenland", "Steiermark", "Vorarlberg")),
    EditionBindings("edition:oib-rl-2-2023", "Ausgabe Mai 2023", _bound("Kärnten", "Tirol", "Wien")),
)


@pytest.mark.parametrize(
    ("said", "land"),
    [
        ("Vienna", "Wien"),
        ("Lower Austria", "Niederösterreich"),
        ("NÖ", "Niederösterreich"),
        ("Upper Austria", "Oberösterreich"),
        ("OÖ", "Oberösterreich"),
        ("Styria", "Steiermark"),
        ("Stmk", "Steiermark"),
        ("Carinthia", "Kärnten"),
        ("Tyrol", "Tirol"),
        ("Salzburg", "Salzburg"),
        ("Vorarlberg", "Vorarlberg"),
        ("Burgenland", "Burgenland"),
        ("Wien", "Wien"),
    ],
)
def test_a_land_is_resolved_by_its_english_name_or_abbreviation(said, land):
    assert parse_address(f"Parking rules in {said}?", "", "", _LAW).territory == land
    assert parse_address("Parking rules?", "", said, _LAW).territory == land


def test_an_alias_inside_another_word_names_no_land():
    assert parse_address("Which phenoe aspect is meant?", "", "", _LAW).territory == ""


def test_which_edition_of_oib_2_applies_in_vienna_is_answered_from_the_bindings():
    question = "Which edition of OIB-Richtlinie 2 applies in Vienna?"
    with door_editions(_EDITIONS):
        address = parse_address(question, "", "", _LAW)
        answer = edition_in_force_answer(question, address, as_of="")

    assert address.territory == "Wien"
    assert "In Wien the edition in force is Ausgabe Mai 2023, binding by Bautechnikverordnung." in answer.text


@pytest.mark.parametrize(
    ("question", "lands"),
    [
        ("Welche Ausgabe gilt in Wien und Ktn.?", ("Wien", "Kärnten")),
        ("Welche Ausgabe gilt nach der Kärntner und der steirischen Verordnung?", ("Kärnten", "Steiermark")),
        ("Welche Ausgabe gilt nach dem burgenländischen Recht und in Vlbg.?", ("Burgenland", "Vorarlberg")),
        ("Welche Ausgabe gilt nach der Wiener BTV und der Steiermärkischen BTV?", ("Wien", "Steiermark")),
    ],
)
def test_every_land_named_by_its_short_form_or_adjective_is_read(question, lands):
    assert parse_address(question, "", "", _LAW).territories == lands


@pytest.mark.parametrize(
    ("question", "lands"),
    [
        ("Welche Ausgabe der OIB-Richtlinie 2 gilt in Tirol und Wien?", ("Tirol", "Wien")),
        ("Welche Ausgabe der OIB-Richtlinie 2 gilt in Tirol?", ("Tirol",)),
        ("Welche Ausgabe der OIB-Richtlinie 2 gilt?", ("Wien",)),
    ],
)
def test_the_lands_the_question_names_come_in_its_order_and_the_jurisdiction_only_when_it_names_none(question, lands):
    assert parse_address(question, "", "Wien", _LAW).territories == lands


def test_the_land_the_question_names_is_answered_not_the_jurisdiction_argument():
    question = "Welche Ausgabe der OIB-Richtlinie 2 gilt in Tirol?"
    with door_editions(_EDITIONS):
        answer = edition_in_force_answer(question, parse_address(question, "", "Wien", _LAW), as_of="")

    assert answer is not None
    assert "In Tirol the edition in force is" in answer.text
    assert "Wien" not in answer.text
