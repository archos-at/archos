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

OIB = "oib-rl_2_ausgabe_mai_2023.pdf"
TITLE = "OIB-Richtlinie 2, Ausgabe Mai 2023"
CAPTION = "Tabelle 2a: Anforderungen an Treppenhäuser im Verlauf des einzigen Fluchtweges"
RUNNING_TITLE = "OIB-Richtlinie 2 — Brandschutz"
HEADER = "| Gegenstand | GK 2 (1) | GK 3 | GK 4 |\n|---|---|---|---|"


def _chunk(clause: str, content: str, *, kind: ContentType = ContentType.TEXT, page: int = 13, part: int = 0) -> Chunk:
    metadata: dict[str, object] = {"clause_id": clause, "page_label": str(page)}
    if part:
        metadata["table_part"] = part
    return Chunk(
        chunk_id=f"{clause}:{part}",
        content=content,
        score=0.71,
        file_name=OIB,
        page_number=page,
        display_citation=f"{OIB}, p.{page}",
        content_type=kind,
        metadata=metadata,
    )


def _part(number: int, of: int, rows: str) -> Chunk:
    content = f"{RUNNING_TITLE}\n{CAPTION} (Teil {number} von {of})\n\n{HEADER}\n{rows}"
    chunk = _chunk("Tabelle 2a", content, kind=ContentType.TABLE, page=27, part=number)
    chunk.metadata.update(chunking="table", clause_path=CAPTION)
    return chunk


TABLE_2A = [
    _part(
        1, 3, "| 1 Wände von Treppenhäusern |  |  |  |\n| 1.1 in oberirdischen Geschoßen | REI 30 | REI 60 | REI 60 |"
    ),
    _part(2, 3, "| 7 Außentreppen | A2 | A2 | A2 |\n| (1) Gilt nicht für Reihenhäuser; |  |  |  |"),
    _part(3, 3, "| (2) Die Bauteile müssen treppenhausseitig aus Baustoffen A2 bestehen; |  |  |  |"),
]

ESCAPE = _chunk(
    "5.1.1",
    "5.1.1 Von jeder Stelle muss in höchstens 40 m erreichbar sein:\n"
    "b) ein Treppenhaus gemäß Tabelle 2a bzw. 2b, oder\nc) ein Treppenhaus gemäß Tabelle 3, wobei Tabelle 2a gilt.",
)


def _asks_for_captions(filters: dict) -> list[str]:
    said = json.dumps(filters, ensure_ascii=False)
    if '"clause_id": {"$in": ["Tabelle' not in said:
        return []
    return next(part["clause_id"]["$in"] for part in filters["$and"] if "clause_id" in part)


class _Store:
    def __init__(self, chunks: list[Chunk]):
        self.chunks = chunks
        self.captions_asked: list[list[str]] = []

    async def retrieve(self, query, collection_name, top_k, filters):
        captions = _asks_for_captions(filters or {})
        if captions:
            self.captions_asked.append(captions)
            return SimpleNamespace(chunks=[chunk for chunk in self.chunks if chunk.metadata["clause_id"] in captions])
        return SimpleNamespace(chunks=list(self.chunks), success=True, error_message=None)


@pytest.fixture
def store(monkeypatch):
    handle = _Store(
        [ESCAPE, *TABLE_2A, _chunk("Tabelle 3", f"Tabelle 3: Treppenhäuser\n\n{HEADER}", kind=ContentType.TABLE)]
    )

    async def _documents(collection: str):
        return [SimpleNamespace(file_name=OIB, display_title=TITLE, summary=None, tags=None)]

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


class TestAPassageThatNamesTablesOffersTheirCall:
    async def test_the_tables_the_document_holds_are_named_with_one_call(self, store):
        out = await _read(document=TITLE, clause="5.1.1")

        assert out.endswith(
            "\nThe text names Tabellen 2a and 3 of this document; each opens by its caption: "
            f'call-operation {{"name":"passage-read","input":{{"document":"{TITLE}","clause":"Tabelle 2a"}}}}'
        )
        assert store.captions_asked == [["Tabelle 2a", "Tabelle 2b", "Tabelle 3"]]
        assert out.count("call-operation") == 1

    async def test_a_passage_that_names_no_table_offers_none(self, store):
        store.chunks = [_chunk("5.2", "5.2 Rettungswege mit Geräten der Feuerwehr.")]

        out = await _read(document=TITLE, clause="5.2")

        assert "The text names" not in out
        assert store.captions_asked == []


