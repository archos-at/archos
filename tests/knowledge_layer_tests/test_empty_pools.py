from __future__ import annotations

from types import SimpleNamespace
from unittest.mock import MagicMock

import pytest
from knowledge_layer import register as register_module
from knowledge_layer.register import KnowledgeRetrievalConfig
from knowledge_layer.register import knowledge_retrieval

from agent.common.retrieval_settings import reset_retrieval_settings_cache
from agent.common.source_kinds import Shelf
from agent.knowledge.inventory import set_turn_documents
from agent.knowledge.schema import AvailableDocument
from agent.knowledge.schema import Chunk
from agent.knowledge.schema import ContentType
from agent.knowledge.schema import RetrievalResult
from agent.knowledge.scoping import ScopedCollection

BASE = "base_corpus"
OFFICE = "archiv_org_A"
NO_PASSAGE = "No passage matched"

OIB_ONLY = [AvailableDocument(file_name="oib-rl_6.pdf", folder_path=None, collection=BASE, shelf="base")]
NORM_ON_THE_OFFICE_SHELF = [
    *OIB_ONLY,
    AvailableDocument(
        file_name="ÖNORM B 1600 2017-04-01.pdf", folder_path=None, collection=OFFICE, shelf="office_shelf"
    ),
]


def _chunk(file_name: str, collection: str) -> Chunk:
    return Chunk(
        chunk_id=f"{collection}-{file_name}",
        content="Die Rampenneigung darf höchstens 6 % betragen.",
        score=0.9,
        file_name=file_name,
        page_number=4,
        display_citation=f"{file_name}, p.4",
        content_type=ContentType.TEXT,
        metadata={"collection": collection, "page_label": "4"},
    )


class _Judge:
    def __init__(self) -> None:
        self.calls: list = []

    async def ainvoke(self, messages):
        self.calls.append(messages)
        return SimpleNamespace(content='{"sufficient": false, "queries": ["Rampe Neigung barrierefrei"]}')


class _Store:
    backend_name = "fake"
    embed_model_name = "fake-embedder"

    def __init__(self, pools: dict[str, list[Chunk]] | None = None, *, failing: bool = False) -> None:
        self.pools = pools or {}
        self.failing = failing
        self.calls: list[dict] = []

    async def retrieve(self, query, collection_name, top_k, filters=None):
        self.calls.append({"query": query, "collection": collection_name})
        if self.failing:
            return RetrievalResult(
                chunks=[],
                query=query,
                backend="fake",
                success=False,
                error_message="Retrieval failed: Connection refused",
            )
        return RetrievalResult(
            chunks=[chunk.model_copy(deep=True) for chunk in self.pools.get(collection_name, [])[:top_k]],
            query=query,
            backend="fake",
            success=True,
        )


@pytest.fixture
def office_turn(monkeypatch):
    monkeypatch.setattr(
        "agent.knowledge.scoping.get_scoped_collections_from_context",
        lambda: [ScopedCollection(BASE, Shelf.BASE), ScopedCollection(OFFICE, Shelf.OFFICE_SHELF)],
    )
    for name in ("get_document_doc_classes", "get_document_display_titles", "get_document_folder_paths"):
        monkeypatch.setattr(f"agent.knowledge.factory.{name}", lambda _c, _f: {})
    monkeypatch.setattr("agent.knowledge.factory.configure_summary_db", lambda url: None)
    monkeypatch.setattr("agent.knowledge.norm_store.configure_norm_store", lambda url: None)
    monkeypatch.setattr(register_module, "_initialize_ingestor", lambda config, llm: None)
    monkeypatch.delenv("INTERNAL_API_TOKEN", raising=False)
    reset_retrieval_settings_cache()

    def install(documents: list[AvailableDocument], store: _Store) -> _Judge:
        judge = _Judge()

        async def _resolve(_builder, name):
            return judge

        set_turn_documents(documents)
        monkeypatch.setattr(register_module, "_get_retriever", lambda config: store)
        monkeypatch.setattr("agent.common.get_langchain_llm", _resolve)
        return judge

    yield install
    set_turn_documents(None)


async def _search(**arguments) -> str:
    config = KnowledgeRetrievalConfig(
        collection_name=BASE,
        include_base_collection=True,
        include_session_collection=False,
        generate_summary=False,
        top_k=3,
        max_chunks_per_document=0,
        requery_llm="judge",
    )
    async with knowledge_retrieval(config, MagicMock()) as info:
        return await info.single_fn(info.input_schema(**arguments))


class TestAShelfThatHoldsNothing:
    async def test_it_says_the_shelf_is_empty_instead_of_inviting_a_reworded_retry(self, office_turn):
        store = _Store()
        judge = office_turn(OIB_ONLY, store)

        out = await _search(query="Rampenneigung ÖNORM B 1600", path="/office/")

        assert NO_PASSAGE not in out, "an empty shelf is not a missed match: rewording cannot fill it"
        assert judge.calls == [], "the sufficiency judge has nothing to judge on a shelf with no document"
        assert store.calls == [], "the inventory already says there is nothing to retrieve"


class TestATitleThatNamesNoDocument:
    async def test_it_says_no_file_matches_before_retrieving_like_the_literal_mode(self, office_turn):
        store = _Store({BASE: [_chunk("oib-rl_6.pdf", BASE)]})
        judge = office_turn(OIB_ONLY, store)

        out = await _search(query="Abstandsflächen", title_contains="Bauordnung für Wien")

        assert out.startswith("No file in scope matches"), out[:200]
        assert judge.calls == []
        assert store.calls == []

    async def test_a_title_that_names_a_document_in_scope_still_searches(self, office_turn):
        store = _Store({OFFICE: [_chunk("ÖNORM B 1600 2017-04-01.pdf", OFFICE)]})
        office_turn(NORM_ON_THE_OFFICE_SHELF, store)

        out = await _search(query="Rampenneigung", title_contains="1600")

        assert "ÖNORM B 1600 2017-04-01.pdf, p.4" in out


class TestAStoreThatFailsEverywhere:
    async def test_the_failure_reaches_the_model_instead_of_an_empty_match(self, office_turn):
        store = _Store(failing=True)
        office_turn(NORM_ON_THE_OFFICE_SHELF, store)

        out = await _search(query="Rampenneigung")

        assert NO_PASSAGE not in out, "every collection failed: that is an outage, not an empty result"
        assert "failed" in out.lower()
