from __future__ import annotations

import pytest
from agent_testing.deep_chat import ScriptedChatModel
from agent_testing.deep_chat import deep_harness
from langchain_core.messages import AIMessage
from langchain_core.messages import ToolMessage
from langchain_core.tools import tool

from agent import project_context
from agent.citations import session as citation_session
from agent.common.data_source_registry import populate_from_config
from agent.common.data_source_registry import reset_registry
from agent.common.grounding_block import GroundingBlock
from agent.common.grounding_block import GroundingHit
from agent.common.grounding_block import render_grounding_block

STAIRS = "Die lichte Durchgangshoehe von Treppen muss mindestens 2,10 m betragen."
ESCAPE = "Fluchtwege duerfen hoechstens 40 m lang sein."
THREAD = "conv-old"


def _hit(file_name: str, body: str) -> GroundingHit:
    return GroundingHit(
        citation_key=f"{file_name}, p.12",
        file_name=file_name,
        page=12,
        shelf="base",
        collection="base_corpus",
        doc_class="law",
        display_title=file_name,
        folder_path=None,
        clause="5.1",
        score=0.9,
        content_type="text",
        provenance=None,
        stored_image_index=None,
        status_note=None,
        body=body,
    )


HITS = {"Treppe": _hit("oib-rl-4-2023.pdf", STAIRS), "Fluchtweg": _hit("oib-rl-2-2023.pdf", ESCAPE)}


@tool(description="Search the internal knowledge base.")
def knowledge_search(query: str) -> str:
    return render_grounding_block(
        GroundingBlock(
            preamble="Found 1 result.", degraded_banner="", hits=(HITS[query],), lanes=(), tool="knowledge_search"
        )
    )


@pytest.fixture(autouse=True)
def _knowledge(monkeypatch):
    populate_from_config(
        [{"id": "base_corpus", "name": "OIB", "description": "OIB knowledge.", "tools": ["knowledge_search"]}]
    )
    monkeypatch.setattr(project_context, "get_conversation_id_from_context", lambda: THREAD)
    monkeypatch.setattr(citation_session, "_REGISTRY_CACHE_PREFIX", "citations-test:")
    yield
    citation_session._session_registries.clear()
    reset_registry()


def _search(query: str, call_id: str) -> AIMessage:
    return AIMessage(content="", tool_calls=[{"name": "knowledge_search", "args": {"query": query}, "id": call_id}])


async def test_a_conversation_whose_sources_expired_never_gives_an_old_passage_id_to_a_new_passage(monkeypatch) -> None:
    monkeypatch.setattr("agent.common.cache.get_json", lambda *_a, **_k: None)
    model = ScriptedChatModel(
        script=[
            _search("Treppe", "c1"),
            AIMessage(content="Mindestens 2,10 m [S1]."),
            _search("Fluchtweg", "c2"),
            AIMessage(content="Treppen brauchen 2,10 m [S1], Fluchtwege höchstens 40 m [S2]."),
        ]
    )
    harness = deep_harness(model, [knowledge_search])
    await harness.turn("Treppe?", thread_id=THREAD)
    citation_session._session_registries.clear()
    second = await harness.turn("Und der Fluchtweg?", thread_id=THREAD)

    results = [str(message.content) for message in second.state.messages if isinstance(message, ToolMessage)]
    assert "[S1]" in results[0] and "[S2]" in results[1]
    assert [source["snippet"] for source in second.result.model_dump()["sources"]] == [ESCAPE]
