from __future__ import annotations

import pytest

from agent.common.binding_table import asks_which_edition_binds
from agent.common.binding_table import binding_lead
from agent.common.binding_table import family_in
from agent.common.edition_bindings import EditionBinding
from agent.common.edition_bindings import EditionBindings
from agent.common.knowledge_context import door_editions

EDITIONS = (
    EditionBindings(
        "edition:oib-rl-2-2019",
        "Ausgabe April 2019",
        (
            EditionBinding(
                "Westland",
                "work:wto",
                "WTO",
                address="§ 11 Abs. 1 WTO",
                since="2022-01-01",
                deviations=("§ 11 Abs. 2 bis 8 WTO",),
            ),
        ),
        designation="OIB-Richtlinie 2",
    ),
    EditionBindings(
        "edition:oib-rl-2-2023",
        "Ausgabe Mai 2023",
        (EditionBinding("Eastland", "work:eto", "ETO", address="§ 1 ETO", since="2024-02-23"),),
        designation="OIB-Richtlinie 2",
    ),
    EditionBindings(
        "edition:oib-rl-2-1-2023",
        "Ausgabe Mai 2023",
        (EditionBinding("Eastland", "work:eto", "ETO"),),
        designation="OIB-Richtlinie 2.1",
    ),
    EditionBindings("edition:oib-rl-2-erlaeuterungen-2023", "Erläuterungen", interprets="edition:oib-rl-2-2023"),
)


@pytest.mark.parametrize(
    ("question", "asks"),
    [
        ("Welche Ausgabe der OIB-Richtlinie 2 ist verbindlich?", True),
        ("Which edition of OIB 2 applies in Eastland?", True),
        ("Welche Fluchtweglänge gilt nach OIB-Richtlinie 2?", False),
        ("Brandabschnitt Ausgabe 2023", False),
    ],
)
def test_only_a_question_about_which_edition_binds_counts(question, asks):
    assert asks_which_edition_binds(question) is asks


def test_the_family_named_is_the_longest_and_a_commentary_is_not_one():
    with door_editions(EDITIONS):
        own = family_in("Welche Ausgabe der OIB-Richtlinie 2.1 gilt?", EDITIONS)
        plain = family_in("Welche Ausgabe der OIB-Richtlinie 2 gilt?", EDITIONS)

    assert [edition.edition_id for edition in own] == ["edition:oib-rl-2-1-2023"]
    assert [edition.edition_id for edition in plain] == ["edition:oib-rl-2-2019", "edition:oib-rl-2-2023"]


def test_a_binding_question_is_led_by_one_line_per_land():
    with door_editions(EDITIONS):
        lead = binding_lead("Welche Ausgabe der OIB-Richtlinie 2 ist verbindlich?")

    assert lead.startswith("Which edition of OIB-Richtlinie 2 binds, by Land. ")
    assert lead.endswith(
        ":\n- Eastland: Ausgabe Mai 2023, binding since 2024-02-23 by § 1 ETO\n"
        "- Westland: Ausgabe April 2019, binding since 2022-01-01 by § 11 Abs. 1 WTO; "
        "§ 11 Abs. 2 bis 8 WTO deviates from it\n\n"
    )


@pytest.mark.parametrize(
    "question",
    ["Welche Fluchtweglänge gilt nach OIB-Richtlinie 2?", "Welche Ausgabe der OIB-Richtlinie 9 gilt?"],
)
def test_any_other_question_has_no_lead(question):
    with door_editions(EDITIONS):
        assert binding_lead(question) == ""
