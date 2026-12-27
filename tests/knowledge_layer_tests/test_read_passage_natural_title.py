from __future__ import annotations

from types import SimpleNamespace
from unittest.mock import MagicMock

import pytest
from knowledge_layer.read_passage import ReadPassageConfig
from knowledge_layer.read_passage import read_passage
from knowledge_layer.register import KnowledgeRetrievalConfig

from agent.common.edition_bindings import EditionBindings
from agent.common.knowledge_context import EditionUse
from agent.common.knowledge_context import KnowledgeContext
from agent.common.knowledge_context import door_editions
from agent.common.knowledge_context import set_turn_knowledge_context
from agent.common.source_kinds import Shelf
from agent.knowledge.schema import Chunk
from agent.knowledge.schema import ContentType
from agent.knowledge.scoping import ScopedCollection

SCOPE = "oib_base"

CORPUS = {
    "oib-rl_2_ausgabe_april_2019.pdf": "OIB-Richtlinie 2, Ausgabe April 2019",
    "oib-rl-2-2023-text-4a5eab72c567.pdf": "OIB-Richtlinie 2, Ausgabe Mai 2023",
    "oib-rl_2.1_ausgabe_april_2019.pdf": "OIB-Richtlinie 2.1, Ausgabe April 2019",
    "oib-rl_2.2_ausgabe_april_2019.pdf": "OIB-Richtlinie 2.2, Ausgabe April 2019",
    "oib-rl_3_ausgabe_april_2019.pdf": "OIB-Richtlinie 3, Ausgabe April 2019",
    "oib-rl-2-2019-guide.pdf": "OIB-Richtlinie 2 - Leitfaden, Ausgabe April 2019",
    "oib-rl-2-2019-notes.pdf": "OIB-Richtlinie 2 - Erläuterungen, Ausgabe April 2019",
    "changes.pdf": "Änderungen zu OIB-Richtlinie 2, Ausgabe Mai 2023",
    "Konzept.pdf": "Konzept",
}

EDITIONS = tuple(
    EditionBindings(
        edition_id=f"edition:oib-rl-{number}",
        label="Ausgabe April 2019",
        designation=f"OIB-Richtlinie {number}",
        title=title,
    )
    for number, title in (
        ("2", "Brandschutz"),
        ("2.1", "Brandschutz bei Betriebsbauten"),
        ("2.2", "Brandschutz bei Garagen, überdachten Stellplätzen und Parkdecks"),
        ("3", "Hygiene, Gesundheit und Umweltschutz"),
    )
)


def _chunk(file_name: str) -> Chunk:
    return Chunk(
        chunk_id=f"{file_name}-1",
        content=f"Inhalt von {file_name}",
        score=1.0,
        file_name=file_name,
        page_number=3,
        display_citation=f"{file_name}, p.3",
        content_type=ContentType.TEXT,
        metadata={"page_label": "3", "chunk_ordinal": 0},
    )


def _names_file(filters: dict, file_name: str) -> bool:
    if "$and" in filters:
        return all(_names_file(clause, file_name) for clause in filters["$and"])
    if "$or" in filters:
        return any(_names_file(clause, file_name) for clause in filters["$or"])
    return "file_name" not in filters or filters["file_name"]["$eq"] == file_name


class _Retriever:
    async def fetch(self, collection_name, filters, limit, order_by=None, start_from=None):
        return [_chunk(name) for name in CORPUS if _names_file(filters, name)][:limit]


@pytest.fixture(autouse=True)
def corpus(monkeypatch):
    documents = [
        SimpleNamespace(
            file_name=name, document_id=None, folder_path=None, display_title=title, summary=None, tags=None
        )
        for name, title in CORPUS.items()
    ]

    async def available(_collection: str):
        return list(documents)

    monkeypatch.setattr("agent.knowledge.factory.get_active_retriever", lambda: _Retriever())
    monkeypatch.setattr("agent.knowledge.factory.get_available_documents_async", available)
    monkeypatch.setattr(
        "agent.knowledge.scoping.get_scoped_collections_from_context", lambda: [ScopedCollection(SCOPE, Shelf.BASE)]
    )
    for name in ("get_document_doc_classes", "get_document_display_titles", "get_document_folder_paths"):
        monkeypatch.setattr(f"agent.knowledge.factory.{name}", lambda _c, _f, **_k: {})
    with door_editions(EDITIONS):
        yield
    set_turn_knowledge_context(None)


@pytest.fixture
def binding_2019():
    use = EditionUse(
        work_id="work:oib-rl-2",
        edition_id="edition:oib-rl-2-2019",
        role="binding",
        via="relation",
        corpus_files=("oib-rl_2_ausgabe_april_2019.pdf",),
    )
    set_turn_knowledge_context(
        KnowledgeContext(gate="core", retrieval_countries=frozenset({"AT"}), uses=(use,), editions=EDITIONS)
    )


