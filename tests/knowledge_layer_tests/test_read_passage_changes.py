from __future__ import annotations

from types import SimpleNamespace
from unittest.mock import MagicMock

import pytest
from knowledge_layer.read_passage import ReadPassageConfig
from knowledge_layer.read_passage import read_passage
from knowledge_layer.register import KnowledgeRetrievalConfig

from agent.citations.quote_matching import normalize_for_quote_match
from agent.common.source_kinds import Shelf
from agent.knowledge.schema import Chunk
from agent.knowledge.schema import ContentType
from agent.knowledge.scoping import ScopedCollection

CHANGES = "aenderungen_oib-rl_2_ausgabe_mai_2023.pdf"
TITLE = "Änderungen zu OIB-Richtlinie 2, Ausgabe Mai 2023"
HALF_SENTENCE = ", wobei gegenseitige Wechselwirkungen zu berücksichtigen sind"
CLAUSE_0 = f"{TITLE}\n\n0 Vorbemerkungen\nDie Anforderungen gelten für Gebäude{HALF_SENTENCE}.\nSie gelten weiter."
CLAUSE_3_13 = (
    f"{TITLE}\n3 Allgemeine Anforderungen\n\n3.13 Photovoltaikanlagen auf Dächern\nDie Module müssen BROOF entsprechen."
)
CLAUSE_3_1 = f"{TITLE}\n3 Allgemeine Anforderungen\n\n3.1 Brandverhalten\nBaustoffe müssen der Tabelle entsprechen."


def _marks(text: str, *runs: tuple[str, str]) -> list[dict[str, object]]:
    return [{"start": text.index(run), "end": text.index(run) + len(run), "kind": kind} for run, kind in runs]


def _chunk(chunk_id: str, clause: str, page: int, content: str, marks: list | None, **extra) -> Chunk:
    metadata: dict[str, object] = {
        "clause_id": clause,
        "page_label": str(page),
        "chunking": "clause",
        "reading_order": page,
    }
    metadata["clause_path"] = " › ".join(
        ["3 Allgemeine Anforderungen", f"{clause} x"] if "." in clause else [f"{clause} x"]
    )
    if marks is not None:
        metadata |= {"change_marks": marks, "changes_against": "Ausgabe April 2019"}
    return Chunk(
        chunk_id=chunk_id,
        content=content,
        score=0.7,
        file_name=CHANGES,
        page_number=page,
        display_citation=f"{CHANGES}, p.{page}",
        content_type=ContentType.TEXT,
        metadata=metadata | extra,
    )


def _change_list() -> list[Chunk]:
    table = "| Gebäudeklasse | Anforderung |\n|---|---|\n| GK 5 | REI 90 |"
    return [
        _chunk("p0", "0", 4, CLAUSE_0, _marks(CLAUSE_0, (HALF_SENTENCE, "content"))),
        _chunk("p31", "3.1", 5, CLAUSE_3_1, _marks(CLAUSE_3_1, ("Tabelle", "editorial"))),
        _chunk("t31", "3.1", 5, table, None, chunking="table"),
        _chunk("p313", "3.13", 11, CLAUSE_3_13, _marks(CLAUSE_3_13, (CLAUSE_3_13.split("\n\n", 1)[1], "content"))),
    ]


class _Store:
    def __init__(self, chunks):
        self.chunks = chunks

    async def retrieve(self, query, collection_name, top_k, filters):
        return SimpleNamespace(
            chunks=[chunk.model_copy(deep=True) for chunk in self.chunks], success=True, error_message=None
        )


@pytest.fixture
def chunks(monkeypatch) -> list[Chunk]:
    held = _change_list()
    store = _Store(held)

    async def _documents(collection: str):
        return [SimpleNamespace(file_name=CHANGES, display_title=TITLE, summary=None, tags=None)]

    monkeypatch.setattr("agent.knowledge.factory.get_active_retriever", lambda: store)
    monkeypatch.setattr("agent.knowledge.factory.get_available_documents_async", _documents)
    monkeypatch.setattr(
        "agent.knowledge.scoping.get_scoped_collections_from_context",
        lambda: [ScopedCollection("base_corpus", Shelf.BASE)],
    )
    for name in ("get_document_doc_classes", "get_document_display_titles", "get_document_folder_paths"):
        monkeypatch.setattr(f"agent.knowledge.factory.{name}", lambda _c, _f: {})
    return held


async def _read(**kwargs) -> str:
    builder = MagicMock()
    builder.get_function_config = MagicMock(
        return_value=KnowledgeRetrievalConfig(collection_name="base_corpus", include_base_collection=True)
    )
    async with read_passage(ReadPassageConfig(), builder) as info:
        return await info.single_fn(info.input_schema(**kwargs))


async def test_a_quoted_passage_of_a_change_list_shows_its_marked_text_and_says_what_unmarked_means(chunks):
    text = await _read(document=CHANGES, clause="0")
    assert f"[+{HALF_SENTENCE}+]" in text
    assert "Changes against Ausgabe April 2019 are marked: [+…+] in content, [~…~] editorial;" in text
    assert "text outside the marks is unchanged" in text
    assert "marks are not in this text" not in text


async def test_the_changes_of_a_change_list_come_in_one_call_with_their_clause_and_nothing_unmarked(chunks):
    text = await _read(document=CHANGES, changes=True)
    assert f"[+{HALF_SENTENCE.strip()}+]" in text
    assert "[+3.13 Photovoltaikanlagen auf Dächern\n> Die Module müssen BROOF entsprechen.+]" in text
    assert "[~Tabelle~]" in text
    assert "Sie gelten weiter" not in text and "Die Anforderungen gelten" not in text
    assert "Not read for marks: 1 table passage(s) (p.5)" in text


async def test_the_changes_of_one_clause_take_its_sub_clauses_and_leave_the_rest(chunks):
    text = await _read(document=CHANGES, clause="3", changes=True)
    assert "3.13 Photovoltaikanlagen" in text and "[~Tabelle~]" in text
    assert "wobei gegenseitige" not in text


async def test_a_clause_with_no_marks_reads_as_unchanged(chunks):
    chunks[1:] = [_chunk("p32", "3.2", 6, CLAUSE_3_1.replace("3.1 ", "3.2 "), [])]
    text = await _read(document=CHANGES, clause="3.2", changes=True)
    assert text.startswith("No change is marked in Punkt 3.2 of ")
    assert text.endswith(": its text is unchanged against Ausgabe April 2019.")


async def test_a_document_read_without_marks_says_it_has_none_to_give(chunks):
    chunks[:] = [chunk.model_copy(update={"metadata": {"clause_id": chunk.metadata["clause_id"]}}) for chunk in chunks]
    text = await _read(document=CHANGES, changes=True)
    assert "carries no change marks" in text


def test_a_quote_matches_its_passage_with_or_without_the_marks():
    marked = f"Die Anforderungen gelten für Gebäude[+{HALF_SENTENCE}+]."
    plain = f"Die Anforderungen gelten für Gebäude{HALF_SENTENCE}."
    assert normalize_for_quote_match(marked) == normalize_for_quote_match(plain)
