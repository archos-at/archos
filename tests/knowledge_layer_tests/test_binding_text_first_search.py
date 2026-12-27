from __future__ import annotations

import pytest
from agent_testing.passages import cited_keys
from agent_testing.passages import grounding_capture  # noqa: F401
from knowledge_layer.register import KnowledgeRetrievalConfig
from knowledge_layer.search import KnowledgeSearch

from agent.common.knowledge_context import EditionUse
from agent.common.knowledge_context import KnowledgeContext
from agent.common.knowledge_context import set_turn_knowledge_context
from agent.common.source_kinds import Shelf
from agent.knowledge.schema import Chunk
from agent.knowledge.schema import ContentType
from agent.knowledge.schema import RetrievalResult
from agent.knowledge.scoping import ScopedCollection

pytestmark = pytest.mark.usefixtures("grounding_capture")

BASE = "base_corpus"
BINDING, NEWER, NEWER_NOTES = "edition:rl2-2019", "edition:rl2-2023", "edition:rl2-notes-2023"
ARGUMENTS = dict.fromkeys(
    ("filters", "doc_class", "title_contains", "file_name", "folder", "context", "group_by", "shelf")
    + ("document_type", "refers_to"),
    None,
)


def _chunk(file_name: str, edition: str) -> Chunk:
    return Chunk(
        chunk_id=file_name,
        content="Von jeder Stelle muss in höchstens 40 m Gehweglänge ein Ausgang erreichbar sein.",
        score=0.9,
        file_name=file_name,
        page_number=1,
        display_citation=f"{file_name}, p.1",
        content_type=ContentType.TEXT,
        metadata={"collection": BASE, "page_label": "1", "knowledge_edition_id": edition},
    )


RANKED = [_chunk("rl2-notes-2023.pdf", NEWER_NOTES), _chunk("rl2-2023.pdf", NEWER), _chunk("rl2-2019.pdf", BINDING)]
BINDING_TEXT = RANKED[2:]


class _Store:
    backend_name = "fake"
    embed_model_name = "fake-embedder"

    def __init__(self, ranked: list[Chunk] = RANKED, binding_text: list[Chunk] = BINDING_TEXT) -> None:
        self.ranked = ranked
        self.binding_text = binding_text
        self.filters: list = []

    async def retrieve(self, query, collection_name, top_k, filters=None):
        self.filters.append(filters)
        found = self.binding_text if "knowledge_edition_id" in str(filters) else self.ranked
        chunks = [chunk.model_copy(deep=True) for chunk in found] if collection_name == BASE else []
        return RetrievalResult(chunks=chunks, query=query, backend="fake", success=True)


@pytest.fixture(autouse=True)
def _in_styria(monkeypatch):
    scope = [ScopedCollection(BASE, Shelf.BASE)]
    monkeypatch.setattr("agent.knowledge.scoping.get_scoped_collections_from_context", lambda: scope)
    uses = (
        EditionUse(work_id="work:rl2", edition_id=BINDING, role="binding", via="territory"),
        EditionUse(work_id="work:rl2", edition_id=NEWER, role="guidance", via="territory"),
    )
    set_turn_knowledge_context(KnowledgeContext(gate="core", retrieval_countries=frozenset({"AT"}), uses=uses))
    yield
    set_turn_knowledge_context(None)


async def _cited(query: str, store: _Store | None = None) -> list[str]:
    config = KnowledgeRetrievalConfig(collection_name=BASE, top_k=3, max_chunks_per_document=0)
    out = await KnowledgeSearch(config, store or _Store()).search(query, match="meaning", stemmed=False, **ARGUMENTS)
    return cited_keys(out)


async def test_the_binding_edition_leads_and_the_others_follow():
    store = _Store(binding_text=[])
    assert await _cited("Fluchtweglänge", store) == [
        "rl2-2019.pdf, p.1",
        "rl2-notes-2023.pdf, p.1",
        "rl2-2023.pdf, p.1",
    ]


async def test_a_question_naming_an_edition_does_not_override_the_site_binding():
    store = _Store(binding_text=[])
    assert await _cited("Fluchtweglänge Ausgabe 2023", store) == [
        "rl2-2019.pdf, p.1",
        "rl2-notes-2023.pdf, p.1",
        "rl2-2023.pdf, p.1",
    ]


async def test_the_binding_text_is_searched_on_its_own_and_reaches_the_answer():
    store = _Store(ranked=RANKED[:2])
    assert (await _cited("Fluchtweglänge", store))[0] == "rl2-2019.pdf, p.1"
    narrowed = [f for f in store.filters if "knowledge_edition_id" in str(f)]
    assert narrowed == [{"$and": [store.filters[0], {"knowledge_edition_id": {"$in": [BINDING]}}]}]


async def test_without_a_binding_edition_the_base_is_searched_once():
    set_turn_knowledge_context(None)
    store = _Store()
    await _cited("Fluchtweglänge", store)
    assert len(store.filters) == 1


class _SiteTextDown(_Store):
    async def retrieve(self, query, collection_name, top_k, filters=None):
        if "knowledge_edition_id" in str(filters):
            raise ConnectionError("site text down")
        return await super().retrieve(query, collection_name, top_k, filters)


async def test_a_failed_site_text_search_keeps_the_first_one():
    assert len(await _cited("Fluchtweglänge", _SiteTextDown())) == 3
