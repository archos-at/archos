from __future__ import annotations

from agent.common.binding_periods import history_lines
from agent.common.binding_periods import on_day
from agent.common.edition_bindings import EditionBinding
from agent.common.edition_bindings import EditionBindings


def _law(address: str, since: str, until: str | None = None) -> EditionBinding:
    return EditionBinding("West", "work:bto", "Building Ordinance", address=address, since=since, until=until)


OLD = EditionBindings(
    "edition:code-2-2019",
    "Edition April 2019",
    periods=(
        _law("§ 38 idF 61/2020", "2020-06-01", "2022-12-20"),
        _law("§ 38 idF 102/2022", "2022-12-21", "2026-07-15"),
    ),
    designation="Code 2",
)
NEW = EditionBindings("edition:code-2-2023", "Edition May 2023", (_law("§ 43", "2026-07-16"),), designation="Code 2")


def test_a_past_day_reads_the_period_that_held_it_dated_by_its_whole_run():
    (binding,) = on_day(OLD, "2026-03-01").bindings

    assert binding.address == "§ 38 idF 102/2022"
    assert (binding.since, binding.until) == ("2020-06-01", "2026-07-15")
    assert on_day(NEW, "2026-03-01").bindings == ()


def test_the_last_day_still_binds_and_the_next_does_not():
    assert on_day(OLD, "2026-07-15").bindings
    assert not on_day(OLD, "2026-07-16").bindings
    assert on_day(NEW, "2026-07-16").bindings


def test_a_binding_on_the_day_keeps_its_run_and_an_earlier_period_of_it_takes_its_own_law():
    renewed = EditionBindings(
        "edition:code-2-2023",
        "Edition May 2023",
        (_law("§ 3 idF 73/2026", "2025-03-20"),),
        periods=(_law("§ 3 idF 41/2025", "2025-03-20", "2026-12-17"),),
    )

    assert on_day(renewed, "2026-01-01").bindings[0].address == "§ 3 idF 41/2025"
    assert on_day(renewed, "2026-12-19").bindings[0].address == "§ 3 idF 73/2026"


def test_the_history_lists_each_edition_once_with_its_span_and_where_transitional_rules_are_read():
    lines = history_lines((OLD, NEW), "West")

    assert lines[:3] == [
        "Editions in West by period:",
        "- Edition April 2019: from 2020-06-01 to 2026-07-15, by § 38 idF 102/2022",
        "- Edition May 2023: since 2026-07-16, by § 43",
    ]
    assert lines[3].startswith("The binding data holds no transitional provisions; ")
    assert lines[3].endswith(
        'call-operation {"name":"law-lookup","input":{"question":"transitional provisions for pending procedures",'
        '"instrument":"Building Ordinance","jurisdiction":"West"}}'
    )


def test_one_edition_alone_has_no_history():
    assert history_lines((NEW,), "West") == []
    assert history_lines((OLD, NEW), "East") == []


def test_the_periods_and_last_days_are_read_from_the_wire():
    from agent.common.edition_bindings import parse_editions

    binding = {"territory": "West", "workId": "work:bto", "title": "Building Ordinance", "since": "2020-06-01"}
    (edition,) = parse_editions(
        [
            {
                "editionId": "edition:code-2-2019",
                "label": "Edition April 2019",
                "periods": [{**binding, "until": "2026-07-15"}],
            }
        ]
    )

    assert edition.bindings == ()
    assert edition.periods == (
        EditionBinding("West", "work:bto", "Building Ordinance", since="2020-06-01", until="2026-07-15"),
    )
