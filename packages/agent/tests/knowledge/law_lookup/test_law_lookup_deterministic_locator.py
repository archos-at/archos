from __future__ import annotations

import pytest
from agent_testing import law_lookup_portal as xa

pytestmark = pytest.mark.asyncio


async def _ask(portal=None, catalog=True, **kwargs):
    portal = portal or xa.Portal.with_codes()
    entries = [xa.catalog_entry()] if catalog else None
    async with xa.session(portal, catalog=entries) as lookup:
        return await lookup.call(**kwargs), portal


async def test_a_named_provision_is_read_without_a_search_for_question_words():
    output, portal = await _ask(instrument="Building Code", provisions=["§ 63"])

    assert [(search["title"], search.get("section"), search.get("q")) for search in portal.searches] == [
        ("Building Code", "63", None),
        ("Building Code", None, None),
    ]
    assert "\n[1] § 63" in output
    assert "A permit application carries" in output


async def test_the_provision_comes_back_with_its_parts():
    output, _ = await _ask(instrument="Building Code", provisions=["§ 63"])

    body = xa.body_of(output)
    assert "(1) A permit application" in body
    assert "(2) The drawings are signed" in body
    assert "(3) The authority may ask" in body
    assert "A hearing is held" not in body


async def test_a_pasted_source_url_is_an_address_and_needs_no_search():
    output, portal = await _ask(catalog=False, instrument=xa.CODE_URL, provisions=["§ 63"])

    assert portal.searches == []
    assert portal.documents_requested == [xa.CODE_URL]
    assert "\n[1] § 63" in output


async def test_a_list_of_provisions_comes_back_whole_in_one_call():
    output, _ = await _ask(instrument="Building Code", provisions=["§ 63", "§ 64"])

    assert "\n[1] § 63" in output and "\n[2] § 64" in output
    assert "A hearing is held" in output


async def test_a_list_in_one_citation_is_expanded_too():
    output, _ = await _ask(instrument="Building Code", provisions=["§§ 63 and 64"])

    assert "\n[1] § 63" in output and "\n[2] § 64" in output


async def test_a_part_the_provision_lacks_comes_back_once():
    output, _ = await _ask(instrument="Building Code", provisions=["§ 63 Abs 9"])

    assert output.count("\n[") == 1
    assert "\n[1] § 63" in output


async def test_a_range_past_the_budget_says_what_it_did_not_read():
    output, _ = await _ask(instrument="Building Code", provisions=["§§ 63 to 75"])

    assert "not read: § 69 to § 75" in output
    assert "\n[1] § 63" in output
