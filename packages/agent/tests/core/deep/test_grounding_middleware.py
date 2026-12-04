from __future__ import annotations

import pytest
from agent_testing.deep_turn import run_deep_turn
from agent_testing.deep_turn import tool_call
from langchain_core.messages import AIMessage
from langchain_core.messages import ToolMessage
from langchain_core.tools import tool

from agent.common.data_source_registry import populate_from_config
from agent.common.data_source_registry import reset_registry
from agent.common.grounding_block import TRACE_LANES_MARKER
from agent.core.deep.middleware.grounding import MEASURED_KEY
from agent.knowledge.restricted_use import WITHHELD_NOTICE

RESULT = (
    "Found 1 relevant document(s):\n\n"
    "--- Result 1 ---\n"
    "Source: OIB-330.pdf\n"
    "Collection: base_corpus\n"
    "Page: 12\n"
    "Citation: OIB-330.pdf, p.12\n"
    "Content Type: text\n"
    "Relevance Score: 0.88\n"
    "\n"
    "Die lichte Durchgangshoehe von Treppen muss mindestens 2,10 m betragen.\n"
    "\n"
    "## Trace-Lanes\n"
    '{"lanes":[]}\n'
)


@tool(description="Search the internal knowledge base.")
def knowledge_search(query: str) -> str:
    return RESULT


@tool(description="Search the internal knowledge base.")
def broken_search(query: str) -> str:
    raise ValueError("index down")


@tool(description="Search a restricted project folder.")
def restricted_search(query: str) -> str:
    return RESULT.replace("base_corpus", "proj_haus_r0123456789ab")


@tool(description="Measure the project's IFC/BIM model and report the provenance.")
def ifc_measure(operation: str = "measure") -> str:
    from agent.tools.bim.measure_register import _render

    measured = {
        "value": 2.703,
        "unit": "m",
        "tolerance": 0.005,
        "provenance": "computed",
        "from": ["3xR9kQvB7Fp8sT2mW1nZdY"],
        "method": "clearHeight(space 3xR9kQvB7Fp8sT2mW1nZdY)",
        "decidable": True,
    }
    model = {"model": {"filename": "Institut.ifc", "schemaVersion": "IFC4", "elements": 12043}}
    return _render("measure", measured, source=model, handle="0f1e2d3c4b5a", detail="clearHeight")


@pytest.fixture(autouse=True)
def _kb_source():
    reset_registry()
    populate_from_config(
        [
            {
                "id": "base_corpus",
                "name": "OIB Knowledge",
                "description": "Search the internal OIB knowledge base.",
                "tools": ["knowledge_search", "restricted_search", "broken_search"],
            }
        ]
    )
    yield
    reset_registry()


def _tool_messages(turn) -> list[ToolMessage]:
    return [message for message in turn.messages if isinstance(message, ToolMessage)]


@pytest.mark.asyncio
async def test_a_search_result_files_its_passage_and_reaches_the_model_without_trace_lanes():
    turn = await run_deep_turn(
        [tool_call("knowledge_search", {"query": "Treppe"}), AIMessage("Mindestens 2,10 m.")], [knowledge_search]
    )

    assert [entry.citation_key for entry in turn.registry.all_sources()] == ["OIB-330.pdf, p.12"]
    (result,) = _tool_messages(turn)
    assert TRACE_LANES_MARKER not in result.content
    assert "2,10 m" in result.content


@pytest.mark.asyncio
async def test_a_result_from_a_folder_the_turn_may_not_use_is_withheld_and_files_nothing():
    turn = await run_deep_turn(
        [tool_call("restricted_search", {"query": "Treppe"}), AIMessage("Nichts gefunden.")], [restricted_search]
    )

    (result,) = _tool_messages(turn)
    assert result.content == WITHHELD_NOTICE
    filed = turn.registry.all_sources()
    assert not any(entry.collection or "2,10 m" in (entry.chunk_text or "") for entry in filed)


@pytest.mark.asyncio
async def test_a_failed_call_is_no_source():
    from langchain.agents.middleware import AgentMiddleware

    class RenderError(AgentMiddleware):
        async def awrap_tool_call(self, request, handler):
            try:
                return await handler(request)
            except ValueError as exc:
                return ToolMessage(
                    content=f"{RESULT}\n{exc}",
                    tool_call_id=request.tool_call["id"],
                    name="broken_search",
                    status="error",
                )

    turn = await run_deep_turn(
        [tool_call("broken_search", {"query": "Treppe"}), AIMessage("Die Suche fiel aus.")],
        [broken_search],
        inner=[RenderError()],
    )

    assert turn.registry.all_sources() == []


@pytest.mark.asyncio
async def test_a_measurement_is_marked_on_its_result_and_never_filed_as_a_source():
    turn = await run_deep_turn(
        [tool_call("ifc_measure", {"operation": "measure"}), AIMessage("Die lichte Höhe ist gemessen.")],
        [ifc_measure],
    )

    (result,) = _tool_messages(turn)
    assert result.response_metadata.get(MEASURED_KEY) is True
    assert turn.registry.all_sources() == []
    assert turn.answer_result["answer_measurement_grounded"] is True
