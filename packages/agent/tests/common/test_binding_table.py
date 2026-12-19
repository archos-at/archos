from __future__ import annotations

from dataclasses import replace

import pytest

from agent.common.binding_table import asks_which_edition_binds
from agent.common.binding_table import binding_lead
from agent.common.binding_table import deviation_calls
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
        "- Westland: Ausgabe April 2019, binding since 2022-01-01 by § 11 Abs. 1 WTO, "
        "with deviations (§ 11 Abs. 2 bis 8 WTO)\n"
        "The deviations' wording: call-operation "
        '{"name":"law-lookup","input":{"question":"§ 11 Abs. 2 bis 8 WTO","instrument":"§ 11 Abs. 2 bis 8 WTO",'
        '"jurisdiction":"Westland"}}\n\n'
    )


@pytest.mark.parametrize(
    "question",
    ["Welche Fluchtweglänge gilt nach OIB-Richtlinie 2?", "Welche Ausgabe der OIB-Richtlinie 9 gilt?"],
)
def test_any_other_question_has_no_lead(question):
    with door_editions(EDITIONS):
        assert binding_lead(question) == ""


def test_a_deviation_in_a_paragraph_gets_its_reading_call_and_one_in_an_annex_says_where_it_stands():
    binding = EditionBinding(
        "Salzburg",
        "work:sbtv",
        "Building Technology Ordinance",
        until="2026-08-31",
        deviations=("§ 2 Abs. 2 BTV", "Anlage 1 Teil A BTV idF LGBl. 78/2021"),
    )

    paragraph, annex = deviation_calls([EditionBindings("edition:code-2-2019", "Edition April 2019", (binding,))])

    assert paragraph.endswith(
        'call-operation {"name":"law-lookup","input":{"question":"§ 2 Abs. 2 BTV","instrument":"§ 2 Abs. 2 BTV",'
        '"jurisdiction":"Salzburg","as_of":"2026-08-31"}}'
    )
    assert "call-operation" not in annex
    assert "Anlage 1 Teil A BTV idF LGBl. 78/2021 is not a § of consolidated law" in annex


def _segmented() -> EditionBindings:
    first = EditionBinding(
        "West",
        "work:bto",
        "Building Ordinance",
        address="§ 38 idF 61/2020",
        since="2020-06-01",
        until="2026-07-15",
        deviations=("§ 38 Abs. 1 lit. b Z 1 BO idF 61/2020",),
    )
    later = replace(first, address="§ 38 idF 102/2022", since="2022-12-21", deviations=())
    return EditionBindings("edition:code-2-2019", "Edition April 2019", (first,), periods=(later,))


def test_a_deviation_is_read_on_the_last_day_of_the_law_it_names_not_of_the_whole_run():
    edition = _segmented()

    assert edition.law_until(edition.bindings[0]) == "2022-12-20"
    assert deviation_calls([edition])[0].endswith('"jurisdiction":"West","as_of":"2022-12-20"}}')
    assert deviation_calls([edition], "2021-06-01")[0].endswith('"as_of":"2021-06-01"}}')


def test_a_law_still_in_force_is_read_today():
    edition = _segmented()
    current = replace(edition.bindings[0], since="2022-12-21", until=None)
    earlier = replace(edition.bindings[0], since="2020-06-01", until="2022-12-20")

    assert replace(edition, bindings=(current,), periods=(earlier,)).law_until(current) is None
