from __future__ import annotations

from dataclasses import replace

import pytest
from agent_testing import law_lookup_portal as xa
from agent_testing.law_lookup_portal import CODE_URL

from agent.common.door_sources import door_sources
from agent.common.edition_bindings import EditionBinding
from agent.common.edition_bindings import EditionBindings
from agent.common.grounding_block import capturing_grounding_blocks
from agent.common.grounding_block import get_grounding_block
from agent.common.knowledge_context import door_editions
from agent.common.knowledge_context import get_turn_knowledge_context
from agent.common.knowledge_context import set_turn_knowledge_context

pytestmark = pytest.mark.asyncio

_ORDINANCE = "Southmark Building Technology Ordinance"


def _bound(territory: str, *, title: str = _ORDINANCE, address: str | None = None, since: str | None = None, **more):
    return EditionBinding(territory=territory, work_id="work:bto", title=title, address=address, since=since, **more)


_EDITIONS = (
    EditionBindings(
        "edition:code-4-2019", "Edition April 2019", (_bound("Northmark", title="Northmark Act"),), designation="Code 4"
    ),
    EditionBindings(
        "edition:code-4-2023",
        "Edition May 2023",
        (_bound("Southmark", address="§ 1 Abs. 1 BTO 2020, Gazette 73/2020", since="2020-09-01", source_url=CODE_URL),),
        designation="Code 4",
        title="Escape",
    ),
    EditionBindings(
        "edition:code-6-2025",
        "Edition September 2025",
        (_bound("Southmark", source_url="https://elsewhere.example/table"), _bound("Northmark", title="Northmark Act")),
        designation="Code 6",
    ),
)


async def _ask(question: str, *, site: str = "", editions=_EDITIONS, **args):
    portal = xa.Portal.with_codes()
    async with xa.session(portal) as lookup:
        if site:
            set_turn_knowledge_context(replace(get_turn_knowledge_context(), chains={site: ("XA", site)}))
        with door_editions(editions):
            return await lookup.call(question=question, **args), portal


async def test_which_edition_binds_is_read_from_the_binding_data_without_a_search():
    output, portal = await _ask("Which edition of Code 4 binds in Southmark?")

    assert (
        "In Southmark the edition in force is Code 4, Edition May 2023, binding since 2020-09-01 by "
        f"§ 1 Abs. 1 BTO 2020, Gazette 73/2020 ({_ORDINANCE}). No search was made."
    ) in output
    assert portal.searches == []
    assert portal.documents_requested == []


async def test_the_answer_is_the_same_every_time():
    first, _ = await _ask("Which edition of Code 4 binds in Southmark?")
    second, _ = await _ask("Which edition of Code 4 binds in Southmark?")

    assert first == second


async def test_the_edition_of_another_family_is_not_named():
    output, _ = await _ask("Which edition of Code 4 binds in Northmark?")

    assert "Edition April 2019" in output
    assert "September 2025" not in output


async def test_an_edition_question_with_a_provision_is_a_search():
    output, portal = await _ask(
        "Which edition binds? § 60 Code 4", instrument="§ 60 Building Code", jurisdiction="Southmark"
    )

    assert "the edition in force is" not in output
    assert portal.searches


async def _ask_with_sources(question: str):
    with capturing_grounding_blocks():
        output, _ = await _ask(question)
        block = get_grounding_block(output)
    return output, door_sources(block.hits) if block else []


async def test_the_law_that_makes_the_edition_binding_comes_as_a_source_to_cite():
    output, (source,) = await _ask_with_sources("Which edition of Code 4 binds in Southmark?")

    citation = f"{_ORDINANCE}, § 1 Abs. 1 BTO 2020, Gazette 73/2020"
    assert f'\ndocument "{_ORDINANCE}"' in output
    assert '\n[1] "§ 1 Abs. 1 BTO 2020, Gazette 73/2020"\n' in output
    assert source["citation"] == citation
    assert source["title"] == _ORDINANCE
    assert source["locus"] == "§ 1 Abs. 1 BTO 2020, Gazette 73/2020"
    assert source["workId"] == "work:bto"
    assert source["docClass"] == "law"
    assert source["url"] == CODE_URL
    assert "Code 4, Edition May 2023" in source["text"]
    assert "not the wording of the law" in source["statusNote"]


