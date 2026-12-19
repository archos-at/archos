from __future__ import annotations

from dataclasses import replace

from agent.common.binding_periods import history_lines
from agent.common.binding_periods import on_day
from agent.common.edition_bindings import EditionBinding
from agent.common.edition_bindings import EditionBindings
from agent.common.edition_bindings import Transition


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


def test_the_history_lists_each_edition_once_with_its_span_and_a_change_without_a_rule_reads_it_in_the_law():
    lines = history_lines((OLD, NEW), "West")

    assert lines == [
        "Editions in West by period:",
        "- Edition April 2019: from 2020-06-01 to 2026-07-15, by § 38 idF 102/2022",
        "- Edition May 2023: since 2026-07-16, by § 43",
        "Procedures pending at each change:",
        "- 2026-07-16: the binding data holds no transitional provision for this change; Building Ordinance "
        'states it: call-operation {"name":"law-lookup","input":{"question":"Schlussbestimmungen, Inkrafttreten '
        'und Übergangsbestimmungen für anhängige Verfahren","instrument":"Building Ordinance","jurisdiction":"West"}}',
    ]


def test_a_change_by_a_law_no_longer_in_force_reads_its_transitional_rule_as_of_the_change():
    later = replace(NEW, bindings=(replace(NEW.bindings[0], until="2027-12-31"),))

    assert history_lines((OLD, later), "West")[-1].endswith('"jurisdiction":"West","as_of":"2026-07-16"}}')


def _started(rule: Transition) -> EditionBindings:
    return replace(NEW, bindings=(replace(NEW.bindings[0], transition=rule),))


def test_a_rule_keeping_pending_procedures_names_the_earlier_edition_and_reads_it_as_of_the_change():
    lines = history_lines((OLD, _started(Transition("keep_earlier", "2026-07-07", "§ 46 Abs. 4 BO"))), "West")

    assert lines[-1] == (
        "- 2026-07-07: procedures pending then stay on Edition April 2019, by § 46 Abs. 4 BO: "
        'call-operation {"name":"law-lookup","input":{"question":"§ 46 Abs. 4 BO",'
        '"instrument":"§ 46 Abs. 4 BO","jurisdiction":"West","as_of":"2026-07-16"}}'
    )
    assert (
        "take Edition May 2023"
        in history_lines((OLD, _started(Transition("take_new", "2026-07-16", "§ 9"))), "West")[-1]
    )


def test_a_rule_in_an_amending_act_is_named_without_a_call_law_lookup_cannot_answer():
    lines = history_lines((OLD, _started(Transition("keep_earlier", "2026-07-15", "Art. II LGBl. 26/2026"))), "West")

    assert lines[-1].startswith(
        "- 2026-07-15: procedures pending then stay on Edition April 2019, by Art. II LGBl. 26/2026: "
    )
    assert "call-operation" not in lines[-1]


def test_an_amending_act_without_a_rule_is_named_and_gets_no_call():
    lines = history_lines((OLD, _started(Transition("no_rule", "2026-07-16", "Art. II LGBl. 70/2025"))), "West")

    assert lines[-1] == "- 2026-07-16: Art. II LGBl. 70/2025 sets no rule for procedures pending then"


def test_the_rule_is_read_from_the_relation_that_started_a_run_of_periods():
    later = replace(OLD.periods[1], transition=Transition("take_new", "2022-12-21", "§ 50"))
    first = replace(OLD.periods[0], transition=Transition("keep_earlier", "2020-06-01", "§ 49"))
    (binding,) = on_day(replace(OLD, periods=(first, later)), "2026-03-01").bindings

    assert binding.transition == first.transition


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
                "bindings": [
                    {
                        **binding,
                        "since": "2026-07-16",
                        "transition": {
                            "pending": "keep_earlier",
                            "pendingOn": "2026-07-07",
                            "provision": "§ 46 Abs. 4",
                        },
                    },
                    {**binding, "since": "2026-07-16", "transition": {"pending": "maybe", "pendingOn": "x"}},
                ],
            }
        ]
    )

    assert [binding.transition for binding in edition.bindings] == [
        Transition("keep_earlier", "2026-07-07", "§ 46 Abs. 4"),
        None,
    ]
    assert edition.periods == (
        EditionBinding("West", "work:bto", "Building Ordinance", since="2020-06-01", until="2026-07-15"),
    )
