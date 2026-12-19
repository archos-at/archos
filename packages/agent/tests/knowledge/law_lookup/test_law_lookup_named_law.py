from __future__ import annotations

import pytest
from agent_testing import law_lookup_portal as xa

pytestmark = pytest.mark.asyncio

ORDINANCE = f"https://{xa.DOCS}/consolidated/southmark-parking-ordinance"
AMENDMENT = f"https://{xa.DOCS}/consolidated/southmark-parking-ordinance-amendment"
OLD_RULES = f"https://{xa.DOCS}/consolidated/old-parking-ordinance-rules"
_ORDINANCE_TEXT = "Southmark Parking Ordinance\nParking spaces\n§ 3. (1) Every flat provides one parking space."
_QUESTION = "Which parking does a new building need?"


def _national_code_on_parking():
    return xa.catalog_entry(topics=["building code", "parking"])


def _ordinance_hit(number: str, title: str, whole_law: str) -> dict:
    return xa.hit(number, title, collection="Regional", whole_law=whole_law, region="Southmark")


async def _ask(portal: xa.Portal, *, catalog=None, planner=None, picker=None, **args) -> str:
    async with xa.session(portal, catalog=catalog, planner_call=planner, picker_call=picker) as lookup:
        return await lookup.call(**args)


async def test_a_named_law_outside_the_catalog_is_read_not_a_catalog_law_the_question_words_name():
    portal = xa.Portal.with_codes()
    portal.set_text(ORDINANCE, "Southmark Parking Ordinance", _ORDINANCE_TEXT)
    portal.search = xa.search_answer(_ordinance_hit("XAR00003", "Southmark Parking Ordinance", ORDINANCE))

    output = await _ask(
        portal,
        catalog=[_national_code_on_parking()],
        picker=xa.picker("§ 3"),
        question=_QUESTION,
        instrument="Southmark Parking Ordinance",
        jurisdiction="Southmark",
    )

    assert portal.documents_requested == [ORDINANCE], "the national code's topic 'parking' is not the named law"
    assert "Every flat provides one parking space." in output
    title_search = portal.searches[0]
    assert (title_search["collection"], title_search["title"], title_search["Region.InSouthmark"]) == (
        "Regional",
        "Southmark Parking Ordinance",
        "true",
    )
    assert "q" not in title_search, "a named law is found by its title, not by the question's words"


async def test_the_hit_titled_as_the_named_law_is_read_before_longer_titles():
    portal = xa.Portal()
    portal.set_text(ORDINANCE, "Southmark Parking Ordinance", _ORDINANCE_TEXT)
    portal.set_text(AMENDMENT, "Southmark Parking Ordinance Amendment Act", "Amendment\n§ 1. (1) Text.")
    portal.search = xa.search_answer(
        _ordinance_hit("XAR00001", "Southmark Parking Ordinance Amendment Act", AMENDMENT),
        _ordinance_hit("XAR00002", "Old Parking Ordinance Rules", OLD_RULES),
        _ordinance_hit("XAR00003", "Southmark Parking Ordinance", ORDINANCE),
    )

    output = await _ask(
        portal,
        picker=xa.picker("§ 3"),
        question=_QUESTION,
        instrument="Southmark Parking Ordinance",
        jurisdiction="Southmark",
    )

    assert sorted(portal.documents_requested) == sorted([ORDINANCE, AMENDMENT])
    assert "Every flat provides one parking space." in output


async def test_a_named_law_the_search_cannot_find_keeps_its_title_and_asks_for_the_full_title():
    portal = xa.Portal()
    planner = xa.planner(collection="Regional", terms="parking spaces", title="")

    output = await _ask(
        portal, planner=planner, question=_QUESTION, instrument="Parking Ordinance", jurisdiction="Southmark"
    )

    assert [search.get("title") for search in portal.searches] == ["Parking Ordinance"] * len(portal.searches)
    assert portal.searches[-1]["q"] == "parking spaces", "the planner's terms, under the caller's title"
    retry = [line for line in output.splitlines() if line.startswith("Retry once")]
    assert retry == [
        "Retry once: name the law of Southmark by its full title as Statutes states it "
        "(the search for 'Parking Ordinance' read nothing)."
    ]


_BTO = "Building Technology Ordinance"
_BTO_URL = f"https://{xa.DOCS}/consolidated/building-technology-ordinance"
_EDITION_QUESTION = "Which edition of the guidelines does the ordinance make binding?"


def _binding_records():
    from agent.common.edition_bindings import EditionBinding
    from agent.common.edition_bindings import EditionBindings

    binding = EditionBinding(
        territory="Southmark",
        work_id="work:bto",
        title=f"{_BTO} (Southmark)",
        address="BTO, Gazette 67/2021",
        since="2022-01-01",
    )
    return (EditionBindings("edition:guide-2-2019", "Guideline 2, Edition April 2019", (binding,)),)


def _ordinance_by_title() -> xa.Portal:
    portal = xa.Portal()
    portal.set_text(_BTO_URL, _BTO, f"{_BTO}\nGuidelines\n§ 1. (1) Guideline 2, Edition April 2019, is binding.")

    def answer(params: dict[str, str]) -> dict[str, str]:
        if params.get("title") != _BTO or params.get("q"):
            return xa.search_answer()
        return xa.search_answer(_ordinance_hit("XAR00007", _BTO, _BTO_URL))

    portal.answer = answer
    return portal


async def _ask_with_bindings(portal: xa.Portal, **args) -> str:
    from agent.common.knowledge_context import door_editions

    async with xa.session(portal, picker_call=xa.picker("§ 1")) as lookup:
        with door_editions(_binding_records()):
            return await lookup.call(question=_EDITION_QUESTION, jurisdiction="Southmark", **args)


async def test_a_named_law_with_its_province_in_the_name_is_found_by_its_title_without_it():
    portal = _ordinance_by_title()

    output = await _ask_with_bindings(portal, instrument=f"{_BTO} Southmark")

    assert "Guideline 2, Edition April 2019, is binding." in output
    assert list(dict.fromkeys(search["title"] for search in portal.searches)) == [f"{_BTO} Southmark", _BTO]


async def test_a_named_law_the_binding_records_know_by_its_short_name_is_read():
    portal = _ordinance_by_title()

    output = await _ask_with_bindings(portal, instrument="BTO")

    assert portal.documents_requested == [_BTO_URL]
    assert "Guideline 2, Edition April 2019, is binding." in output


async def test_a_named_law_not_found_prints_the_call_with_the_law_the_binding_records_name():
    portal = xa.Portal()

    output = await _ask_with_bindings(portal, instrument="Construction Rules Southmark")

    retry = [line for line in output.splitlines() if line.startswith("Retry once")]
    assert retry == [
        "Retry once with the law the binding records name for Southmark: call-operation "
        '{"name":"law-lookup","input":{"question":"Which edition of the guidelines does the ordinance make binding?",'
        '"instrument":"Building Technology Ordinance","jurisdiction":"Southmark"}}'
    ]
    assert "Searched: the law titled 'Construction Rules Southmark' or 'Construction Rules'" in output
