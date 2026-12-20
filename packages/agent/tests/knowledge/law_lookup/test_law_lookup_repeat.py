from __future__ import annotations

import pytest
from agent_testing import law_lookup_portal as xa

pytestmark = pytest.mark.asyncio

_ARGS = {"instrument": "Building Code", "provisions": ["§ 63"]}


async def test_the_second_identical_lookup_downloads_nothing():
    portal = xa.Portal.with_codes()
    async with xa.session(portal, catalog=[xa.catalog_entry()]) as lookup:
        first = await lookup.call(**_ARGS)
        second = await lookup.call(**_ARGS)

    assert first == second
    assert portal.documents_requested == [xa.CODE_URL], "the repeat must come out of the shared cache"


async def test_a_second_question_about_the_same_law_downloads_nothing_either():
    portal = xa.Portal.with_codes()
    async with xa.session(portal, catalog=[xa.catalog_entry()]) as lookup:
        await lookup.call(**_ARGS)
        output = await lookup.call(instrument="Building Code", provisions=["§ 75"])

    assert portal.documents_requested == [xa.CODE_URL]
    assert "\n[1] § 75" in output


@pytest.mark.parametrize("name", ["law_lookup", "ris_lookup", "ris_lookup_tool"])
async def test_the_lookup_is_not_signed_by_the_duplicate_fetch_guard(name):
    from agent.common.tool_calls import fetch_signature

    assert fetch_signature({"name": name, "args": {"instrument": "Building Code"}}) is None
