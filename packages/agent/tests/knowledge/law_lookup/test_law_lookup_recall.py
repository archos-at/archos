from __future__ import annotations

import pytest
from agent_testing import law_lookup_portal as xa

pytestmark = pytest.mark.asyncio

GARAGE_ACT = f"https://{xa.DOCS}/consolidated/garage-act"
GARAGE_SECTION = f"https://{xa.DOCS}/documents/national/XAN60000010.html"
_WINDOWS = "How far must a window be from the boundary?"


async def _ask(portal=None, *, catalog=None, planner=None, picker=None, **args) -> str:
    portal = portal or xa.Portal()
    async with xa.session(portal, catalog=catalog, planner_call=planner, picker_call=picker) as lookup:
        return await lookup.call(**args)


def _retry_line(output: str) -> str:
    return next(line for line in output.splitlines() if line.startswith("Retry once"))


def _repealed(number: str, title: str, year: int) -> dict:
    return xa.hit(
        number,
        title,
        whole_law=f"https://{xa.DOCS}/consolidated/garage-ordinance-{year}",
        since=f"{year}-01-01",
        until=f"{year + 4}-12-31",
    )


async def test_versions_no_longer_in_force_do_not_crowd_out_the_law_in_force():
    portal = xa.Portal.with_codes()
    portal.search = xa.search_answer(
        _repealed("XAN60000001", "Garage Ordinance 2008", 2008),
        _repealed("XAN60000002", "Garage Ordinance 2013", 2013),
        _repealed("XAN60000003", "Garage Ordinance 2018", 2018),
        xa.hit("XAN00001", "Building Code", whole_law=xa.CODE_URL, since="2014-01-01", provision="§ 75"),
    )

    output = await _ask(portal, planner=xa.planner(), picker=xa.picker("§ 75"), question="How high may a building be?")

    assert portal.documents_requested == [xa.CODE_URL], "the law in force is read, the repealed ones are not"
    assert "In building class I no building is higher than 9 m." in output


async def test_a_whole_law_that_cannot_be_read_falls_back_to_the_hits_own_document():
    portal = xa.Portal()
    portal.set_text(GARAGE_SECTION, "Garage Act", "Fire lanes\n§ 12. (1) Every garage keeps a fire lane free.")
    portal.search = xa.search_answer(
        xa.hit("XAN60000010", "Garage Act", url=GARAGE_SECTION, whole_law=GARAGE_ACT, since="2020-01-01")
    )

    output = await _ask(
        portal, planner=xa.planner(), picker=xa.picker("§ 12"), question="What does a garage keep free?"
    )

    assert portal.documents_requested == [GARAGE_ACT, GARAGE_SECTION]
    assert "Every garage keeps a fire lane free." in output
    assert "Fassung 2020-01-01" in output, "the hit's own document is one version, and its citation says which"
    assert "Matched but not read" not in output


async def test_hits_of_one_law_spend_one_read_and_the_next_law_gets_the_other():
    portal = xa.Portal.with_codes()
    portal.search = xa.search_answer(
        xa.hit("XAN00001", "Building Code", whole_law=xa.CODE_URL, provision="§ 63"),
        xa.hit("XAN00002", "Building Code", whole_law=xa.CODE_URL, provision="§ 64"),
        xa.hit("XAN00003", "Southmark Building Code", whole_law=xa.REGIONAL_CODE_URL, provision="§ 60"),
    )

    output = await _ask(portal, planner=xa.planner(), picker=xa.picker("§ 63", "§ 60"), question="What applies?")

    assert sorted(portal.documents_requested) == sorted([xa.CODE_URL, xa.REGIONAL_CODE_URL])
    assert "Source: Building Code" in output
    assert "Source: Southmark Building Code" in output


async def test_a_miss_says_why_each_matched_law_was_not_read():
    portal = xa.Portal()
    portal.search = xa.search_answer(
        xa.hit("XAN60000020", "Garage Ordinance 2008", since="2008-01-01", until="2015-12-31"),
        xa.hit("XAN60000021", "Garage Act", since="2016-01-01"),
    )

    output = await _ask(portal, planner=xa.planner(), question="What does the garage act require?")

    assert "Garage Ordinance 2008: not in force today (in force until 2015-12-31)" in output
    assert "Garage Act: " in output and "(fetch failed: Request failed with HTTP 404" in output
    assert portal.documents_requested == [f"https://{xa.DOCS}/documents/national/XAN60000021.html"]


async def test_the_retry_names_a_law_of_the_asked_province_from_the_register():
    southmark = xa.catalog_entry(
        id="southmark-code",
        title="Southmark Building Code",
        short="SBC",
        application="Regional",
        document_number="XAN00002",
        full_law_url=xa.REGIONAL_CODE_URL,
        federal_state="Southmark",
        topics=["zoning plan"],
    )
    northmark = xa.catalog_entry(id="northmark-code", federal_state="Northmark", topics=["zoning plan"])

    output = await _ask(
        catalog=[northmark, southmark],
        planner=xa.planner(collection="Regional", terms="window distance"),
        question=_WINDOWS,
        jurisdiction="Southmark",
    )

    assert _retry_line(output) == "Retry once: name the law, e.g. instrument='Southmark Building Code'."


async def test_the_retry_never_names_another_provinces_law():
    northmark = xa.catalog_entry(id="northmark-code", federal_state="Northmark", topics=["zoning plan"])

    output = await _ask(
        catalog=[northmark],
        planner=xa.planner(collection="Regional", terms="window distance"),
        question=_WINDOWS,
        jurisdiction="Southmark",
    )

    assert _retry_line(output) == (
        "Retry once: name the law of Southmark in instrument, by its title as Statutes states it."
    )


async def test_the_records_own_example_serves_its_own_province():
    output = await _ask(
        catalog=[],
        planner=xa.planner(collection="Regional", terms="window distance"),
        question=_WINDOWS,
        jurisdiction="Northmark",
    )

    assert _retry_line(output) == "Retry once: name the law, e.g. instrument='Building Code'."


async def test_a_statute_question_whose_search_matched_something_is_never_sent_to_case_law():
    portal = xa.Portal()
    portal.search = xa.search_answer(
        xa.hit("XAR60000001", "Southmark Garage Ordinance 2008", collection="Regional", until="2015-12-31")
    )

    output = await _ask(
        portal,
        catalog=[],
        planner=xa.planner(collection="Regional", terms="window distance"),
        question=_WINDOWS,
        jurisdiction="Southmark",
    )

    assert "Southmark Garage Ordinance 2008: not in force today" in output
    assert "application=" not in output
    assert _retry_line(output) == (
        "Retry once: name the law of Southmark in instrument, by its title as Statutes states it."
    )


async def test_a_case_law_question_is_offered_the_case_law_collection():
    output = await _ask(
        catalog=[],
        planner=xa.planner(collection="Regional", terms="window distance"),
        question="Which ruling decided how far a window must be from the boundary?",
        jurisdiction="Southmark",
    )

    assert _retry_line(output) == "Retry once with application='Courts' if the answer is case law, not statute."