async def test_a_field_the_records_do_not_hold_is_left_out():
    output, (source,) = await _ask_with_sources("Which edition of Code 6 binds in Southmark?")

    assert f"the edition in force is Code 6, Edition September 2025, binding by {_ORDINANCE}. No search" in output
    assert "since" not in output
    assert "None" not in output
    assert source["citation"] == _ORDINANCE
    assert not {"locus", "url", "versionDate"} & set(source)


async def test_without_a_territory_every_binding_is_named_and_every_law_is_a_source():
    output, sources = await _ask_with_sources("Which edition of Code 4 is in force?")

    assert "No Land was named, so every Land is listed. No search was made.\nCode 4:\n" in output
    assert "- Northmark: Edition April 2019, binding by Northmark Act\n" in output
    assert "- Southmark: Edition May 2023, binding since 2020-09-01 by § 1 Abs. 1 BTO 2020, Gazette 73/2020\n" in output
    assert [source["title"] for source in sources] == ["Northmark Act", _ORDINANCE]


async def test_a_place_the_turn_assumes_does_not_narrow_the_answer_to_one_land():
    output, portal = await _ask("Which edition of Code 4 binds in every Land?", site="XA-S")

    assert (
        "No Land was named, so every Land is listed; the place this turn assumes is Southmark. No search was made."
    ) in output
    assert "- Northmark: Edition April 2019" in output
    assert "- Southmark: Edition May 2023" in output
    assert portal.searches == []


_DEVIATING = (
    EditionBindings(
        "edition:code-4-2019",
        "Edition April 2019",
        (_bound("Northmark", title="Northmark Act", address="§ 11 Abs. 1 NA", deviations=("§ 11 Abs. 2 bis 8 NA",)),),
        designation="Code 4",
    ),
)


async def test_a_land_that_deviates_says_by_which_provision_and_how_to_read_it():
    output, _ = await _ask("Which edition of Code 4 binds in Northmark?", editions=_DEVIATING, jurisdiction="Northmark")

    assert (
        "In Northmark the edition in force is Code 4, Edition April 2019, binding by § 11 Abs. 1 NA (Northmark Act), "
        "with deviations (§ 11 Abs. 2 bis 8 NA). No search was made."
    ) in output
    assert (
        "The deviations' wording: call-operation "
        '{"name":"law-lookup","input":{"question":"§ 11 Abs. 2 bis 8 NA","instrument":"§ 11 Abs. 2 bis 8 NA",'
        '"jurisdiction":"Northmark"}}'
    ) in output


_DATED = (
    EditionBindings(
        "edition:code-4-2019",
        "Edition April 2019",
        periods=(_bound("Southmark", address="§ 38 BTO", since="2020-06-01", until="2026-07-15"),),
        designation="Code 4",
    ),
    EditionBindings(
        "edition:code-4-2023",
        "Edition May 2023",
        (_bound("Southmark", address="§ 43 BTO", since="2026-07-16"),),
        designation="Code 4",
    ),
)


async def test_a_past_day_is_answered_from_the_binding_data_without_a_search():
    output, portal = await _ask(
        "Which edition of Code 4 bound in Southmark?", editions=_DATED, jurisdiction="Southmark", as_of="2026-03-01"
    )

    assert (
        "On 2026-03-01 the edition in force in Southmark was Code 4, Edition April 2019, binding from 2020-06-01 to "
        f"2026-07-15 by § 38 BTO ({_ORDINANCE}). No search was made."
    ) in output
    assert (
        "\nEditions in Southmark by period:\n- Edition April 2019: from 2020-06-01 to 2026-07-15, by § 38 BTO\n"
        in output
    )
    assert "- Edition May 2023: since 2026-07-16, by § 43 BTO\n" in output
    assert portal.searches == []


