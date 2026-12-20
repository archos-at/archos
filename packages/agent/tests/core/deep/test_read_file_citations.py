from __future__ import annotations

import pytest
from agent_testing.deep_turn import KB_SOURCE
from agent_testing.deep_turn import run_deep_turn
from agent_testing.deep_turn import tool_call
from langchain.agents.middleware import AgentMiddleware
from langchain_core.messages import AIMessage
from langchain_core.tools import tool

from agent.common.data_source_registry import populate_from_config
from agent.common.data_source_registry import reset_registry
from agent.common.grounding_block import GroundingBlock
from agent.common.grounding_block import GroundingHit
from agent.common.grounding_block import render_grounding_block
from agent.core.deep.middleware import grounding
from agent.core.deep.stack import BuildContext

FILE = "oib-rl-2-2023-text-80c174ce27a0.pdf"
TITLE = "OIB-Richtlinie 2, Ausgabe Mai 2023"
SEARCHED = "Diese Richtlinie gilt für Gebäude."
READ = "In Wohnungen ist je ein unvernetzter Rauchwarnmelder in Aufenthaltsräumen anzuordnen."


def _block(tool_name: str, page: int, body: str) -> str:
    hit = GroundingHit(
        citation_key=f"{FILE}, p.{page}",
        file_name=FILE,
        document_id=f"doc:base_corpus:{FILE}",
        page=page,
        shelf="base",
        collection="base_corpus",
        doc_class=None,
        display_title=TITLE,
        folder_path=None,
        clause=None,
        score=1.0,
        content_type="text",
        provenance=None,
        stored_image_index=None,
        status_note=None,
        body=body,
        path=f"/law/oib/{FILE}",
    )
    block = GroundingBlock(preamble="", degraded_banner="", hits=(hit,), lanes=(), tool=tool_name)
    return render_grounding_block(block)


@tool(description="Search the internal knowledge base.")
def knowledge_search(query: str) -> str:
    return _block("knowledge_search", 4, SEARCHED)


@tool(description="Read a file of the estate.")
def read_file(file_path: str, pages: str = "") -> str:
    return _block("read_file", 5, READ)


class _Filesystem(AgentMiddleware):
    tools = [read_file]


@pytest.fixture(autouse=True)
def _kb_source():
    reset_registry()
    populate_from_config([KB_SOURCE])
    yield
    reset_registry()


@pytest.mark.asyncio
async def test_a_page_read_only_through_read_file_becomes_a_numbered_source_with_its_title():
    bound = (knowledge_search,)
    (production_grounding,) = grounding.middleware(BuildContext(config=None, builder=None, tools=bound, backend=None))
    answer = (
        f"Die Richtlinie gilt für Gebäude [1]. Rauchwarnmelder sind anzuordnen [2].\n\n"
        f"**Quellen:**\n- [1] {FILE}, p.4\n- [2] {FILE}, p.5"
    )
    script = [
        tool_call("knowledge_search", {"query": "OIB 2"}, "1"),
        tool_call("read_file", {"file_path": f"/law/oib/{FILE}", "pages": "5"}, "2"),
        AIMessage(answer),
    ]

    turn = await run_deep_turn(script, bound, outer=[_Filesystem()], grounding=production_grounding, question="OIB 2?")

    sources = {source["citation_key"]: source for source in turn.answer_result["verified_sources"]}
    assert set(sources) == {f"{FILE}, p.4", f"{FILE}, p.5"}
    assert sources[f"{FILE}, p.5"]["title"] == TITLE
    assert "[2]" in turn.answer_result["content"]
