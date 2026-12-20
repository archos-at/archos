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

GARAGES = ("oib-rl_2.2_ausgabe_mai_2023.pdf", "OIB-Richtlinie 2.2, Ausgabe Mai 2023")
FIRE = ("oib-rl_2_ausgabe_mai_2023.pdf", "OIB-Richtlinie 2, Ausgabe Mai 2023")
HEADER = "| Gegenstand | GK 4 |\n|---|---|"


def _chunk(file_name: str, clause: str, content: str, kind: ContentType = ContentType.TEXT) -> Chunk:
    return Chunk(
        chunk_id=f"{file_name}:{clause}",
        content=content,
        score=0.7,
        file_name=file_name,
        page_number=7,
        display_citation=f"{file_name}, p.7",
        content_type=kind,
        metadata={"clause_id": clause, "page_label": "7"},
    )


STAIRS = _chunk(
    GARAGES[0],
    "5.5.1",
    "5.5.1 Von jeder Stelle einer Garage müssen in höchstens 40 m Gehweglänge erreichbar sein:\n"
    "b) ein Treppenhaus gemäß Tabelle 3 der OIB-Richtlinie 2 mit einer Schleuse, oder\n"
    "c) ein Treppenhaus gemäß Tabelle 3 der\nOIB-Richtlinie 2, wobei Tabelle 2 gilt.",
)
PARKING_DECKS = _chunk(GARAGES[0], "Tabelle 3", f"Tabelle 3: Anforderungen an Parkdecks\n\n{HEADER}", ContentType.TABLE)
SECTIONS = _chunk(GARAGES[0], "Tabelle 2", f"Tabelle 2: Brandabschnitte\n\n{HEADER}", ContentType.TABLE)
STAIRWELLS = _chunk(FIRE[0], "Tabelle 3", f"Tabelle 3: Anforderungen an Treppenhäuser\n\n{HEADER}", ContentType.TABLE)


class _Store:
    def __init__(self, chunks: list[Chunk]):
        self.chunks = chunks

    async def retrieve(self, query, collection_name, top_k, filters):
        said = json.dumps(filters or {}, ensure_ascii=False)
        files = [name for name, _title in (GARAGES, FIRE) if f'"$eq": "{name}"' in said]
        chunks = [chunk for chunk in self.chunks if not files or chunk.file_name in files]
        if '"clause_id": {"$in": [' in said:
            captions = next(part["clause_id"]["$in"] for part in filters["$and"] if "clause_id" in part)
            chunks = [chunk for chunk in chunks if chunk.metadata["clause_id"] in captions]
        return SimpleNamespace(chunks=chunks, success=True, error_message=None)


@pytest.fixture
def store(monkeypatch):
    handle = _Store([STAIRS, PARKING_DECKS, SECTIONS, STAIRWELLS])

    async def _documents(collection: str):
        return [
            SimpleNamespace(file_name=name, display_title=title, summary=None, tags=None)
            for name, title in (GARAGES, FIRE)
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


async def test_a_table_named_with_another_guideline_opens_in_that_guideline(store):
    out = await _read(document=GARAGES[1], clause="5.5.1")

    assert (
        "\nThe text names Tabelle 2 of this document; each opens by its caption: "
        f'call-operation {{"name":"passage-read","input":{{"document":"{GARAGES[1]}","clause":"Tabelle 2"}}}}'
    ) in out
    assert out.endswith(
        "\nTabelle 3 named with OIB-Richtlinie 2 is that document's, not this one's: "
        f'call-operation {{"name":"passage-read","input":{{"document":"{FIRE[1]}","clause":"Tabelle 3"}}}}'
    )
    assert f'"document":"{GARAGES[1]}","clause":"Tabelle 3"' not in out


async def test_a_guideline_not_held_gets_no_call(store):
    store.chunks = [STAIRS, PARKING_DECKS, SECTIONS]

    out = await _read(document=GARAGES[1], clause="5.5.1")

    assert out.endswith(
        f"\nTabelle 3 named with OIB-Richtlinie 2 is that document's, not this one's, and {FIRE[1]} is not held here."
    )
    assert '"clause":"Tabelle 3"' not in out