async def test_what_bound_before_is_answered_only_when_asked():
    asked, _ = await _ask("Which edition of Code 4 binds in Southmark, and which one before?", editions=_DATED)
    plain, _ = await _ask("Which edition of Code 4 binds in Southmark?", editions=_DATED)

    assert "Edition April 2019: from 2020-06-01 to 2026-07-15" in asked
    assert "by period" not in plain


async def test_a_land_without_a_record_on_the_day_is_named_as_unrecorded_never_as_bound_by_none():
    current_only = tuple(replace(edition, periods=()) for edition in _DATED) + (
        EditionBindings("edition:code-4-2019", "Edition April 2019", (_bound("Eastmark", since="2021-04-10"),)),
    )
    output, portal = await _ask(
        "Which edition of Code 4 bound in Southmark, and what before?",
        editions=current_only,
        jurisdiction="Southmark",
        as_of="2026-03-01",
    )

    assert (
        "The binding data holds no record of Code 4 in Southmark on 2026-03-01; that does not say none bound."
    ) in output
    assert "No edition binds" not in output
    assert "- Eastmark: Edition April 2019, binding since 2021-04-10" in output
    assert "The binding data holds no earlier edition of Code 4 in Southmark." in output
    assert portal.searches == []


async def test_every_land_on_a_day_names_the_lands_the_data_holds_no_record_for():
    northmark = EditionBindings("edition:code-4-2023", "Edition May 2023", (_bound("Northmark", since="2027-01-01"),))
    output, _ = await _ask("Which edition of Code 4 bound?", editions=(*_DATED, northmark), as_of="2026-03-01")

    assert "- Southmark: Edition April 2019, binding from 2020-06-01 to 2026-07-15" in output
    assert "The binding data holds no record on 2026-03-01 for Northmark." in output


async def test_every_land_named_is_answered_in_the_order_asked_and_one_without_a_record_says_so():
    northmark = EditionBindings(
        "edition:code-4-2023", "Edition May 2023", (_bound("Northmark", since="2027-01-01"),), designation="Code 4"
    )
    output, portal = await _ask(
        "Which edition of Code 4 bound in Northmark and in Southmark?",
        editions=(*_DATED, northmark),
        as_of="2026-03-01",
    )

    northmark_line = (
        "The binding data holds no record of Code 4 in Northmark on 2026-03-01; that does not say none bound."
    )
    southmark_line = "On 2026-03-01 the edition in force in Southmark was Code 4, Edition April 2019"
    assert northmark_line in output and southmark_line in output
    assert output.index(northmark_line) < output.index(southmark_line)
    assert portal.searches == []


@pytest.mark.parametrize(
    "question",
    [
        "Which edition of Code 4 binds in Southmark?",
        "Which edition of Code 4 is in force?",
        "Which edition of Code 6 binds in Northmark?",
    ],
)
async def test_no_internal_id_is_printed(question):
    output, _ = await _ask(question)

    assert "edition:" not in output
    assert "work:" not in output


async def test_a_filing_day_in_the_question_reads_the_edition_then_the_change_after_it_and_the_pending_rule():
    output, portal = await _ask(
        "An application filed in March 2026 in Southmark is still pending: which edition of Code 4, 2019 or 2023?",
        editions=_DATED,
        jurisdiction="Southmark",
    )

    assert "The procedure's day, read from the question (March 2026), is a period, 2026-03-01 to 2026-03-31" in output
    assert "Within that period" not in output
    assert "From 2026-03-01 to 2026-03-31, the edition in force in Southmark was Code 4, Edition April 2019" in output
    assert "- Edition May 2023: since 2026-07-16, by § 43 BTO\n" in output
    assert "- 2026-07-16: the binding data holds no transitional provision for this change; " in output
    assert '"question":"Schlussbestimmungen, Inkrafttreten und Übergangsbestimmungen für anhängige Verfahren"' in output
    assert portal.searches == []