class TestATableReadIsOneTable:
    async def test_a_table_split_in_parts_prints_its_caption_and_header_once(self, store):
        out = await _read(document=TITLE, clause="Tabelle 2a")

        assert "Teil 1 von 3" not in out
        assert out.count(CAPTION) == 1
        assert out.count("| Gegenstand | GK 2 (1) | GK 3 | GK 4 |") == 1
        assert "1 passage of" in out
        assert "> | 7 Außentreppen | A2 | A2 | A2 |" in out

    async def test_the_stored_title_above_the_caption_stays_out_of_the_quote(self, store):
        out = await _read(document=TITLE, clause="Tabelle 2a")

        assert RUNNING_TITLE not in out
        assert f"> {CAPTION}\n>\n> | Gegenstand" in out

    async def test_its_footnotes_stand_under_it_as_lines_not_rows(self, store):
        out = await _read(document=TITLE, clause="Tabelle 2a")

        assert "| (1)" not in out
        lines = out.split("\n")
        notes = [
            lines.index("> (1) Gilt nicht für Reihenhäuser;"),
            lines.index("> (2) Die Bauteile müssen treppenhausseitig aus Baustoffen A2 bestehen;"),
        ]
        rows = [index for index, line in enumerate(lines) if line.startswith("> |")]
        assert max(rows) < min(notes)
        assert notes[1] == notes[0] + 1

    async def test_footnotes_cut_under_each_part_stand_once_under_the_joined_table(self, store):
        store.chunks = [
            ESCAPE,
            TABLE_2A[0],
            _part(2, 3, "| 7 Außentreppen | A2 | A2 | A2 |\n\n(1) Gilt nicht für Reihenhäuser;"),
            _part(3, 3, "\n(2) Die Bauteile müssen treppenhausseitig aus Baustoffen A2 bestehen;"),
        ]

        out = await _read(document=TITLE, clause="Tabelle 2a")

        lines = out.split("\n")
        notes = [
            lines.index("> (1) Gilt nicht für Reihenhäuser;"),
            lines.index("> (2) Die Bauteile müssen treppenhausseitig aus Baustoffen A2 bestehen;"),
        ]
        rows = [index for index, line in enumerate(lines) if line.startswith("> |")]
        assert "Teil 2 von 3" not in out
        assert max(rows) < notes[0] and notes[1] == notes[0] + 1
        assert out.count("| Gegenstand |") == 1

    async def test_a_table_missing_a_part_keeps_its_parts_as_they_are(self, store):
        store.chunks = [ESCAPE, TABLE_2A[0], TABLE_2A[2]]

        out = await _read(document=TITLE, clause="Tabelle 2a")

        assert "(Teil 1 von 3)" in out
        assert "(Teil 3 von 3)" in out


GK5 = "GK 5 mit abgeschlossenem Gang, Freilauftürschließer und Rauchabzugseinrichtung (4)"
CAPTION_2B = "Tabelle 2b: Anforderungen an Treppenhäuser in Gebäuden der Gebäudeklasse 5"
HEADER_2B = f"| Gegenstand | GK 5 mit Schleuse und Rauchabzugseinrichtung | {GK5} |\n|---|---|---|"
NOTE_4 = "(4) Ergänzend zu Punkt 3.2.2 müssen Türen in EI2 30-C mit Freilauftürschließer ausgestattet sein;"


def _marked_part(number: int, of: int, rows: str, runs: list[tuple[str, int]]) -> Chunk:
    content = f"{RUNNING_TITLE}\n{CAPTION_2B} (Teil {number} von {of})\n\n{HEADER_2B}\n{rows}"
    chunk = _chunk("Tabelle 2b", content, kind=ContentType.TABLE, page=27 + number, part=number)
    marks = [_run(content, run, after) for run, after in runs]
    chunk.metadata.update(chunking="table", clause_path=CAPTION_2B, change_marks=marks, changes_against="2019")
    return chunk


def _run(content: str, run: str, after: int) -> dict[str, object]:
    start = content.index(run, after)
    return {"start": start, "end": start + len(run), "kind": "content"}


class TestAJoinedTableKeepsEachPartsMarksInPlace:
    async def test_the_new_gk_5_column_its_cells_and_footnote_stay_marked_in_the_joined_table(self, store):
        part_one = (
            "| 1.1 in oberirdischen Geschoßen (1) | REI 90 und A2 | REI 90 und A2 |\n| 6 Geländerfüllungen | B | B |"
        )
        part_two = f"| 9.1 Lage | an der obersten Stelle | an der obersten Stelle |\n| {NOTE_4} |  |  |"
        first = f"{RUNNING_TITLE}\n{CAPTION_2B} (Teil 1 von 2)\n\n{HEADER_2B}\n"
        second = f"{RUNNING_TITLE}\n{CAPTION_2B} (Teil 2 von 2)\n\n{HEADER_2B}\n"
        store.chunks = [
            _marked_part(
                1, 2, part_one, [(GK5, 0), ("REI 90 und A2 |", len(first) + 40), ("6 Geländerfüllungen | B | B", 0)]
            ),
            _marked_part(2, 2, part_two, [(GK5, 0), ("an der obersten Stelle |", len(second) + 30), (NOTE_4, 0)]),
        ]

        out = await _read(document=TITLE, clause="Tabelle 2b")

        assert f"> | Gegenstand | GK 5 mit Schleuse und Rauchabzugseinrichtung | [+{GK5}+] |" in out
        assert "> |---|---|---|" in out
        assert "> | 1.1 in oberirdischen Geschoßen (1) | REI 90 und A2 | [+REI 90 und A2+] |" in out
        assert "> | [+6 Geländerfüllungen+] | [+B+] | [+B+] |" in out
        assert "> | 9.1 Lage | an der obersten Stelle | [+an der obersten Stelle+] |" in out
        assert f"> [+{NOTE_4}+]" in out

    async def test_a_mark_never_crosses_a_cell_or_a_row(self, store):
        rows = (
            "| 1.1 in oberirdischen Geschoßen | REI 90 und A2 | REI 90 und A2 |\n"
            "| 1.2 in unterirdischen Geschoßen | REI 90 | REI 90 |"
        )
        content = f"{RUNNING_TITLE}\n{CAPTION_2B} (Teil 1 von 1)\n\n{HEADER_2B}\n{rows}"
        across = content.index("REI 90 und A2 |\n| 1.2")
        part = _marked_part(1, 1, rows, [])
        part.metadata["change_marks"] = [{"start": across, "end": across + 40, "kind": "content"}]
        store.chunks = [part]

        out = await _read(document=TITLE, clause="Tabelle 2b")

        assert "> | 1.1 in oberirdischen Geschoßen | REI 90 und A2 | [+REI 90 und A2+] |" in out
        assert "> | [+1.2 in unterirdischen+] Geschoßen | REI 90 | REI 90 |" in out
        assert all(line.count("[+") == line.count("+]") for line in out.split("\n"))
