from __future__ import annotations

import pytest
from agent_testing import law_lookup_portal as xa

REPEALED_URL = f"https://{xa.DOCS}/documents/national/XAN50000001.html"
CURRENT_URL = f"https://{xa.DOCS}/documents/national/XAN50000002.html"
_ARGS = {"question": "Which editions bind?", "instrument": "§ 1 Technical Ordinance", "application": "National"}


def _ordinance() -> xa.Portal:
    portal = xa.Portal.with_codes()

    def answer(params: dict[str, str]) -> dict[str, str]:
        if params.get("title") != "Technical Ordinance" or params.get("q"):
            return xa.search_answer()
        return xa.search_answer(
            xa.hit("XAN50000001", "Technical Ordinance 2015", url=REPEALED_URL, since="2016-01-01", until="2020-08-31"),
            xa.hit("XAN50000002", "Technical Ordinance 2020", url=CURRENT_URL, since="2020-09-01"),
        )

    portal.answer = answer
    portal.set_text(REPEALED_URL, "Technical Ordinance 2015", "§ 1. (1) Guidelines of 2015 apply.")
    portal.set_text(CURRENT_URL, "Technical Ordinance 2020", "§ 1. (1) Guidelines of 2019 apply.")
    return portal


async def _ask(portal: xa.Portal, **args) -> str:
    async with xa.session(portal) as lookup:
        return await lookup.call(**args)


@pytest.mark.asyncio
async def test_a_law_and_its_section_read_the_section_in_force_today():
    portal = _ordinance()
    output = await _ask(portal, **_ARGS)

    assert portal.documents_requested == [CURRENT_URL]
    assert "Guidelines of 2019 apply" in output
    assert not any(search.get("q") for search in portal.searches)


@pytest.mark.asyncio
async def test_a_title_no_version_answers_falls_back_to_the_search():
    portal = _ordinance()
    output = await _ask(portal, **{**_ARGS, "instrument": "§ 1 Unknown Ordinance"})

    assert portal.documents_requested == []
    assert any(search.get("q") for search in portal.searches)
    assert "Guidelines" not in output