async def test_a_period_that_holds_a_change_of_edition_names_both_editions_and_asks_for_the_day():
    output, _ = await _ask(
        "An application filed in July 2026 in Southmark is still pending: which edition of Code 4?",
        editions=_DATED,
        jurisdiction="Southmark",
    )

    assert "is a period, 2026-07-01 to 2026-07-31, read on 2026-07-01." in output
    assert (
        "Within that period the edition changed in Southmark on 2026-07-16, to Edition May 2023: a procedure filed "
        "before 2026-07-16 falls under the edition in force on 2026-07-01 below, one filed from 2026-07-16 on under "
        "Edition May 2023."
    ) in output
    assert "Procedures pending at each change:" in output
    assert "From 2026-07-01 to the change on 2026-07-16, the edition in force in Southmark was Code 4" in output
    assert "On 2026-07-01 the edition in force" not in output


async def test_a_date_of_another_event_is_named_as_not_read_and_the_answer_says_it_is_today_s():
    output, _ = await _ask(
        "An application in Southmark, decision of 1.12.2026: which edition of Code 4?", editions=_DATED
    )

    assert "The procedure's day, read" not in output
    assert 'Not read as the procedure\'s day: "1.12.2026" (the day of the decision).' in output
    assert "No date in the question is the procedure's day, so the editions below are today's." in output


async def test_a_pending_procedure_without_a_day_lists_every_change_and_its_rule():
    output, _ = await _ask("Which edition of Code 4 binds a pending application in Southmark?", editions=_DATED)

    assert "The procedure's day" not in output
    assert "Procedures pending at each change:" in output
    assert "No date in the question is the procedure's day, so the editions below are today's." in output


async def test_a_two_digit_season_is_read_and_an_impossible_date_says_why_with_no_day_saying_today_s():
    season, _ = await _ask(
        "An application filed in Herbst 24 in Southmark: which edition of Code 4?",
        editions=_DATED,
        jurisdiction="Southmark",
    )
    bad, _ = await _ask(
        "An application filed on 13/2026 in Southmark: which edition of Code 4?",
        editions=_DATED,
        jurisdiction="Southmark",
    )

    assert "read from the question (Herbst 24), is a period, 2024-09-01 to 2024-11-30" in season
    assert 'Not read as the procedure\'s day: "13/2026" (not a valid date).' in bad
    assert "No date in the question is the procedure's day, so the editions below are today's." in bad


async def test_an_edition_named_by_its_month_is_no_procedure_day():
    output, _ = await _ask(
        "Does the Edition May 2023 of Code 4 bind a pending application in Southmark?", editions=_DATED
    )

    assert "The procedure's day" not in output


async def test_deviations_asked_where_the_data_records_none_print_the_call_that_reads_the_law():
    question = "Which edition of Code 4 binds in Southmark, with deviations?"
    output, portal = await _ask(question, jurisdiction="Southmark")

    assert (
        f"The binding data records no deviation of {_ORDINANCE} from Code 4 in Southmark; whether it makes Code 4 "
        'binding with deviations stands in its text: call-operation {"name":"law-lookup","input":{"question":'
        f'"Abweichungen und Maßgaben zur Code 4","instrument":"{_ORDINANCE}","jurisdiction":"Southmark"}}}}'
    ) in output
    assert portal.searches == []


async def test_deviations_asked_for_a_past_day_read_the_law_of_that_day_while_its_binding_still_holds():
    question = "Which edition of Code 4 bound in Southmark, with deviations?"
    output, _ = await _ask(question, jurisdiction="Southmark", as_of="2021-06-01")

    assert (
        f'"Abweichungen und Maßgaben zur Code 4","instrument":"{_ORDINANCE}","jurisdiction":"Southmark",'
        '"as_of":"2021-06-01"}}'
    ) in output


async def test_recorded_deviations_print_no_unrecorded_line():
    output, _ = await _ask("Which edition of Code 4 binds in Northmark, with deviations?", editions=_DEVIATING)

    assert "The deviations' wording" in output
    assert "records no deviation" not in output
