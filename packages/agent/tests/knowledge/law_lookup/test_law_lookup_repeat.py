from __future__ import annotations

from datetime import date

import pytest
from agent_testing import law_lookup_portal as xa

from agent.knowledge.law_lookup import fetch

pytestmark = pytest.mark.asyncio

_ARGS = {"instrument": "Building Code", "provisions": ["§ 63"]}


async def test_a_second_question_about_the_same_law_downloads_nothing_either():
    portal = xa.Portal.with_codes()
    async with xa.session(portal, catalog=[xa.catalog_entry()]) as lookup:
        await lookup.call(**_ARGS)
        output = await lookup.call(instrument="Building Code", provisions=["§ 75"])

    assert portal.documents_requested == [xa.CODE_URL]
    assert "\n[1] § 75" in output


async def test_a_text_without_a_version_date_is_read_again_the_next_day(monkeypatch):
    portal = xa.Portal.with_codes()
    async with xa.session(portal, catalog=[xa.catalog_entry()]) as lookup:
        for day in (date(2026, 12, 22), date(2026, 12, 22), date(2026, 12, 23)):
            monkeypatch.setattr(fetch, "today", lambda day=day: day)
            await lookup.call(**_ARGS)

    assert portal.documents_requested == [xa.CODE_URL, xa.CODE_URL]


@pytest.mark.parametrize("name", ["law_lookup", "ris_lookup", "ris_lookup_tool"])
async def test_the_lookup_is_not_signed_by_the_duplicate_fetch_guard(name):
    from agent.common.tool_calls import fetch_signature

    assert fetch_signature({"name": name, "args": {"instrument": "Building Code"}}) is None
