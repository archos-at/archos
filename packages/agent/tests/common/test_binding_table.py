from __future__ import annotations

from dataclasses import replace

from agent.common.binding_table import deviation_calls
from agent.common.binding_table import family_choices
from agent.common.binding_table import family_for
from agent.common.edition_bindings import EditionBinding
from agent.common.edition_bindings import EditionBindings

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


def test_a_work_is_matched_by_its_designation_folded_or_its_short_name():
    own = family_for("OIB-Richtlinie 2.1", EDITIONS)
    plain = family_for("OIB-RL 2", EDITIONS)

    assert [edition.edition_id for edition in own] == ["edition:oib-rl-2-1-2023"]
    assert [edition.edition_id for edition in plain] == ["edition:oib-rl-2-2019", "edition:oib-rl-2-2023"]
    assert family_for("Unbekannt", EDITIONS) == ()
    assert family_choices(EDITIONS) == ["OIB-Richtlinie 2", "OIB-Richtlinie 2.1"]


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
        'call-operation {"name":"law-lookup","input":{"instrument":"Building Technology Ordinance",'
        '"provisions":["§ 2 Abs. 2 BTV"],"jurisdiction":"Salzburg","as_of":"2026-08-31"}}'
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
