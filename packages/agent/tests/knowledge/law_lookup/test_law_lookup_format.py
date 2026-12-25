from __future__ import annotations

import re

import pytest
from agent_testing import law_lookup_portal as xa
from agent_testing.passages import grounding_capture  # noqa: F401

from agent.citations.extraction import extract_sources_from_tool_result
from agent.common.door_calls import door_call
from agent.common.grounding_block import begin_grounding_capture
from agent.common.passage_print import LAW_GOES_ON_NOTE
from agent.knowledge.law_lookup.sections import SECTION_MAX_CHARS
from agent.knowledge.law_lookup.sections import WHOLE_SECTION_MAX_CHARS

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


def _call(**arguments) -> str:
    return door_call("law-lookup", **arguments)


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

    assert [e.citation_key for e in entries] == ["Building Code, § 63 para 1"]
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


async def test_a_part_of_an_article_is_named_in_the_words_of_the_source():
    text = "Scope\nArticle 5. (1) This Act applies.\n(2) It binds.\n(2a) It binds the state.\n(3) It ends."
    output = await _ask(text, provisions=("Article 5 paragraph 2",))

    assert _printed(output) == ["Art 5 para 2"]
    assert '[Art. 5 of "Building Code" also has para 1, 2a, 3, not printed' in output


def _printed(output: str) -> list[str]:
    return re.findall(r"^\[\d+\] (.*)$", output, re.MULTILINE)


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


async def test_a_long_provision_asked_for_alone_comes_whole():
    long_parts = "\n".join(f"({index}) " + "Text " * 200 for index in range(1, 12))
    assert len(long_parts) > SECTION_MAX_CHARS
    output = await _ask(f"Permit application\n§ 63. {long_parts}\n(12) Last part.", provisions=("§ 63",))

    assert "(12) Last part." in xa.body_of(output)
    assert "goes on" not in output


async def test_a_provision_longer_than_an_answer_names_the_call_for_its_next_parts():
    long_parts = "\n".join(f"({index}) " + "Text " * 700 for index in range(1, 18))
    output = await _ask(f"Permit application\n§ 63. {long_parts}", provisions=("§ 63",))

    assert len(xa.body_of(output)) <= WHOLE_SECTION_MAX_CHARS
    parts = [f"§ 63 para {number}" for number in range(9, 15)]
    assert f"(the passage goes on: {_call(instrument='Building Code', provisions=parts)})" in output


async def test_a_provision_cut_in_a_list_names_the_call_that_reads_it_whole():
    long_parts = "\n".join(f"({index}) " + "Text " * 200 for index in range(1, 12))
    text = f"Permit application\n§ 63. {long_parts}\n§ 64. {long_parts}\n§ 65. Short."
    output = await _ask(text, provisions=("§ 63", "§ 64", "§ 65"))

    for provision in ("§ 63", "§ 64"):
        assert f"(the passage goes on: {_call(instrument='Building Code', provisions=[provision])})" in output
    assert "§ 65\n> § 65" in output and output.count("goes on") == 2


async def test_a_named_part_comes_alone_and_names_the_others_of_its_provision():
    output = await _ask()

    assert _SECOND_PART not in output
    assert (
        '[§ 63 of "Building Code" also has para 2, 3, not printed: ask for those you need in one call, '
        "or for § 63 whole.]" in output
    )


async def test_a_part_of_a_provision_too_long_to_hand_over_does_not_offer_it_whole():
    parts = "\n".join(f"({index}) " + "Text " * 700 for index in range(1, 12))
    assert len(parts) > WHOLE_SECTION_MAX_CHARS

    output = await _ask(f"Permit application\n§ 63. {parts}", instrument="§ 63 para 2 Building Code", provisions=())

    assert _printed(output) == ["§ 63 para 2"]
    assert "also has para 1, 3, 4, 5, 6, 7, 8, 9, 10, 11, not printed: ask for those you need in one call.]" in output


@pytest.mark.parametrize(
    ("asked", "printed"),
    [
        (("§ 63 para 1", "§ 63 para 3"), ["§ 63 para 1", "§ 63 para 3"]),
        (("§ 63 para 1", "§ 63 para 1"), ["§ 63 para 1"]),
        (("§ 63 para 1 and 3",), ["§ 63"]),
        (("§ 63 para 1 and para 3",), ["§ 63"]),
        (("§ 63 para 2 to 3",), ["§ 63"]),
        (("§ 63", "§ 63 para 1"), ["§ 63", "§ 63 para 1"]),
    ],
)
async def test_every_asked_part_of_one_provision_is_printed(asked, printed):
    output = await _ask(provisions=asked)

    assert _printed(output) == printed
    assert "Not printed" not in output


async def test_a_part_printed_beside_another_is_not_named_as_left_out():
    assert "also has para 2, not printed" in await _ask(provisions=("§ 63 para 1", "§ 63 para 3"))
    assert "also has" not in await _ask(provisions=("§ 63 para 1", "§ 63 para 2", "§ 63 para 3"))
    assert "also has" not in await _ask(provisions=("§ 63",))
