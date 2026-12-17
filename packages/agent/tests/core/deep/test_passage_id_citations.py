from __future__ import annotations

import pytest
from agent_testing.deep_turn import KB_SOURCE
from agent_testing.deep_turn import run_deep_turn
from agent_testing.deep_turn import tool_call
from langchain_core.messages import AIMessage
from langchain_core.messages import AIMessageChunk
from langchain_core.messages import ToolMessage
from langchain_core.tools import tool
from langgraph.checkpoint.memory import InMemorySaver

from agent.citations.entries import SourceEntry
from agent.citations.registry import SourceRegistry
from agent.citations.uncited_law import law_named_but_uncited
from agent.common.data_source_registry import populate_from_config
from agent.common.data_source_registry import reset_registry
from agent.common.grounding_block import GroundingBlock
from agent.common.grounding_block import GroundingHit
from agent.common.grounding_block import render_grounding_block
from agent.common.wire_v2 import StateSnapshotBody
from agent.common.wire_v2 import TextMessageContentBody
from agent.core.answer_pipeline import settle_streamed_citations
from agent.core.deep.middleware.cite import cite_anchor
from agent.core.live_answer import LiveAnswer
from agent.turn.answer_stream import MessagesAnswerRelay

STAIRS = "Die lichte Durchgangshoehe von Treppen muss mindestens 2,10 m betragen."
RAILS = "Gelaender sind ab einer Absturzhoehe von 60 cm erforderlich."
OLD_EDITION = "Fluchtwege duerfen hoechstens 40 m lang sein."


def _hit(file_name: str, clause: str, body: str) -> GroundingHit:
    return GroundingHit(
        citation_key=f"{file_name}, p.12",
        file_name=file_name,
        page=12,
        shelf="base",
        collection="base_corpus",
        doc_class="law",
        display_title="OIB-Richtlinie 4",
        folder_path=None,
        clause=clause,
        score=0.9,
        content_type="text",
        provenance=None,
        stored_image_index=None,
        status_note=None,
        body=body,
    )


@tool(description="Search the internal knowledge base.")
def knowledge_search(query: str) -> str:
    hits = (
        _hit("oib-rl-4-2023.pdf", "5.1", STAIRS),
        _hit("oib-rl-4-2023.pdf", "5.2", RAILS),
        _hit("oib-rl-4-2019.pdf", "5.1", OLD_EDITION),
    )
    return render_grounding_block(
        GroundingBlock(preamble="Found 3 results.", degraded_banner="", hits=hits, lanes=(), tool="knowledge_search")
    )


@pytest.fixture(autouse=True)
def _kb_source():
    reset_registry()
    populate_from_config([KB_SOURCE])
    yield
    reset_registry()


ANSWER = "Gelaender ab 60 cm [S2]. Treppen mindestens 2,10 m [S1], so schon in der Fassung 2019 [S3]."


async def _first_turn(registry: SourceRegistry, saver: InMemorySaver):
    script = [tool_call("knowledge_search", {"query": "Treppe"}), AIMessage(ANSWER)]
    return await run_deep_turn(script, [knowledge_search], question="Treppe?", registry=registry, saver=saver)


async def test_the_model_reads_turn_wide_ids_and_the_answer_binds_each_passage_it_names():
    turn = await _first_turn(SourceRegistry(), InMemorySaver())

    (result,) = [message for message in turn.messages if isinstance(message, ToolMessage)]
    assert [line for line in result.content.splitlines() if line.startswith("### ")] == [
        "### [S1] Punkt 5.1 · `oib-rl-4-2023.pdf, p.12`",
        "### [S2] Punkt 5.2 · `oib-rl-4-2023.pdf, p.12`",
        "### [S3] Punkt 5.1 · `oib-rl-4-2019.pdf, p.12`",
    ]
    sources = turn.answer_result["verified_sources"]
    assert [(s["number"], s["citation_key"], s["clause"]) for s in sources] == [
        (1, "oib-rl-4-2023.pdf, p.12", "5.2"),
        (2, "oib-rl-4-2023.pdf, p.12", "5.1"),
        (3, "oib-rl-4-2019.pdf, p.12", "5.1"),
    ]
    assert RAILS[:30] in sources[0]["snippet"] and STAIRS[:30] in sources[1]["snippet"]


async def test_the_history_the_next_turn_reads_holds_numbers_and_a_list_never_an_id():
    registry, saver = SourceRegistry(), InMemorySaver()
    await _first_turn(registry, saver)

    script = [tool_call("knowledge_search", {"query": "Gelaender"}, "2"), AIMessage("Wie zuvor [S2].")]
    second = await run_deep_turn(script, [knowledge_search], question="Und?", registry=registry, saver=saver)

    answers = [m for m in second.messages if isinstance(m, AIMessage) and not m.tool_calls]
    first_answer, second_answer = (str(m.content) for m in answers)
    assert "[S" not in first_answer and "[S" not in second_answer
    assert first_answer.startswith("Gelaender ab 60 cm [1]. Treppen mindestens 2,10 m [2]")
    assert "\n\n## Quellen\n- [1] [KB] oib-rl-4-2023.pdf, p.12\n- [2] [KB] oib-rl-4-2023.pdf, p.12\n" in first_answer
    (again,) = second.answer_result["verified_sources"]
    assert (again["number"], again["clause"]) == (1, "5.2"), "a passage read again keeps its id"


async def test_the_streamed_text_and_the_live_settle_number_the_ids_as_the_turn_will():
    turn = await _first_turn(SourceRegistry(), InMemorySaver())
    relay = MessagesAnswerRelay("m1", lambda handed: LiveAnswer(turn.registry, handed=handed))
    bodies = []
    for start in range(0, len(ANSWER), 4):
        bodies += await relay.feed(
            AIMessageChunk(content=ANSWER[start : start + 4], id="run-1"), {"langgraph_node": "model"}
        )
    bodies += await relay.feed(
        AIMessageChunk(content="", id="run-1", chunk_position="last"), {"langgraph_node": "model"}
    )
    bodies += await relay.close()

    streamed = "".join(body.delta for body in bodies if isinstance(body, TextMessageContentBody))
    (snapshot,) = [body.snapshot for body in bodies if isinstance(body, StateSnapshotBody)]
    assert streamed == "Gelaender ab 60 cm [1]. Treppen mindestens 2,10 m [2], so schon in der Fassung 2019 [3]."
    assert snapshot.text == turn.answer_result["content"].rstrip()
    assert [source.number for source in snapshot.sources] == [1, 2, 3]


def test_the_live_settle_needs_no_written_list_when_the_answer_cites_by_id():
    registry = SourceRegistry()
    registry.add_passage(SourceEntry(citation_key="a.pdf, p.1", chunk_text="Text.", collection="base_corpus"))

    settled = settle_streamed_citations("Wert [S1].", "", registry)

    assert settled is not None and settled.content.startswith("Wert [1].\n\n## Quellen\n- [1] ")
    assert settle_streamed_citations("Wert ohne Beleg.", "", registry) is None


async def test_an_answer_citing_by_id_is_not_asked_to_cite_again_and_the_ask_names_ids():
    turn = await _first_turn(SourceRegistry(), InMemorySaver())
    read = [passage.entry for passage in turn.registry.passages()]

    assert law_named_but_uncited("Nach der OIB-Richtlinie 4 gilt 2,10 m [S1].", read) == {}
    named = law_named_but_uncited("Nach der OIB-Richtlinie 4 gilt 2,10 m.", read)
    assert "[S1] [S2] `oib-rl-4-2023.pdf, p.12`" in cite_anchor(named, turn.registry)
