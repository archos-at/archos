from __future__ import annotations

from types import SimpleNamespace

import pytest
from agent_testing.deep_chat import ScriptedChatModel
from agent_testing.deep_chat import deep_harness
from agent_testing.deep_turn import KB_SOURCE
from knowledge_layer.search import format_results
from langchain_core.messages import AIMessage
from langchain_core.tools import tool

from agent.common.data_source_registry import populate_from_config
from agent.common.data_source_registry import reset_registry

PASSAGES = [
    (
        "oib-rl_2_ausgabe_mai_2023.pdf",
        12,
        "base_corpus",
        "oib_guideline",
        "base",
        "Brandabschnitte sind so auszubilden.",
    ),
    ("einreichplan_og.pdf", 4, "proj_abc", None, None, "Der Einreichplan zeigt die Fluchtwege im Obergeschoss."),
    ("detail_attika.pdf", 7, "archiv_org1", None, None, "Bueroeigenes Regeldetail fuer die Attikaausbildung."),
]

ANSWER = (
    "Brandabschnitte sind nach OIB-Richtlinie 2 auszubilden [1]. "
    "Ergaenzend fordert die OENORM B 1300 eine jaehrliche Begehung [2]. "
    "Der Einreichplan zeigt die Fluchtwege im Obergeschoss [3].\n"
    "\n"
    "## Quellen\n"
    "- [1] oib-rl_2_ausgabe_mai_2023.pdf, p.12\n"
    "- [2] oenorm_b1300_2024.pdf, p.9\n"
    "- [3] einreichplan_og.pdf, p.4\n"
)


def _chunk(file_name, page, collection, doc_class, shelf, body) -> SimpleNamespace:
    metadata = {
        key: value for key, value in (("collection", collection), ("doc_class", doc_class), ("shelf", shelf)) if value
    }
    return SimpleNamespace(
        file_name=file_name,
        page_number=page,
        content=body,
        content_type=SimpleNamespace(value="text"),
        score=0.87,
        metadata=metadata,
    )


@tool(description="Search the knowledge base.")
def knowledge_search(query: str) -> str:
    result = SimpleNamespace(success=True, error_message=None, chunks=[_chunk(*p) for p in PASSAGES])
    return format_results(result, query)


@pytest.fixture(autouse=True)
def _kb_source():
    reset_registry()
    populate_from_config([KB_SOURCE])
    yield
    reset_registry()


@pytest.fixture(autouse=True)
def _empty_summary_store(tmp_path):
    from agent.knowledge import factory
    from agent.knowledge.document_metadata_store import DocumentMetadataStore

    previous = factory._document_metadata_store
    db_url = f"sqlite:///{tmp_path / 'contract.db'}"
    DocumentMetadataStore._tables_initialized.discard(db_url)
    factory.configure_summary_db(db_url)
    yield
    factory._document_metadata_store = previous


async def test_the_golden_path_holds_through_the_deep_harness():
    model = ScriptedChatModel(
        script=[
            AIMessage(
                content="", tool_calls=[{"name": "knowledge_search", "args": {"query": "Brandschutz"}, "id": "k1"}]
            ),
            AIMessage(content=ANSWER),
        ],
    )

    run = await deep_harness(model, [knowledge_search]).turn("Wie sind Brandabschnitte auszubilden?")

    result = run.result
    assert [(source.number, source.file_name) for source in result.sources] == [
        (1, "oib-rl_2_ausgabe_mai_2023.pdf"),
        (2, "einreichplan_og.pdf"),
    ], "only cited, verified sources become chips, numbered as the prose now reads"
    assert result.citations_removed is not None and result.citations_removed.count == 1
    body = result.text.split("## Quellen")[0]
    assert "Fluchtwege im Obergeschoss [2]." in body and "[3]" not in body
    assert "detail_attika.pdf" not in {source.file_name for source in result.sources}


async def test_a_looked_up_answer_hands_its_check_to_the_confidence_stage():
    from agent.stages.confidence_check import confidence_slot

    model = ScriptedChatModel(
        script=[
            AIMessage(
                content="", tool_calls=[{"name": "knowledge_search", "args": {"query": "Brandschutz"}, "id": "k1"}]
            ),
            AIMessage(content=ANSWER),
        ]
    )
    with confidence_slot() as held:
        run = await deep_harness(model, [knowledge_search]).turn("Wie sind Brandabschnitte auszubilden?")

    assert run.result.confidence_pending is True
    [deferred] = held
    assert deferred.pending.evidence.question == "Wie sind Brandabschnitte auszubilden?"
    assert any("oib-rl_2_ausgabe_mai_2023.pdf" in passage.label for passage in deferred.pending.evidence.passages)


async def test_an_answer_that_looked_nothing_up_is_not_checked():
    from agent.stages.confidence_check import confidence_slot

    with confidence_slot() as held:
        run = await deep_harness(ScriptedChatModel(script=[AIMessage(content="Hallo!")])).turn("Hallo")

    assert held == [] and run.result.confidence_pending is False
