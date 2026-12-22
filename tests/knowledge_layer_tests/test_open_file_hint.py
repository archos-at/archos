from __future__ import annotations

from unittest.mock import MagicMock

import pytest
from agent_testing.passages import cited_keys
from agent_testing.passages import grounding_capture  # noqa: F401
from knowledge_layer import register as register_module
from knowledge_layer.register import KnowledgeRetrievalConfig
from knowledge_layer.register import knowledge_retrieval

from agent.common.focus_file import set_turn_intent
from agent.common.source_kinds import Shelf
from agent.knowledge.schema import AvailableDocument
from agent.knowledge.schema import Chunk
from agent.knowledge.schema import ContentType
from agent.knowledge.schema import RetrievalResult
from agent.knowledge.scoping import ScopedCollection
from agent.knowledge.turn_inventory import set_turn_documents

pytestmark = pytest.mark.usefixtures("grounding_capture")

BASE = "base_corpus"
PROJECT = "proj_1"
OFFICE = "archiv_org"
OPEN = "Baubeschreibung.pdf"


def _chunk(file_name: str, page: int, collection: str, shelf: str) -> Chunk:
    return Chunk(
        chunk_id=f"{collection}-{file_name}-{page}",
        content="Fluchtwege sind freizuhalten.",
        score=0.9,
        file_name=file_name,
        page_number=page,
        display_citation=f"{file_name}, p.{page}",
        content_type=ContentType.TEXT,
        metadata={"collection": collection, "page_label": str(page), "shelf": shelf},
    )


def _names(filters) -> set[str]:
    if not isinstance(filters, dict):
        return set()
    found = {filters["file_name"]["$eq"]} if isinstance(filters.get("file_name"), dict) else set()
    for key in ("$and", "$or"):
        for child in filters.get(key) or []:
            found |= _names(child)
    return found


class _Store:
    backend_name = "fake"
    embed_model_name = "fake-embedder"

    def __init__(self, pools: dict[str, list[Chunk]]):
        self.pools = pools

    async def retrieve(self, query, collection_name, top_k, filters=None):
        pool = self.pools.get(collection_name, [])
        named = _names(filters)
        if named:
            pool = [chunk for chunk in pool if chunk.file_name in named]
        return RetrievalResult(
            chunks=[chunk.model_copy(deep=True) for chunk in pool[:top_k]],
            query=query,
            backend="fake",
            success=True,
        )


@pytest.fixture
def search(monkeypatch):
    monkeypatch.setattr(
        "agent.knowledge.scoping.get_scoped_collections_from_context",
        lambda: [
            ScopedCollection(BASE, Shelf.BASE),
            ScopedCollection(PROJECT, Shelf.PROJECT),
            ScopedCollection(OFFICE, Shelf.OFFICE_SHELF),
        ],
    )
    for name in ("get_document_doc_classes", "get_document_display_titles"):
        monkeypatch.setattr(f"agent.knowledge.factory.{name}", lambda _c, _f: {})
    monkeypatch.setattr("agent.knowledge.factory.get_document_folder_paths", lambda _c, _f: {})
    monkeypatch.setattr("agent.knowledge.factory.configure_summary_db", lambda url: None)
    monkeypatch.setattr("agent.knowledge.norm_store.configure_norm_store", lambda url: None)
    monkeypatch.setattr(register_module, "_initialize_ingestor", lambda config, llm: None)
    set_turn_documents(
        [
            AvailableDocument(file_name=OPEN, collection=PROJECT, shelf="project"),
            AvailableDocument(file_name="Brandschutzkonzept.pdf", collection=PROJECT, shelf="project"),
            AvailableDocument(file_name="Musterbaubeschreibung.pdf", collection=OFFICE, shelf="office_shelf"),
        ]
    )

    async def run(pools: dict[str, list[Chunk]], top_k: int = 4, **kwargs) -> list[str]:
        monkeypatch.setattr(register_module, "_get_retriever", lambda config: _Store(pools))
        config = KnowledgeRetrievalConfig(
            collection_name=BASE,
            include_base_collection=True,
            include_session_collection=False,
            generate_summary=False,
            top_k=top_k,
            max_chunks_per_document=2,
        )
        async with knowledge_retrieval(config, MagicMock()) as info:
            out = await info.single_fn(info.input_schema(query="Fluchtwege", **kwargs))
        return cited_keys(out)

    set_turn_intent(file_name=OPEN, shelf="project")
    yield run
    set_turn_intent()
    set_turn_documents(None)


async def test_a_better_match_in_another_document_reaches_the_answer_behind_the_open_file(search):
    others = [_chunk("Brandschutzkonzept.pdf", page, PROJECT, "project") for page in range(1, 9)]
    cited = await search({PROJECT: [*others, _chunk(OPEN, 7, PROJECT, "project")]})

    assert cited[0] == f"{OPEN}, p.7"
    assert "Brandschutzkonzept.pdf, p.1" in cited


async def test_an_open_project_file_still_lets_an_office_shelf_document_through(search):
    cited = await search(
        {
            PROJECT: [_chunk(OPEN, 2, PROJECT, "project")],
            OFFICE: [_chunk("Musterbaubeschreibung.pdf", 4, OFFICE, "office_shelf")],
        }
    )

    assert cited[0] == f"{OPEN}, p.2"
    assert "Musterbaubeschreibung.pdf, p.4" in cited


class _RerankerPrefersTheOthers:
    async def rerank(self, query, chunks, top_n=None):
        return sorted(chunks, key=lambda chunk: chunk.file_name == OPEN)


@pytest.fixture
def reranker_prefers_the_others(monkeypatch):
    monkeypatch.setattr(register_module, "_cross_encoder", lambda config: _RerankerPrefersTheOthers())


@pytest.mark.parametrize("group_by", [None, "document"])
async def test_the_open_file_leads_even_when_the_reranker_puts_it_last(search, reranker_prefers_the_others, group_by):
    others = [_chunk("Brandschutzkonzept.pdf", page, PROJECT, "project") for page in range(1, 9)]
    cited = await search({PROJECT: [*others, _chunk(OPEN, 7, PROJECT, "project")]}, group_by=group_by)

    assert cited[0] == f"{OPEN}, p.7"
    assert "Brandschutzkonzept.pdf, p.1" in cited
