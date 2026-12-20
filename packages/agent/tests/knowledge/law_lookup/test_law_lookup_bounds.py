from __future__ import annotations

import re

import pytest
from agent_testing import law_lookup_portal as xa

from agent.knowledge.law_lookup.candidates import MAX_CANDIDATES
from agent.knowledge.law_lookup.extract import MAX_PASSAGES
from agent.knowledge.law_lookup.fetch import MAX_FETCHES

pytestmark = pytest.mark.asyncio


def _parts(portal: xa.Portal, count: int) -> list:
    entries = []
    for index in range(count):
        portal.set_text(f"https://{xa.DOCS}/consolidated/part-{index}", f"Building Code Part {index}", xa.BUILDING_CODE)
        entries.append(
            xa.catalog_entry(
                id=f"part-{index}",
                title=f"Building Code Part {index}",
                short=f"BC {index}",
                document_number=f"XAN{index:05d}",
                application="National",
                full_law_url=f"https://{xa.DOCS}/consolidated/part-{index}",
            )
        )
    return entries


async def test_a_live_search_of_twenty_hits_fetches_two():
    portal = xa.Portal()
    portal.search = xa.search_answer(*(xa.hit(f"XAN{index:05d}", f"Act {index}") for index in range(20)))
    async with xa.session(portal) as lookup:
        await lookup.call(query="building code")

    assert len(portal.documents_requested) == 2 == MAX_FETCHES


async def test_at_most_three_candidates_are_considered():
    portal = xa.Portal()
    entries = _parts(portal, 12)
    async with xa.session(portal, catalog=entries) as lookup:
        output = await lookup.call(instrument="Building Code", provisions=["§ 63"])

    named = [line for line in output.splitlines() if line.startswith("  - ")]
    assert MAX_CANDIDATES == 3
    assert len(named) <= MAX_CANDIDATES


async def test_at_most_six_passages_come_back():
    portal = xa.Portal()
    portal.set_text(
        xa.CODE_URL,
        "Building Code",
        "\n".join(f"Title {n}\n§ {n}. (1) The content of section {n}." for n in range(1, 30)),
    )
    async with xa.session(portal, catalog=[xa.catalog_entry()]) as lookup:
        output = await lookup.call(instrument="Building Code", provisions=["§§ 1 to 29"])

    assert MAX_PASSAGES == 6
    assert len(re.findall(r"^\[\d+\] ", output, re.MULTILINE)) == MAX_PASSAGES


async def test_a_nine_hundred_kilobyte_law_does_not_reach_the_transcript():
    huge = "\n".join(f"Title {n}\n§ {n}. (1) " + "Word " * 400 for n in range(1, 460))
    assert len(huge) > 900_000
    portal = xa.Portal()
    portal.set_text(xa.CODE_URL, "Building Code", huge)
    async with xa.session(portal, catalog=[xa.catalog_entry()]) as lookup:
        output = await lookup.call(instrument="Building Code", provisions=["§ 63"])

    assert len(output) < 10_000
    assert "\n[1] § 63" in output


async def test_a_provision_past_the_old_picker_heading_cap_is_still_addressed():
    portal = xa.Portal()
    portal.set_text(
        xa.CODE_URL,
        "Building Code",
        "\n".join(f"Title {n}\n§ {n}. (1) The content of section {n}." for n in range(1, 196)),
    )
    async with xa.session(portal, catalog=[xa.catalog_entry()]) as lookup:
        output = await lookup.call(instrument="Building Code", provisions=["§ 190"])

    assert "\n[1] § 190" in output
    assert "The content of section 190." in output
