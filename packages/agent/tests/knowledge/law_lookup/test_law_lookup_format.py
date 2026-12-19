from __future__ import annotations

import pytest
from agent_testing import law_lookup_portal as xa
from agent_testing.passages import grounding_capture  # noqa: F401

from agent.citations.extraction import extract_sources_from_tool_result
from agent.common.grounding_block import begin_grounding_capture
from agent.common.passage_print import LAW_GOES_ON_NOTE
from agent.knowledge.law_lookup.sections import SECTION_MAX_CHARS

pytestmark = pytest.mark.asyncio

_SECOND_PART = "The drawings are signed by a licensed architect"


async def _ask(
    text: str | None = None, *, instrument: str = "Building Code", provisions: tuple[str, ...] = ("§ 63 para 1",)
):
    portal = xa.Portal.with_codes()
    if text is not None:
        portal.set_text(xa.CODE_URL, "Building Code", text)
    async with xa.session(portal, catalog=[xa.catalog_entry()]) as lookup:
        args = {"instrument": instrument}
        if provisions:
            args["provisions"] = list(provisions)
        return await lookup.call(**args)


async def test_the_block_carries_every_field_the_grounding_grammar_needs():
    output = await _ask()

    assert "\n[1]" in output
    assert '\ndocument "Building Code"' in output
    assert "Source URL:" not in output and xa.CODE_URL not in output
    assert "collection " not in output
    assert "Consolidated text, not the authentic promulgation." in output
    assert "\n[1] § 63 para 1\n" in output
    assert "A permit application carries" in output


@pytest.mark.usefixtures("grounding_capture")
async def test_its_records_are_read_as_evidence():
    output = await _ask()

    entries = extract_sources_from_tool_result("law_lookup", output)

    assert [e.citation_key for e in entries] == ["Building Code, § 63 para 1", "Building Code, § 63"]
    entry = entries[0]
    assert entry.clause == "§ 63 para 1"
    assert entry.doc_class == "law"
    assert entry.source_type == "knowledge_layer"
    assert entry.shelf == "base"
    assert "A permit application carries" in (entry.chunk_text or "")


async def test_the_printed_text_alone_gives_no_source():
    assert extract_sources_from_tool_result("law_lookup", await _ask()) == []


async def test_only_the_named_part_is_returned():
    body = xa.body_of(await _ask())

    assert "A permit application carries" in body
    assert _SECOND_PART not in body


def _lanes_filed(output: str, token) -> list:
    from agent.common.grounding_block import end_grounding_capture
    from agent.common.grounding_block import get_grounding_block

    try:
        return list(get_grounding_block(output).lanes)
    finally:
        end_grounding_capture(token)


async def test_the_lane_is_the_legal_source_lane_not_unknown():
    token = begin_grounding_capture()
    (lane,) = _lanes_filed(await _ask(instrument="§ 63 Building Code", provisions=()), token)

    assert lane.kind == "building_law"


@pytest.mark.xfail(strict=True, reason="PORTED.md observation 2: a law hit's lane is keyed to RIS for any source")
async def test_a_law_hit_s_lane_is_not_named_for_another_country_s_source():
    token = begin_grounding_capture()
    (lane,) = _lanes_filed(await _ask(instrument="§ 63 Building Code", provisions=()), token)

    assert lane.key != "building_law_ris"


async def test_a_named_provision_arrives_whole():
    parts = "\n".join(f"({index}) " + "Text " * 100 for index in range(1, 12))
    output = await _ask(
        f"Permit application\n§ 63. {parts}\n(12) Last part.", instrument="§ 63 Building Code", provisions=()
    )

    assert "(12) Last part." in xa.body_of(output)
    assert LAW_GOES_ON_NOTE not in output


async def test_a_named_provision_is_still_bounded():
    long_parts = "\n".join(f"({index}) " + "Text " * 200 for index in range(1, 12))
    output = await _ask(f"Permit application\n§ 63. {long_parts}", provisions=("§ 63",))

    assert len(xa.body_of(output)) <= SECTION_MAX_CHARS
    assert LAW_GOES_ON_NOTE in output


async def test_a_named_part_comes_with_its_whole_provision():
    output = await _ask()

    assert _SECOND_PART not in xa.body_of(output, 1)
    assert _SECOND_PART in xa.body_of(output, 2)


async def test_a_provision_too_long_to_hand_over_stays_its_part():
    parts = "\n".join(f"({index}) " + "Text " * 300 for index in range(1, 12))
    assert len(parts) > SECTION_MAX_CHARS

    output = await _ask(f"Permit application\n§ 63. {parts}", instrument="§ 63 para 2 Building Code", provisions=())

    assert output.count("\n[") == 1
