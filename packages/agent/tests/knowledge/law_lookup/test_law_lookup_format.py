from __future__ import annotations

import pytest
from agent_testing import law_lookup_portal as xa

from agent.citations.extraction import extract_sources_from_tool_result
from agent.common.grounding_block import begin_grounding_capture
from agent.knowledge.law_lookup.sections import SECTION_MAX_CHARS

pytestmark = pytest.mark.asyncio

_QUESTION = "Which documents does a permit application carry?"
_NAMED = "What does § 63 Building Code require?"
_SECOND_PART = "The drawings are signed by a licensed architect"


async def _ask(text: str | None = None, instrument: str = "§ 63 para 1 Building Code", question: str = _QUESTION):
    portal = xa.Portal.with_codes()
    if text is not None:
        portal.set_text(xa.CODE_URL, "Building Code", text)
    async with xa.session(portal, catalog=[xa.catalog_entry()]) as lookup:
        return await lookup.call(question=question, instrument=instrument)


async def test_the_block_carries_every_field_the_grounding_grammar_needs():
    output = await _ask()

    assert "### [1]" in output
    assert "## Building Code\n" in output
    assert "Source URL:" not in output and xa.CODE_URL not in output
    assert "Collection:" not in output
    assert "Shelf: base" in output
    assert "Dokumentart: law — " in output
    assert "Consolidated text, not the authentic promulgation." in output
    assert "### [1] § 63 para 1 · `Building Code, § 63 para 1`" in output
    assert "A permit application carries" in output


async def test_the_knowledge_parser_reads_it_as_evidence():
    output = await _ask()

    entries = extract_sources_from_tool_result("law_lookup", output)

    assert [e.citation_key for e in entries] == ["Building Code, § 63 para 1", "Building Code, § 63"]
    entry = entries[0]
    assert entry.clause == "§ 63 para 1"
    assert entry.doc_class == "law"
    assert entry.source_type == "knowledge_layer"
    assert entry.shelf == "base"
    assert "A permit application carries" in (entry.chunk_text or "")


async def test_a_replayed_turn_reads_the_same_sources_off_the_text():
    from agent.citations.text_parsers import parser_for
    from agent.common.grounding_block import end_grounding_capture

    token = begin_grounding_capture()
    try:  # the live turn: the records the renderer filed under these bytes
        output = await _ask()
        live = extract_sources_from_tool_result("law_lookup", output)
    finally:
        end_grounding_capture(token)
    assert [e.citation_key for e in live] == ["Building Code, § 63 para 1", "Building Code, § 63"]

    parser = parser_for("law_lookup")
    assert parser is not None, "a law_lookup result has no text parser: a replayed turn loses its citations"
    replayed = parser(output, "law_lookup")
    assert [(e.citation_key, e.clause, e.doc_class) for e in replayed] == [
        (e.citation_key, e.clause, e.doc_class) for e in live
    ]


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
    (lane,) = _lanes_filed(await _ask(instrument="§ 63 Building Code"), token)

    assert lane.kind == "building_law"


@pytest.mark.xfail(strict=True, reason="PORTED.md observation 2: a law hit's lane is keyed to RIS for any source")
async def test_a_law_hit_s_lane_is_not_named_for_another_country_s_source():
    token = begin_grounding_capture()
    (lane,) = _lanes_filed(await _ask(instrument="§ 63 Building Code"), token)

    assert lane.key != "building_law_ris"


async def test_a_named_provision_arrives_whole():
    parts = "\n".join(f"({index}) " + "Text " * 100 for index in range(1, 12))
    output = await _ask(f"Permit application\n§ 63. {parts}\n(12) Last part.", instrument="§ 63 Building Code")

    assert "(12) Last part." in xa.body_of(output)
    assert "... [truncated]" not in output


async def test_a_named_provision_is_still_bounded():
    long_parts = "\n".join(f"({index}) " + "Text " * 200 for index in range(1, 12))
    output = await _ask(f"Permit application\n§ 63. {long_parts}", instrument="Building Code", question=_NAMED)

    assert len(xa.body_of(output)) <= SECTION_MAX_CHARS
    assert "... [truncated]" in output


async def test_a_named_part_comes_with_its_whole_provision():
    output = await _ask()

    assert _SECOND_PART not in xa.body_of(output, 1)
    assert _SECOND_PART in xa.body_of(output, 2)


async def test_a_provision_too_long_to_hand_over_stays_its_part():
    parts = "\n".join(f"({index}) " + "Text " * 300 for index in range(1, 12))
    assert len(parts) > SECTION_MAX_CHARS

    output = await _ask(f"Permit application\n§ 63. {parts}", instrument="§ 63 para 2 Building Code")

    assert output.count("\n### [") == 1
