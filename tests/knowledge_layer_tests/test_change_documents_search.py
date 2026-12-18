from __future__ import annotations

from types import SimpleNamespace

import pytest
from agent_testing.passages import cited_keys
from agent_testing.passages import grounding_capture  # noqa: F401
from knowledge_layer.register import KnowledgeRetrievalConfig
from knowledge_layer.search import KnowledgeSearch

from agent.common.knowledge_context import set_turn_knowledge_context
from agent.common.source_kinds import Shelf
from agent.knowledge.schema import Chunk
from agent.knowledge.schema import ContentType
from agent.knowledge.schema import RetrievalResult
from agent.knowledge.scoping import ScopedCollection

pytestmark = pytest.mark.usefixtures("grounding_capture")

BASE = "base_corpus"
CHANGES_2 = "aenderungen_oib-rl_2_ausgabe_mai_2023.pdf"
CHANGES_22 = "aenderungen_oib-rl_2.2_ausgabe_mai_2023.pdf"
RULE_2 = "oib-rl_2_ausgabe_mai_2023.pdf"
ARGUMENTS = dict.fromkeys(
    ("filters", "doc_class", "title_contains", "file_name", "folder", "context", "group_by", "shelf")
    + ("document_type", "refers_to"),
    None,
)
STORED_CLASSES = {"oib_guideline": "oib_richtlinie", "oib_amendment": "oib_aenderung"}
CHANGE_CLASS_STORED = "oib_aenderung"


def _chunk(file_name: str, doc_class: str) -> Chunk:
    return Chunk(
        chunk_id=file_name,
        content="Von jeder Stelle muss in höchstens 40 m Gehweglänge ein Ausgang erreichbar sein.",
        score=0.9,
        file_name=file_name,
        page_number=1,
        display_citation=f"{file_name}, p.1",
        content_type=ContentType.TEXT,
        metadata={"collection": BASE, "page_label": "1", "doc_class": doc_class},
    )


class _Store:
    backend_name = "fake"
    embed_model_name = "fake-embedder"

    def __init__(self) -> None:
        self.filters: list = []
        self.chunks = [
            _chunk(RULE_2, "oib_guideline"),
            _chunk(CHANGES_22, "oib_amendment"),
            _chunk(CHANGES_2, "oib_amendment"),
        ]

    def _allowed(self, chunk: Chunk, filters) -> bool:
        if not filters:
            return True
        if "$and" in filters:
            return all(self._allowed(chunk, clause) for clause in filters["$and"])
        payload = {"file_name": chunk.file_name, "doc_class": STORED_CLASSES[chunk.metadata["doc_class"]]}
        return all(_holds(payload.get(field), condition) for field, condition in filters.items())

    async def retrieve(self, query, collection_name, top_k, filters=None):
        self.filters.append(filters)
        found = [chunk.model_copy(deep=True) for chunk in self.chunks if self._allowed(chunk, filters)]
        return RetrievalResult(chunks=found, query=query, backend="fake", success=True)


def _holds(value, condition) -> bool:
    if not isinstance(condition, dict):
        return value == condition
    (operator, operand), *_ = condition.items()
    return {
        "$eq": lambda: value == operand,
        "$ne": lambda: value != operand,
        "$in": lambda: value in operand,
        "$nin": lambda: value not in operand,
    }.get(operator, lambda: True)()


@pytest.fixture(autouse=True)
def _base_only(monkeypatch):
    scope = [ScopedCollection(BASE, Shelf.BASE)]
    monkeypatch.setattr("agent.knowledge.scoping.get_scoped_collections_from_context", lambda: scope)
    set_turn_knowledge_context(None)

    async def listed(collection):
        return [
            SimpleNamespace(file_name=chunk.file_name, doc_class=chunk.metadata["doc_class"])
            for chunk in _Store().chunks
        ]

    monkeypatch.setattr("agent.knowledge.get_available_documents_async", listed)


async def _cited(query: str, store: _Store, **narrowing) -> list[str]:
    config = KnowledgeRetrievalConfig(collection_name=BASE, top_k=3, max_chunks_per_document=0)
    arguments = {**ARGUMENTS, **narrowing}
    out = await KnowledgeSearch(config, store).search(query, match="meaning", stemmed=False, **arguments)
    return [key.removesuffix(", p.1") for key in cited_keys(out)]


async def test_a_rule_question_never_reads_a_change_document():
    store = _Store()
    assert await _cited("Fluchtweglänge GK 4", store) == [RULE_2]
    assert all(f"'$nin': ['{CHANGE_CLASS_STORED}']" in str(filters) for filters in store.filters)


async def test_a_change_question_returns_the_changes_of_the_named_guideline_first():
    store = _Store()
    cited = await _cited("Was hat sich in der OIB-Richtlinie 2 Ausgabe 2023 gegenüber 2019 geändert?", store)
    assert cited[0] == CHANGES_2
    assert set(cited) == {CHANGES_2, CHANGES_22, RULE_2}
    narrowed = [str(filters) for filters in store.filters]
    assert any(f"'doc_class': {{'$in': ['{CHANGE_CLASS_STORED}']}}" in filters for filters in narrowed)
    assert any(f"'$in': ['{CHANGES_2}']" in filters for filters in narrowed)


async def test_a_change_document_named_by_its_file_is_read():
    store = _Store()
    assert CHANGES_2 in await _cited("Änderungen", store, file_name=CHANGES_2)
    assert any(f"'$eq': '{CHANGES_2}'" in str(filters) for filters in store.filters)


async def test_the_change_documents_are_read_when_their_class_is_asked_for():
    store = _Store()
    assert set(await _cited("Fluchtweglänge", store, doc_class="oib_amendment")) == {CHANGES_2, CHANGES_22}


async def test_a_change_answer_leads_with_what_the_change_list_is_and_how_to_see_the_difference():
    config = KnowledgeRetrievalConfig(collection_name=BASE, top_k=3, max_chunks_per_document=0)
    query = "OIB-Richtlinie 2 Ausgabe 2023 wesentliche Änderungen gegenüber Ausgabe 2019"
    out = await KnowledgeSearch(config, _Store()).search(query, match="meaning", stemmed=False, **ARGUMENTS)

    assert out.startswith('What changed: "Änderungen zu OIB-Richtlinie 2, Ausgabe Mai 2023" is the change list; ')
    assert 'call-operation {"name":"knowledge-search","input":{"query":"OIB-Richtlinie 2"}}' in out
    assert "a change list against the edition before, not law;" in out