async def _read(document: str) -> str:
    builder = MagicMock()
    builder.get_function_config = MagicMock(return_value=KnowledgeRetrievalConfig(collection_name=SCOPE))
    async with read_passage(ReadPassageConfig(), builder) as info:
        return await info.single_fn(info.input_schema(document=document, page=3))


def _opened(text: str) -> list[str]:
    return [name for name in CORPUS if f"Inhalt von {name}" in text]


@pytest.mark.parametrize(
    ("document", "file_name"),
    [
        ("OIB-Richtlinie 2 „Brandschutz“, Ausgabe April 2019", "oib-rl_2_ausgabe_april_2019.pdf"),
        ('OIB-Richtlinie 2 "Brandschutz", Ausgabe April 2019', "oib-rl_2_ausgabe_april_2019.pdf"),
        ("OIB-Richtlinie 2 Brandschutz, Ausgabe April 2019", "oib-rl_2_ausgabe_april_2019.pdf"),
        ("OIB-Richtlinie 2 – Brandschutz, Ausgabe April 2019", "oib-rl_2_ausgabe_april_2019.pdf"),
        ("OIB-Richtlinie 2, „Brandschutz“ (Ausgabe April 2019)", "oib-rl_2_ausgabe_april_2019.pdf"),
        ("OIB-RL 2 „Brandschutz“, Ausgabe 2019", "oib-rl_2_ausgabe_april_2019.pdf"),
        ("OIB-Richtlinie 2 „Brandschutz“, Ausgabe Mai 2023", "oib-rl-2-2023-text-4a5eab72c567.pdf"),
        ("OIB-Richtlinie 2.1 „Brandschutz bei Betriebsbauten“", "oib-rl_2.1_ausgabe_april_2019.pdf"),
        (
            "OIB-Richtlinie 2.2 Brandschutz bei Garagen, überdachten Stellplätzen und Parkdecks",
            "oib-rl_2.2_ausgabe_april_2019.pdf",
        ),
        ("OIB-Richtlinie 3 „Hygiene, Gesundheit und Umweltschutz“", "oib-rl_3_ausgabe_april_2019.pdf"),
        ("OIB-Richtlinie 2 – Leitfaden, Ausgabe April 2019", "oib-rl-2-2019-guide.pdf"),
        ("OIB-Richtlinie 2 „Leitfaden“", "oib-rl-2-2019-guide.pdf"),
        ("OIB-Richtlinie 2 Erläuterungen", "oib-rl-2-2019-notes.pdf"),
    ],
)
async def test_the_title_a_person_writes_opens_that_document_only(document, file_name):
    assert _opened(await _read(document)) == [file_name]


@pytest.mark.parametrize("document", ["OIB-Richtlinie 2", "OIB-Richtlinie 2 „Brandschutz“", "OIB 2 Brandschutz"])
async def test_without_an_edition_the_one_binding_in_the_project_is_read_and_named(document, binding_2019):
    text = await _read(document)

    assert _opened(text) == ["oib-rl_2_ausgabe_april_2019.pdf"]
    assert "OIB-Richtlinie 2, Ausgabe April 2019" in text


async def test_a_named_edition_wins_over_the_binding_one(binding_2019):
    text = await _read("OIB-Richtlinie 2 „Brandschutz“, Ausgabe Mai 2023")

    assert _opened(text) == ["oib-rl-2-2023-text-4a5eab72c567.pdf"]


async def test_without_an_edition_and_without_a_binding_one_every_edition_is_listed_and_none_read():
    text = await _read("OIB-Richtlinie 2 „Brandschutz“")

    assert _opened(text) == []
    assert "names 2 different documents" in text
    assert "OIB-Richtlinie 2, Ausgabe April 2019" in text
    assert "OIB-Richtlinie 2, Ausgabe Mai 2023" in text
    assert "Leitfaden" not in text


@pytest.mark.parametrize(
    "document",
    [
        "OIB-Richtlinie 2 „Brandschutz“, Ausgabe März 2015",
        "OIB-Richtlinie 2 „Brandschutz bei Betriebsbauten“",
        "OIB-Richtlinie 2 Schallschutz",
    ],
)
async def test_an_edition_or_a_subject_the_corpus_does_not_hold_opens_nothing_and_lists_what_it_holds(
    document, binding_2019
):
    text = await _read(document)

    assert _opened(text) == []
    assert "OIB-Richtlinie 2, Ausgabe April 2019" in text
    assert "OIB-Richtlinie 2, Ausgabe Mai 2023" in text


@pytest.mark.parametrize("document", ["OIB-Richtlinie 2.3 „Brandschutz“", "Konzept „Brandschutz“"])
async def test_a_name_the_corpus_does_not_hold_opens_no_neighbour(document):
    assert _opened(await _read(document)) == []
