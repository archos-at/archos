from __future__ import annotations

import pytest
from agent_testing.deep_turn import run_deep_turn
from agent_testing.deep_turn import tool_call
from agent_testing.grounding import grounding_hit
from langchain.agents.middleware import AgentMiddleware
from langchain_core.messages import AIMessage
from langchain_core.tools import tool

from agent.common.grounding_block import GroundingBlock
from agent.common.grounding_block import render_grounding_block
from agent.common.source_records import SourceVersion
from agent.core.deep.middleware import grounding
from agent.core.deep.stack import BuildContext

pytestmark = pytest.mark.usefixtures("kb_source")

FILE = "oib-rl-2-2023-text-80c174ce27a0.pdf"
TITLE = "OIB-Richtlinie 2, Ausgabe Mai 2023"
VERSION = SourceVersion(id="cccccccc-0000-4000-8000-00000000000c", number=2, content_hash="sha256:ab12")
SEARCHED = "Diese Richtlinie gilt für Gebäude."
READ = "In Wohnungen ist je ein unvernetzter Rauchwarnmelder in Aufenthaltsräumen anzuordnen."


def _block(tool_name: str, page: int, body: str, version: SourceVersion | None = None) -> str:
    hit = grounding_hit(
        file_name=FILE,
        document_id=f"doc:base_corpus:{FILE}",
        page=page,
        display_title=TITLE,
        body=body,
        path=f"/law/oib/{FILE}",
        version=version,
    )
    block = GroundingBlock(preamble="", degraded_banner="", hits=(hit,), lanes=(), tool=tool_name)
    return render_grounding_block(block)


@tool(description="Search the internal knowledge base.")
def knowledge_search(query: str) -> str:
    return _block("knowledge_search", 4, SEARCHED)


@tool(description="Read a file of the estate.")
def read_file(file_path: str, pages: str = "") -> str:
    return _block("read_file", 5, READ, VERSION)


class _Filesystem(AgentMiddleware):
    tools = [read_file]


async def test_a_page_read_only_through_read_file_becomes_a_numbered_source_with_its_title_and_version():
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
    assert sources[f"{FILE}, p.5"]["version"] == {"id": VERSION.id, "number": 2, "content_hash": "sha256:ab12"}
    assert "version" not in sources[f"{FILE}, p.4"]
    assert "[2]" in turn.answer_result["content"]
