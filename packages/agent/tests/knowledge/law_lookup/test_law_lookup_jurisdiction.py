from __future__ import annotations

import pytest
from agent_testing import law_lookup_portal as xa

from agent.common.grounding_block import begin_grounding_capture
from agent.common.grounding_block import end_grounding_capture
from agent.common.grounding_block import get_grounding_block

pytestmark = pytest.mark.asyncio


def _two_provinces() -> list:
    return [
        xa.catalog_entry(id="northmark-code", application="Regional", federal_state="Northmark"),
        xa.catalog_entry(
            id="southmark-code",
            title="Southmark Building Code",
            short="SBC",
            application="Regional",
            document_number="XAN00002",
            citation_url=f"https://{xa.DOCS}/eli/southmark-building-code",
            full_law_url=xa.REGIONAL_CODE_URL,
            federal_state="Southmark",
            topics=["building code", "parking"],
        ),
    ]


async def _ask(**args):
    portal = xa.Portal.with_codes()
    async with xa.session(portal, catalog=_two_provinces()) as lookup:
        return await lookup.call(**args), portal


async def test_a_southmark_choice_reads_the_southmark_law():
    output, portal = await _ask(instrument="Building Code", provisions=["§ 60"], jurisdiction="Southmark")

    assert portal.documents_requested == [xa.REGIONAL_CODE_URL]
    assert '\ndocument "Southmark Building Code"' in output
    assert '\ndocument "Building Code"' not in output


async def test_the_assumed_province_and_its_provenance_are_in_the_output():
    output, _ = await _ask(instrument="Building Code", provisions=["§ 60"], jurisdiction="Southmark")

    assert "Assumed province: Southmark (from jurisdiction argument)." in output


async def test_the_province_travels_into_the_collection_on_the_record():
    token = begin_grounding_capture()
    try:
        output, _ = await _ask(instrument="Building Code", provisions=["§ 60"], jurisdiction="Southmark")
        hits = get_grounding_block(output).hits
    finally:
        end_grounding_capture(token)

    assert {hit.collection for hit in hits} == {"xa/Regional/Southmark"}


async def test_a_query_without_a_law_uses_the_explicit_jurisdiction_filter():
    portal = xa.Portal.with_codes()
    async with xa.session(portal) as lookup:
        await lookup.call(query="parking obligation", jurisdiction="Southmark")

    assert portal.searches
    assert portal.searches[0]["Region.InSouthmark"] == "true"
    assert portal.searches[0]["q"] == "parking obligation"


async def test_an_unknown_jurisdiction_is_refused_with_the_names_it_accepts():
    output, portal = await _ask(instrument="Building Code", provisions=["§ 60"], jurisdiction="Nowhere")

    assert output.startswith("Error: jurisdiction 'Nowhere' is not a province")
    assert "Northmark" in output and "Southmark" in output
    assert portal.requested == []


@pytest.mark.parametrize("jurisdiction", ["XA", "Southmark"])
async def test_national_law_is_read_for_the_country_and_for_a_province_alike(jurisdiction: str):
    national = f"https://{xa.DOCS}/documents/national/XAN80000001.html"
    portal = xa.Portal.with_codes()
    hit = xa.hit("XAN80000001", "Civil Code", url=national, since="2004-07-01", provision="§ 364")
    portal.answer = lambda params: xa.search_answer(*([hit] if params.get("collection") == "National" else []))
    portal.set_text(national, "Civil Code", "§ 364. (1) Neighbours consider each other.")

    async with xa.session(portal) as lookup:
        output = await lookup.call(instrument="Civil Code", provisions=["§ 364"], jurisdiction=jurisdiction)

    assert "Neighbours consider each other." in output
    assert "[1] § 364, version of 2004-07-01" in output
    assert portal.documents_requested == [national]


async def test_a_refused_jurisdiction_names_the_country_among_the_choices():
    output, _ = await _ask(instrument="Building Code", provisions=["§ 60"], jurisdiction="Nowhere")

    assert "or XA for national law" in output
