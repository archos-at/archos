from __future__ import annotations

from types import SimpleNamespace

from knowledge_layer import vector_store
from knowledge_layer.search.grounding_hits import grounding_hits
from knowledge_layer.search.table_parts import whole_tables

from agent.knowledge.schema import Chunk
from agent.knowledge.schema import ContentType

OIB = "oib-rl_2_ausgabe_mai_2023.pdf"
CAPTION = "Tabelle 2b: Anforderungen an Treppenhäuser in Gebäuden der Gebäudeklasse 5"
HEADER = "| Gegenstand | mit Belüftung | mit Schleuse |\n|---|---|---|"
ROWS = {
    1: "| 1 Wände von Treppenhäusern | REI 90 und A2 | REI 90 und A2 |",
    2: "| 9 Rauchabzugseinrichtung | nicht zutreffend | an der obersten Stelle |",
    3: "| (1) Für Außenwände aus Baustoffen A2 nicht erforderlich; |  |  |",
}


def _part(number: int, score: float = 0.5) -> Chunk:
    return Chunk(
        chunk_id=f"Tabelle 2b:{number}",
        content=f"{CAPTION} (Teil {number} von 3)\n\n{HEADER}\n{ROWS[number]}",
        score=score,
        file_name=OIB,
        page_number=28 if number < 3 else 29,
        display_citation=f"{OIB}, p.28",
        content_type=ContentType.TABLE,
        metadata={"clause_id": "Tabelle 2b", "page_label": "28", "document_id": "doc-2"},
    )


def _ranked(chunk: Chunk) -> Chunk:
    chunk.metadata.update(collection="base_corpus", shelf="base")
    return chunk


RULE = _ranked(
    Chunk(
        chunk_id="5.1.1",
        content="5.1.1 Von jeder Stelle muss ein Treppenhaus gemäß Tabelle 2a bzw. 2b erreichbar sein.",
        score=0.7,
        file_name=OIB,
        page_number=13,
        display_citation=f"{OIB}, p.13",
        content_type=ContentType.TEXT,
        metadata={"clause_id": "5.1.1", "document_id": "doc-2"},
    )
)


def _store(*numbers: int) -> SimpleNamespace:
    asked: list[dict] = []

    async def fetch(collection_name, filters, limit, order_by=None):
        asked.append(filters)
        return [_part(number) for number in numbers]

    return SimpleNamespace(fetch=fetch, asked=asked)


async def test_a_table_split_into_parts_is_served_whole_at_its_best_parts_place():
    notes, first = _ranked(_part(3, score=0.9)), _ranked(_part(1, score=0.4))
    store = _store(1, 2, 3)

    shown = await whole_tables(store, [notes, RULE, first])

    assert [chunk.metadata["clause_id"] for chunk in shown] == ["Tabelle 2b", "5.1.1"]
    table = shown[0]
    assert "(Teil" not in table.content
    assert table.content.index(ROWS[1]) < table.content.index(ROWS[2]) < table.content.index("(1) Für Außenwände")
    assert (table.score, table.metadata["shelf"], table.page_number) == (0.9, "base", 28)
    assert '"Tabelle 2b"' in str(store.asked[0]).replace("'", '"')


async def test_a_table_whose_parts_are_not_all_held_stays_as_ranked():
    notes = _ranked(_part(3, score=0.9))

    assert await whole_tables(_store(1, 3), [notes, RULE]) == [notes, RULE]


async def test_a_table_in_one_part_is_not_fetched():
    whole = _ranked(_part(1))
    whole.content = f"{CAPTION}\n\n{HEADER}\n{ROWS[1]}"
    store = _store(1)

    assert await whole_tables(store, [whole, RULE]) == [whole, RULE]
    assert store.asked == []


