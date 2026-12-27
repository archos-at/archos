from __future__ import annotations

import pytest
from agent_testing import law_lookup_portal as xa

pytestmark = pytest.mark.asyncio

_TITLE = "Technical Ordinance"


def _url(number: str) -> str:
    return f"https://{xa.DOCS}/documents/national/XAN6000000{number}.html"


def _ordinance(*numbers: str) -> xa.Portal:
    portal = xa.Portal.with_codes()
    hits = {
        number: xa.hit(f"XAN6000000{number}", _TITLE, url=_url(number), since="2013-01-01", provision=f"§ {number}")
        for number in numbers
    }

    def answer(params: dict[str, str]) -> dict[str, str]:
        if params.get("title") != _TITLE or params.get("q"):
            return xa.search_answer()
        asked = params.get("section")
        return xa.search_answer(*(hit for number, hit in hits.items() if asked in (None, number)))

    portal.answer = answer
    for number in numbers:
        portal.set_text(_url(number), _TITLE, f"§ {number}. (1) Provision {number} of the ordinance.")
    return portal


async def _ask(portal: xa.Portal, instrument: str) -> str:
    async with xa.session(portal) as lookup:
        return await lookup.call(instrument=instrument)


async def test_every_asked_section_of_a_list_is_printed():
    portal = _ordinance("2", "3", "4")

    output = await _ask(portal, f"§ 2, § 3, § 4 {_TITLE}")

    assert sorted(portal.documents_requested) == sorted(_url(number) for number in "234")
    assert [f"Provision {number} of the ordinance." in output for number in "234"] == [True] * 3
    assert "\n[3] § 4, version of 2013-01-01\n" in output


async def test_the_count_names_one_document_for_sections_of_one_law():
    output = await _ask(_ordinance("2", "3", "4"), f"§ 2, § 3, § 4 {_TITLE}")

    assert output.startswith("3 passages in 1 document.\n")
    assert output.count("\ndocument ") == 1


async def test_a_section_the_source_lists_no_version_of_is_named_with_the_reason():
    portal = _ordinance("2", "3")

    output = await _ask(portal, f"§ 2, § 3, § 9 {_TITLE}")

    assert output.startswith("2 passages in 1 document.\n")
    assert (
        '[Not printed: § 9, because Statutes lists no version of § 9 of "Technical Ordinance" in force today.]'
        in output
    )
    assert [search.get("section") for search in portal.searches] == [None, "9"]


async def test_a_subsection_the_section_does_not_have_is_named_beside_the_whole_section():
    portal = _ordinance("2")

    async with xa.session(portal) as lookup:
        output = await lookup.call(instrument=_TITLE, provisions=["§ 2 para 99"])

    assert (
        '[Not printed: § 2 para 99, because § 2 of "Technical Ordinance" has no para 99. '
        "All of § 2 is printed instead.]" in output
    )
    assert "Provision 2 of the ordinance." in output


async def test_a_section_missing_from_a_whole_law_read_is_named():
    portal = xa.Portal.with_codes()
    catalog = [xa.catalog_entry()]

    async with xa.session(portal, catalog=catalog) as lookup:
        output = await lookup.call(instrument="§§ 63, 64 and 66 Building Code")

    assert "\n[2] § 64" in output
    assert '[Not printed: § 66, because the text of "Building Code" that was read has no § 66.]' in output
