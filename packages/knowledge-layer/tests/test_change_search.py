from __future__ import annotations

from types import SimpleNamespace
from unittest.mock import MagicMock

import pytest
from knowledge_layer.register import KnowledgeRetrievalConfig
from knowledge_layer.register import knowledge_retrieval
from knowledge_layer_testing.family_corpus import BASE
from knowledge_layer_testing.family_corpus import citations
from knowledge_layer_testing.family_corpus import clause_chunk
from knowledge_layer_testing.family_corpus import install_corpus
from knowledge_layer_testing.family_corpus import marked_chunk

from agent.common.grounding_block import begin_grounding_capture
from agent.common.grounding_block import end_grounding_capture

QUESTION = "OIB-Richtlinie 2 wesentliche Änderungen gegenüber 2019"
CHANGES = "aenderungen_oib-rl_2_ausgabe_mai_2023.pdf"
GUIDE_CHANGES = "aenderungen_oib-rl_2_leitfaden_ausgabe_mai_2023.pdf"
RL_6 = "oib-rl_6_ausgabe_september_2025.pdf"
MARKED = [
    marked_chunk(CHANGES, "0", 4, "0 Vorbemerkungen\neingehalten werden[+, wobei Wechselwirkungen+]."),
    marked_chunk(CHANGES, "3.5.12", 8, "[+3.5.12 Für Fassadenbegrünungen gilt:+]"),
    marked_chunk(CHANGES, "7.1.8", 15, "[~7.1.8~] Wirtschaftsgebäude"),
    marked_chunk(CHANGES, "11", 23, "11 Sondergebäude\n[+− mit mehr als 4.800 m²,+]"),
]


def _plain(file_name: str, clause: str, doc_class: str, marks: list | None = None):
    chunk = clause_chunk(file_name, clause, clause.count(".") + 1, "Text", 4)
    chunk.metadata["doc_class"] = doc_class
    if marks is not None:
        chunk.metadata.update(change_marks=marks, changes_against="Ausgabe April 2019")
    return chunk


RANKED = [
    MARKED[0],
    _plain(CHANGES, "12", "oib_amendment", []),
    _plain(CHANGES, "7", "oib_amendment", []),
    _plain(GUIDE_CHANGES, "3.2", "oib_amendment", []),
    _plain(RL_6, "0", "oib_guideline"),
]


@pytest.fixture(autouse=True)
def _capturing():
    token = begin_grounding_capture()
    yield
    end_grounding_capture(token)


@pytest.fixture
def change_store(monkeypatch):
    rows = [SimpleNamespace(file_name=name, display_title=None, doc_class="oib_amendment") for name in (CHANGES,)]
    store = install_corpus(monkeypatch, {"2": "oib-rl_2_ausgabe_mai_2023.pdf"}, ranked=RANKED, companions=tuple(rows))

    async def listed(collection):
        return rows

    async def fetch(collection_name, filters, limit, order_by=None, start_from=None):
        return [chunk.model_copy(deep=True) for chunk in MARKED] if CHANGES in str(filters) else []

    monkeypatch.setattr("agent.knowledge.get_available_documents_async", listed)
    store.fetch = fetch
    return store


async def _search(query: str) -> str:
    config = KnowledgeRetrievalConfig(
        collection_name=BASE,
        include_base_collection=True,
        include_session_collection=False,
        generate_summary=False,
        top_k=10,
        max_chunks_per_document=0,
    )
    async with knowledge_retrieval(config, MagicMock()) as info:
        return await info.single_fn(info.input_schema(query=query))


async def test_a_change_question_answers_with_the_marked_passages_content_first(change_store):
    out = await _search(QUESTION)

    assert citations(out) == [f"{CHANGES}, p.{page}" for page in (4, 8, 23, 15)]
    assert "Bauführungen im Bestand" not in out


async def test_a_change_question_naming_a_guideline_leaves_out_the_others_and_says_so(change_store):
    out = await _search(QUESTION)

    assert RL_6 not in out
    assert out.rstrip().endswith(
        "Left out 1 passage of 1 document that name another guideline, or office files that name none of those "
        "asked. To search them too, name their guideline in the question, or pass file_name or folder."
    )


async def test_a_degraded_search_the_guideline_scope_left_empty_still_says_what_it_left_out():
    from knowledge_layer.search.ranked_search import RankedSearch

    from agent.knowledge.schema import RetrievalResult

    search = SimpleNamespace(
        query=QUESTION,
        guidelines_left_out={RL_6: ("file", BASE, RL_6)},
        folder_task=None,
        outcome=SimpleNamespace(record_chunks=lambda _chunks: None, failed=False),
        _notice=lambda _merged, _branch: "",
    )
    merged = RetrievalResult(chunks=[], query=QUESTION, backend="qdrant", success=True, error_message="org_x: mismatch")

    out = await RankedSearch._rendered(search, merged, None, None, None, "")

    assert out.endswith("To search them too, name their guideline in the question, or pass file_name or folder.")
