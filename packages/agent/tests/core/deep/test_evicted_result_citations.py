from __future__ import annotations

from types import SimpleNamespace

import pytest
from agent_testing.deep_chat import turn_context
from agent_testing.deep_turn import KB_PASSAGE
from agent_testing.deep_turn import KB_SOURCE
from agent_testing.deep_turn import run_deep_turn
from agent_testing.deep_turn import tool_call
from deepagents.backends.filesystem import FilesystemBackend
from deepagents.middleware.filesystem import FilesystemMiddleware
from knowledge_layer.estate import EstateBackend
from langchain_core.messages import AIMessage
from langchain_core.messages import ToolMessage
from langchain_core.tools import tool
from langgraph.store.memory import InMemoryStore

from agent.common.data_source_registry import populate_from_config
from agent.common.data_source_registry import reset_registry
from agent.common.grounding_block import GroundingBlock
from agent.common.grounding_block import GroundingHit
from agent.common.grounding_block import render_grounding_block
from agent.core.deep.backend import chat_backend
from agent.core.deep.middleware import grounding
from agent.tools.documents.tools import chat_filesystem

PADDING = "\n".join(f"Weitere Zeile {n} ohne Belang für die Treppe." for n in range(200))


def _hit(body: str) -> GroundingHit:
    return GroundingHit(
        citation_key="OIB-330.pdf, p.12",
        file_name="OIB-330.pdf",
        page=12,
        shelf="base",
        collection="base_corpus",
        doc_class=None,
        display_title="OIB-Richtlinie 4",
        folder_path=None,
        clause="5.1",
        score=0.9,
        content_type="text",
        provenance=None,
        stored_image_index=None,
        status_note=None,
        body=body,
    )


@tool(description="Search the internal knowledge base.")
def knowledge_search(query: str) -> str:
    hits = (_hit(f"{PADDING}\n{KB_PASSAGE}\n{PADDING}"),)
    return render_grounding_block(
        GroundingBlock(preamble="Found 1 result.", degraded_banner="", hits=hits, lanes=(), tool="knowledge_search")
    )


@pytest.fixture(autouse=True)
def _kb_source():
    reset_registry()
    populate_from_config([KB_SOURCE])
    yield
    reset_registry()


def _evicting(tmp_path) -> FilesystemMiddleware:
    backend = FilesystemBackend(root_dir=tmp_path, virtual_mode=True)
    return FilesystemMiddleware(backend=backend, tool_token_limit_before_evict=200)


async def _turn(tmp_path):
    answer = f"Es gilt: „{KB_PASSAGE.rstrip('.')}“ [1]."
    script = [tool_call("knowledge_search", {"query": "Treppe"}), AIMessage(answer)]
    return await run_deep_turn(script, [knowledge_search], question="Treppenhoehe?", outer=[_evicting(tmp_path)])


@pytest.mark.asyncio
async def test_an_evicted_search_result_still_verifies_the_number_the_answer_cites(tmp_path):
    turn = await _turn(tmp_path)

    (result,) = [message for message in turn.messages if isinstance(message, ToolMessage)]
    assert "/large_tool_results/" in result.content and KB_PASSAGE not in result.content, "the result was evicted"
    assert turn.answer_result["answer_citation_grounded"] is True
    assert [source["citation_key"] for source in turn.answer_result["verified_sources"]] == ["OIB-330.pdf, p.12"]
    assert turn.answer_result["answer_quotes_verified"] is True
    assert "[1]" in turn.answer_result["content"]


@pytest.mark.asyncio
async def test_without_the_full_result_the_number_has_nothing_to_resolve_against(tmp_path, monkeypatch):
    monkeypatch.setattr(grounding, "with_full_results", list)
    monkeypatch.setattr("agent.core.deep.middleware.settle.with_full_results", list)

    turn = await _turn(tmp_path)

    assert not turn.answer_result["verified_sources"]
    assert "[1]" not in turn.answer_result["content"]


SEARCH_CALL = "call_xI9wRB0L9EiFZScJCShIpxR6"


@pytest.mark.asyncio
async def test_the_path_an_eviction_names_reads_back_in_parts_beside_the_estate():
    estate = EstateBackend(SimpleNamespace())
    middleware = chat_filesystem(chat_backend(InMemoryStore(), estate), estate, evict_tokens=200)
    named = f"/large_tool_results/{SEARCH_CALL}"
    script = [
        tool_call("knowledge_search", {"query": "Treppe"}, SEARCH_CALL),
        tool_call("read_file", {"file_path": named, "limit": 125}, "read-1"),
        AIMessage("Nichts gefunden."),
    ]

    turn = await run_deep_turn(
        script, [knowledge_search], question="Treppenhoehe?", outer=[middleware], context=turn_context("conv-1")
    )

    evicted, read = [message for message in turn.messages if isinstance(message, ToolMessage)]
    assert f"at this path: {named}" in evicted.content
    assert read.status != "error", read.content
    assert "Source: OIB-Richtlinie 4" in read.content
