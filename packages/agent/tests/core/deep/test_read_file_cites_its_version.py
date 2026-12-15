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
from agent.common.source_records import SourceVersion
from agent.core.deep.middleware import grounding
from agent.core.deep.stack import BuildContext

FILE = "Brandschutzkonzept.pdf"
DOCUMENT_ID = "bbbbbbbb-0000-4000-8000-00000000000b"
VERSION = SourceVersion(id="cccccccc-0000-4000-8000-00000000000c", number=2, content_hash="sha256:ab12")
SEARCHED = "Das Konzept gilt für das ganze Haus."
READ = "Der zweite Fluchtweg führt über das Stiegenhaus B."


def _block(tool_name: str, page: int, body: str, version: SourceVersion | None) -> str:
    hit = GroundingHit(
        citation_key=f"{FILE}, p.{page}",
        file_name=FILE,
        document_id=DOCUMENT_ID,
        page=page,
        shelf="base",
        collection="base_corpus",
        doc_class=None,
        display_title=FILE,
        folder_path=None,
        clause=None,
        score=1.0,
        content_type="text",
        provenance=None,
        stored_image_index=None,
        status_note=None,
        body=body,
        version=version,
    )
    return render_grounding_block(
        GroundingBlock(preamble="", degraded_banner="", hits=(hit,), lanes=(), tool=tool_name)
    )


@tool(description="Search the internal knowledge base.")
def knowledge_search(query: str) -> str:
    return _block("knowledge_search", 1, SEARCHED, None)


@tool(description="Read a file of the estate.")
def read_file(file_path: str, pages: str = "") -> str:
    return _block("read_file", 3, READ, VERSION)


class _Filesystem(AgentMiddleware):
    tools = [read_file]


@pytest.fixture(autouse=True)
def _kb_source():
    reset_registry()
    populate_from_config([KB_SOURCE])
    yield
    reset_registry()


@pytest.mark.asyncio
async def test_a_passage_read_from_a_stored_version_is_cited_with_that_version_and_a_search_hit_is_not():
    bound = (knowledge_search,)
    (production_grounding,) = grounding.middleware(BuildContext(config=None, builder=None, tools=bound, backend=None))
    answer = (
        f"Das Konzept gilt für das ganze Haus [1]. Der zweite Fluchtweg führt über Stiege B [2].\n\n"
        f"**Quellen:**\n- [1] {FILE}, p.1\n- [2] {FILE}, p.3"
    )
    script = [
        tool_call("knowledge_search", {"query": "Fluchtweg"}, "1"),
        tool_call("read_file", {"file_path": f"/projekt/{FILE}", "pages": "3"}, "2"),
        AIMessage(answer),
    ]

    turn = await run_deep_turn(
        script, bound, outer=[_Filesystem()], grounding=production_grounding, question="Fluchtweg?"
    )

    sources = {source["citation_key"]: source for source in turn.answer_result["verified_sources"]}
    assert sources[f"{FILE}, p.3"]["version"] == {"id": VERSION.id, "number": 2, "content_hash": "sha256:ab12"}
    assert "version" not in sources[f"{FILE}, p.1"]
