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

RULE = "oib-rl_2_ausgabe_mai_2023.pdf"
RULE_TITLE = "OIB-Richtlinie 2, Ausgabe Mai 2023"
CHANGES = "aenderungen_oib-rl_2_ausgabe_mai_2023.pdf"
CHANGES_TITLE = "Änderungen zu OIB-Richtlinie 2, Ausgabe Mai 2023"
HEAD = "| Gegenstand | GK 5 mit Schleuse | GK 5 mit abgeschlossenem Gang (4) |"
ROWS = "|---|---|---|\n| 1.1 in oberirdischen Geschoßen | REI 90 und A2 | REI 90 und A2 |"
NOTE = "(4) Ergänzend zu Punkt 3.2.2 müssen Türen in EI2 30-C ausgeführt sein."
TABLE = f"{HEAD}\n{ROWS}\n\n{NOTE}"
SEATS = "7.8.4 Für die Bestuhlung gilt:\nb) In Stadien und bei Bereichen im Freien dürfen höchstens 40 Plätze liegen."


def _runs(text: str, *runs: tuple[str, str]) -> list[dict[str, object]]:
    return [{"start": text.rindex(run), "end": text.rindex(run) + len(run), "kind": kind} for run, kind in runs]


def _chunk(file_name: str, clause: str, content: str, marks: list | None = None) -> Chunk:
    metadata: dict[str, object] = {
        "clause_id": clause,
        "page_label": "28",
        "chunking": "clause",
        "document_id": file_name,
    }
    if marks is not None:
        metadata |= {"change_marks": marks, "changes_against": "Ausgabe April 2019"}
    table = clause.startswith("Tabelle")
    return Chunk(
        chunk_id=f"{file_name}-{clause}",
        content=content,
        score=0.7,
        file_name=file_name,
        page_number=28,
        display_citation=f"{file_name}, p.28",
        content_type=ContentType.TABLE if table else ContentType.TEXT,
        metadata=metadata,
    )


class _Store:
    def __init__(self, chunks):
        self.chunks = chunks

    async def retrieve(self, query, collection_name, top_k, filters):
        wanted = json.dumps(filters, ensure_ascii=False)
        found = [chunk.model_copy(deep=True) for chunk in self.chunks if f'"{chunk.file_name}"' in wanted]
        return SimpleNamespace(chunks=found, success=True, error_message=None)


def _held(with_list: bool) -> list[Chunk]:
    column = "REI 90 und A2 |"
    marked = _runs(TABLE, ("GK 5 mit abgeschlossenem Gang (4)", "content"), (column[:-2], "content"), (NOTE, "content"))
    rule = [_chunk(RULE, "Tabelle 2b", TABLE), _chunk(RULE, "7.8.4", SEATS)]
    listed = [
        _chunk(CHANGES, "Tabelle 2b", TABLE, marked),
        _chunk(CHANGES, "7.8.4", SEATS, _runs(SEATS, ("bei Bereichen", "content"), ("Bestuhlung", "editorial"))),
    ]
    return rule + (listed if with_list else [])


def _install(monkeypatch, with_list: bool = True) -> None:
    store = _Store(_held(with_list))
    rows = [(RULE, RULE_TITLE, "oib_guideline"), (CHANGES, CHANGES_TITLE, "oib_amendment")][: 2 if with_list else 1]

    async def _documents(collection: str):
        return [
            SimpleNamespace(file_name=name, display_title=title, doc_class=doc_class, document_id=name)
            for name, title, doc_class in rows
        ]

    monkeypatch.setattr("agent.knowledge.factory.get_active_retriever", lambda: store)
    monkeypatch.setattr("agent.knowledge.factory.get_available_documents_async", _documents)
    monkeypatch.setattr(
        "agent.knowledge.scoping.get_scoped_collections_from_context",
        lambda: [ScopedCollection("base_corpus", Shelf.BASE)],
    )
    for name in ("get_document_doc_classes", "get_document_display_titles", "get_document_folder_paths"):
        monkeypatch.setattr(f"agent.knowledge.factory.{name}", lambda _c, _f: {})


async def _read(**kwargs) -> str:
    builder = MagicMock()
    builder.get_function_config = MagicMock(
        return_value=KnowledgeRetrievalConfig(collection_name="base_corpus", include_base_collection=True)
    )
    async with read_passage(ReadPassageConfig(), builder) as info:
        return await info.single_fn(info.input_schema(**kwargs))


@pytest.mark.parametrize(
    ("clause", "said"),
    [
        ("Tabelle 2b", 'new column "GK 5 mit abgeschlossenem Gang (4)", new footnote (4).'),
        (
            "7.8.4",
            'added "bei Bereichen" in "In Stadien und bei Bereichen im Freien dürfen"; editorial changes besides.',
        ),
    ],
)
async def test_a_changed_passage_says_what_its_change_list_marks_and_how_to_read_the_marks(monkeypatch, clause, said):
    _install(monkeypatch)
    text = await _read(document=RULE_TITLE, clause=clause)
    call = json.dumps(
        {"name": "passage-read", "input": {"document": CHANGES, "clause": clause, "changes": True}},
        ensure_ascii=False,
        separators=(",", ":"),
    )
    assert f"Changed against Ausgabe April 2019: {said}" in text
    assert f"The change list marks each change: call-operation {call}" in text


async def test_a_passage_of_an_edition_without_a_change_list_says_nothing_of_changes(monkeypatch):
    _install(monkeypatch, with_list=False)
    text = await _read(document=RULE_TITLE, clause="Tabelle 2b")
    assert "GK 5 mit abgeschlossenem Gang" in text
    assert "Changed against" not in text


async def test_a_passage_of_the_change_list_itself_gets_no_line_about_its_changes(monkeypatch):
    _install(monkeypatch)
    text = await _read(document=CHANGES_TITLE, clause="7.8.4")
    assert "[+bei Bereichen+]" in text
    assert "Changed against" not in text


def _hit(clause: str, content: str, shelf: Shelf = Shelf.BASE) -> Chunk:
    chunk = _chunk(RULE, clause, content)
    chunk.metadata |= {"collection": "base_corpus", "shelf": str(shelf)}
    return chunk


async def test_search_excerpts_of_changed_passages_get_one_short_line_each(monkeypatch):
    from knowledge_layer.search.edition_changes import changed_excerpts

    _install(monkeypatch)
    hits = [
        _hit("7.8.4", SEATS),
        _hit("Tabelle 2b", TABLE),
        _hit("7.8.4", SEATS),
        _hit("Tabelle 2b", TABLE, Shelf.PROJECT),
    ]
    lines = (await changed_excerpts(hits, "Bestuhlung im Freien")).split("\n")

    assert lines[0].startswith(
        f'7.8.4 of "{RULE_TITLE}" changed against Ausgabe April 2019: added "bei Bereichen" in "In Stadien'
    )
    assert (
        '"input":{"document":"aenderungen_oib-rl_2_ausgabe_mai_2023.pdf","clause":"7.8.4","changes":true}' in lines[0]
    )
    assert lines[1].startswith(f'Tabelle 2b of "{RULE_TITLE}" changed against Ausgabe April 2019: new column')
    assert len(lines) == 2
    assert await changed_excerpts(hits, "Was hat sich 2023 gegenüber 2019 geändert?") == ""