async def test_a_joined_table_longer_than_a_passage_prints_whole(monkeypatch):
    for name in ("get_document_doc_classes", "get_document_display_titles", "get_document_folder_paths"):
        monkeypatch.setattr(f"agent.knowledge.factory.{name}", lambda _c, _f, **_k: {})
    monkeypatch.setattr(vector_store, "document_page_texts", lambda *_a: [])
    monkeypatch.setitem(ROWS, 2, "\n".join(f"| 9.{row} Rauchabzug | nicht zutreffend | oben |" for row in range(80)))

    [table] = await whole_tables(_store(1, 2, 3), [_ranked(_part(3, score=0.9))])
    [hit] = grounding_hits([table])

    assert len(hit.body) > 2500 and not hit.body_truncated
    assert hit.body.rstrip().endswith("(1) Für Außenwände aus Baustoffen A2 nicht erforderlich;")


CARE = "Tabelle 5: Anforderungen an Pflegeheime und bettenführende Stationen von Krankenhäusern"
CARE_ROWS = {
    1: "| 1 Brandmeldeanlage | Vollschutz |\n| 2 Sicherheitsbeleuchtung | erforderlich (1) |",
    2: "| 3 Brandabschnitte | max. 1.600 m² (2) |\n| 3.1 je Geschoß | mindestens zwei |",
    3: "| 4 Rauchabschnitte | max. 800 m² |\n\n(1) Gilt auch für Gänge.\n(2) Gilt nicht für Technikräume.",
}


def _care_part(number: int, score: float = 0.5) -> Chunk:
    chunk = Chunk(
        chunk_id=f"Tabelle 5:{number}",
        content=f"{CARE} (Teil {number} von 3)\n\n| Gegenstand | Anforderung |\n|---|---|\n{CARE_ROWS[number]}",
        score=score,
        file_name=OIB,
        page_number=24,
        display_citation=f"{OIB}, p.24",
        content_type=ContentType.TABLE,
        metadata={"clause_id": "Tabelle 5", "clause_path": CARE, "page_label": "24", "document_id": "doc-2"},
    )
    return chunk


def _care_store() -> SimpleNamespace:
    async def fetch(collection_name, filters, limit, order_by=None):
        return [_care_part(number) for number in (1, 2, 3)]

    return SimpleNamespace(fetch=fetch)


async def test_a_table_too_long_to_print_whole_serves_only_the_rows_the_question_names(monkeypatch):
    for name in ("get_document_doc_classes", "get_document_display_titles", "get_document_folder_paths"):
        monkeypatch.setattr(f"agent.knowledge.factory.{name}", lambda _c, _f, **_k: {})
    monkeypatch.setattr(vector_store, "document_page_texts", lambda *_a: [])
    filler = "\n".join(f"| 5.{row} Löschwasserversorgung | nach Abstimmung mit der Feuerwehr |" for row in range(150))
    monkeypatch.setitem(CARE_ROWS, 3, CARE_ROWS[3].replace("\n\n", f"\n{filler}\n\n"))
    from agent.common.passage_print import printed_passages

    asked = "Wie groß darf ein Brandabschnitt sein?"
    [table] = await whole_tables(_care_store(), [_ranked(_care_part(2, score=0.9))], asked)
    text = "\n".join(printed_passages(grounding_hits([table])))

    assert "| 3 Brandabschnitte | max. 1.600 m² (2) |" in text and "| 3.1 je Geschoß |" in text
    assert "Brandmeldeanlage" not in text and "Rauchabschnitte" not in text
    assert "(2) Gilt nicht für Technikräume." in text and "(1) Gilt auch" not in text
    assert '(more rows; the whole table: call-operation {"name":"passage-read"' in text
    assert '"clause":"Tabelle 5"' in text


async def test_a_table_short_enough_to_print_comes_whole_whatever_the_question_names():
    asked = "Wie groß darf ein Brandabschnitt sein?"

    [table] = await whole_tables(_care_store(), [_ranked(_care_part(2, score=0.9))], asked)

    assert "Brandmeldeanlage" in table.content and "Rauchabschnitte" in table.content
