from __future__ import annotations

from types import SimpleNamespace
from unittest.mock import MagicMock

import pytest
from knowledge_layer.read_passage import ReadPassageConfig
from knowledge_layer.read_passage import read_passage
from knowledge_layer.register import KnowledgeRetrievalConfig
from knowledge_layer.search import restrict_scope_to_shelf

from agent.common.source_kinds import Shelf
from agent.knowledge.schema import Chunk
from agent.knowledge.schema import ContentType
from agent.knowledge.scoping import ScopedCollection

BASE = "base_corpus"
OFFICE = "office_shelf_collection"
GUIDELINE = "OIB-RL 2.pdf"
TEXT = {BASE: "Brandschutz laut Richtlinie", OFFICE: "Brandschutz laut Bürobibliothek"}


def _chunk(collection: str) -> Chunk:
    return Chunk(
        chunk_id=f"{collection}-1",
        content=TEXT[collection],
        score=1.0,
        file_name=GUIDELINE,
        page_number=1,
        display_citation=f"{GUIDELINE}, p.1",
        content_type=ContentType.TEXT,
        metadata={"document_id": f"doc-{collection}", "page_label": "1", "chunk_ordinal": 0},
    )


class _Retriever:
    async def fetch(self, collection_name, filters, limit, order_by=None, start_from=None):
        return [_chunk(collection_name)] if collection_name in TEXT else []


@pytest.fixture
def two_shelves(monkeypatch):
    async def available(collection: str):
        return [
            SimpleNamespace(
                file_name=GUIDELINE,
                document_id=f"doc-{collection}",
                folder_path="",
                display_title=None,
                summary=None,
                tags=None,
            )
        ]

    monkeypatch.setattr("agent.knowledge.factory.get_active_retriever", lambda: _Retriever())
    monkeypatch.setattr("agent.knowledge.factory.get_available_documents_async", available)
    monkeypatch.setattr(
        "agent.knowledge.scoping.get_scoped_collections_from_context",
        lambda: [ScopedCollection(BASE, Shelf.BASE), ScopedCollection(OFFICE, Shelf.OFFICE_SHELF)],
    )
    for name in ("get_document_doc_classes", "get_document_display_titles", "get_document_folder_paths"):
        monkeypatch.setattr(f"agent.knowledge.factory.{name}", lambda _c, _f, **_k: {})


async def _read(**kwargs) -> str:
    builder = MagicMock()
    builder.get_function_config = MagicMock(return_value=KnowledgeRetrievalConfig(collection_name=BASE))
    async with read_passage(ReadPassageConfig(), builder) as info:
        return await info.single_fn(info.input_schema(**kwargs))


class TestReadingOneShelf:
    async def test_shelf_base_reads_the_shared_corpus_only(self, two_shelves):
        text = await _read(document=GUIDELINE, page=1, shelf="base")

        assert TEXT[BASE] in text
        assert TEXT[OFFICE] not in text

    async def test_shelf_office_shelf_reads_the_office_copy_only(self, two_shelves):
        text = await _read(document=GUIDELINE, page=1, shelf="office_shelf")

        assert TEXT[OFFICE] in text
        assert TEXT[BASE] not in text

    async def test_the_older_word_office_reads_the_same_shelf(self, two_shelves):
        text = await _read(document=GUIDELINE, page=1, shelf="office")

        assert TEXT[OFFICE] in text

    async def test_a_name_that_is_not_on_the_named_shelf_is_unknown_there(self, two_shelves):
        text = await _read(document="Nur im Büro.pdf", page=1, shelf="base")

        assert TEXT[BASE] not in text


def test_restrict_scope_to_shelf_keeps_every_shelf_when_none_is_named() -> None:
    entries = [ScopedCollection(BASE, Shelf.BASE), ScopedCollection(OFFICE, Shelf.OFFICE_SHELF)]

    assert restrict_scope_to_shelf(entries, None) == entries
    assert restrict_scope_to_shelf(entries, "  ") == entries
    assert [entry.collection for entry in restrict_scope_to_shelf(entries, "base")] == [BASE]


class TestReadingByCitation:
    async def test_a_citation_as_a_hit_prints_it_reads_that_document_and_page(self, two_shelves):
        text = await _read(citation=f"{GUIDELINE}, p.1", shelf="base")

        assert TEXT[BASE] in text

    async def test_a_document_that_is_named_wins_over_a_citation(self, two_shelves):
        text = await _read(document=GUIDELINE, citation="Anderes.pdf, p.9", page=1, shelf="office_shelf")

        assert TEXT[OFFICE] in text

    async def test_neither_a_document_nor_a_citation_says_what_to_pass(self, two_shelves):
        text = await _read()

        assert "Provide `document=`" in text
