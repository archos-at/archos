from __future__ import annotations

import json
from types import SimpleNamespace
from unittest.mock import MagicMock

import pytest
from knowledge_layer.read_passage import ReadPassageConfig
from knowledge_layer.read_passage import read_passage
from knowledge_layer.register import KnowledgeRetrievalConfig

from agent.common.source_kinds import Shelf
from agent.knowledge.schema import Chunk
from agent.knowledge.schema import ContentType
from agent.knowledge.scoping import ScopedCollection


def _chunk(file_name: str, clause: str, content: str) -> Chunk:
    return Chunk(
        chunk_id=f"{file_name}:{clause}",
        content=content,
        score=0.7,
        file_name=file_name,
        page_number=4,
        display_citation=f"{file_name}, p.4",
        content_type=ContentType.TEXT,
        metadata={"clause_id": clause, "page_label": "4"},
    )


OLD = _chunk("oib-rl_2_ausgabe_april_2019.pdf", "3.1", "3.1 Die lichte Breite beträgt mindestens 1,20 m.")
NEW = _chunk("oib-rl_2_ausgabe_mai_2023.pdf", "3.1", "3.1 Die nutzbare Breite beträgt mindestens 1,20 m.")
OTHER = _chunk("oib-rl_2_other.pdf", "3.1", "3.1 Another wording.")


class _Store:
    def __init__(self, chunks: list[Chunk]):
        self.chunks = chunks

    async def retrieve(self, query, collection_name, top_k, filters):
        said = json.dumps(filters or {}, ensure_ascii=False)
        chunks = [
            chunk for chunk in self.chunks if f'"$eq": "{chunk.file_name}"' in said or '"document_id"' not in said
        ]
        if any('"file_name"' in part for part in [said]) and '"$eq"' in said:
            names = [chunk.file_name for chunk in self.chunks if f'"$eq": "{chunk.file_name}"' in said]
            if names:
                chunks = [chunk for chunk in self.chunks if chunk.file_name in names]
        return SimpleNamespace(chunks=chunks, success=True, error_message=None)


@pytest.fixture
def store(monkeypatch):
    handle = _Store([OLD, NEW, OTHER])

    async def _documents(collection: str):
        return [
            SimpleNamespace(
                file_name="oib-rl_2_ausgabe_april_2019.pdf", display_title="OIB-Richtlinie 2, Ausgabe April 2019"
            ),
            SimpleNamespace(
                file_name="oib-rl_2_ausgabe_mai_2023.pdf", display_title="OIB-Richtlinie 2, Ausgabe Mai 2023"
            ),
            SimpleNamespace(file_name="oib-rl_2_other.pdf", display_title="Other guideline"),
        ]

    monkeypatch.setattr("agent.knowledge.factory.get_active_retriever", lambda: handle)
    monkeypatch.setattr("agent.knowledge.factory.get_available_documents_async", _documents)
    monkeypatch.setattr(
        "agent.knowledge.scoping.get_scoped_collections_from_context",
        lambda: [ScopedCollection("base_corpus", Shelf.BASE)],
    )
    for name in ("get_document_doc_classes", "get_document_display_titles", "get_document_folder_paths"):
        monkeypatch.setattr(f"agent.knowledge.factory.{name}", lambda _c, _f: {})
    return handle


async def _read(**kwargs) -> str:
    builder = MagicMock()
    builder.get_function_config = MagicMock(
        return_value=KnowledgeRetrievalConfig(collection_name="base_corpus", include_base_collection=True)
    )
    async with read_passage(ReadPassageConfig(), builder) as info:
        return await info.single_fn(info.input_schema(**kwargs))


async def test_against_returns_both_documents_verbatim_with_their_citations(store):
    output = await _read(
        document="OIB-Richtlinie 2, Ausgabe April 2019",
        edition="April 2019",
        against="OIB-Richtlinie 2, Ausgabe Mai 2023",
        clause="3.1",
    )

    assert "3.1 Die lichte Breite beträgt mindestens 1,20 m." in output
    assert "3.1 Die nutzbare Breite beträgt mindestens 1,20 m." in output
    assert "OIB-Richtlinie 2, Ausgabe April 2019" in output
    assert "OIB-Richtlinie 2, Ausgabe Mai 2023" in output
    assert "rewritten" not in output and "drops" not in output


async def test_against_finds_a_heading_by_the_label_a_block_showed(store):
    store.chunks = [
        chunk.model_copy(update={"metadata": {"clause_id": "-- BÜRO › Fluchtwege"}}) for chunk in (OLD, NEW)
    ]

    output = await _read(
        document="oib-rl_2_ausgabe_april_2019.pdf", against="oib-rl_2_ausgabe_mai_2023.pdf", clause="Fluchtwege"
    )

    assert OLD.content in output and NEW.content in output


async def test_against_needs_a_place_to_compare(store):
    output = await _read(document="oib-rl_2_ausgabe_april_2019.pdf", against="oib-rl_2_ausgabe_mai_2023.pdf")

    assert output == "Compare needs `clause` or `page` so both documents are read at the same place."


async def test_edition_chooses_an_edition_of_a_named_work(store):
    output = await _read(document="OIB-Richtlinie 2", edition="Mai 2023", clause="3.1")

    assert "nutzbare Breite" in output
    assert "lichte Breite" not in output
