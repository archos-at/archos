from __future__ import annotations

import json
from types import SimpleNamespace
from unittest.mock import MagicMock

from knowledge_layer.read_passage import ReadPassageConfig
from knowledge_layer.read_passage import read_passage
from knowledge_layer.register import KnowledgeRetrievalConfig

from agent.common.source_kinds import Shelf
from agent.knowledge.schema import Chunk
from agent.knowledge.schema import ContentType
from agent.knowledge.scoping import ScopedCollection

RULE = "oib-rl_2_ausgabe_mai_2023.pdf"
RULE_TITLE = "OIB-Richtlinie 2, Ausgabe Mai 2023"
OLD = "oib-rl_2_ausgabe_april_2019.pdf"
OLD_TITLE = "OIB-Richtlinie 2, Ausgabe April 2019"
CHANGES = "aenderungen_oib-rl_2_ausgabe_mai_2023.pdf"
CHANGES_TITLE = "Änderungen zu OIB-Richtlinie 2, Ausgabe Mai 2023"

BATTERIES_2019 = (
    "3.9.12 Abweichend von Punkt 3.9.1 ist ein Batterieraum nicht erforderlich\n"
    "c) für stationäre Batterieanlagen bis höchstens 20 kWh in Garagen mit jeweils nicht mehr als 50 m² oder\n"
    "d) wenn die Umhüllung der Batterieanlage selbst den gleichen Feuerwiderstand aufweist, und ein Energieinhalt "
    "von 100 kWh nicht überschritten wird."
)
GARAGES = "- in Garagen mit einer Nutzfläche von jeweils nicht mehr als 250 m²,"
RUNAWAY = (
    "c) für stationäre Batterieanlagen bis höchstens 100 kWh, für die ein „thermal runaway“ zu keinem Brand führt,"
)
BATTERIES_2023 = (
    "3.9.12 Abweichend von Punkt 3.9.1 ist ein Batterieraum nicht erforderlich\n"
    f"b) für stationäre Batterieanlagen bis höchstens 20 kWh,\n{GARAGES}\n{RUNAWAY}\n"
    "- wenn die Umhüllung der Batterieanlage selbst den gleichen Feuerwiderstand aufweist."
)
HOTELS_2019 = (
    "7.3.3 Decken zwischen oberirdischen Geschoßen sind als Trenndecken auszuführen. Bei Beherbergungsstätten "
    "mit nicht mehr als sechs oberirdischen Geschoßen gelten die Anforderungen an Balkonplatten nicht."
)
HOTELS_2023 = "7.3.3 Decken zwischen oberirdischen Geschoßen sind als Trenndecken auszuführen."
GREENING = "3.5.13 Für Fassadenbegrünungen bei Gebäuden der Gebäudeklassen 4 und 5 ist ein Nachweis zu erbringen."
LARGE_HALLS = "− mit einer Netto-Grundfläche in Summe von mehr als 4.800 m²,"
SPECIAL = (
    "11 Für folgende Sondergebäude ist ein Brandschutzkonzept erforderlich:\na) Verkaufsstätten\n"
    "− mit einer Verkaufsfläche von mehr als 3.000 m²,\nb) Versammlungsstätten\n− mit Großbühne,\n"
    f"{LARGE_HALLS}\nc) Justizanstalten,"
)
SHAFTS = (
    "3.4.5 In Treppenhäusern sind Verteiler von Trennbauteilen zu begrenzen.\n"
    "Die Zugangsöffnungen sind mit einem Verschluss in EI2 30-S200 oder in\n"
    "EI 30 allseitig dicht angeschlagen zu versehen."
)


def _runs(text: str, *runs: tuple[str, str]) -> list[dict[str, object]]:
    return [{"start": text.index(run), "end": text.index(run) + len(run), "kind": kind} for run, kind in runs]


def _chunk(file_name: str, clause: str, content: str, marks: list | None = None) -> Chunk:
    metadata: dict[str, object] = {"clause_id": clause, "page_label": "28", "chunking": "clause"}
    metadata["document_id"] = file_name
    if marks is not None:
        metadata |= {"change_marks": marks, "changes_against": "Ausgabe April 2019"}
    return Chunk(
        chunk_id=f"{file_name}-{clause}",
        content=content,
        score=0.7,
        file_name=file_name,
        page_number=28,
        display_citation=f"{file_name}, p.28",
        content_type=ContentType.TEXT,
        metadata=metadata,
    )


def _held() -> list[Chunk]:
    old = [_chunk(OLD, "3.9.12", BATTERIES_2019), _chunk(OLD, "7.3.3", HOTELS_2019), _chunk(OLD, "11", SPECIAL)]
    rule = [_chunk(RULE, "3.9.12", BATTERIES_2023), _chunk(RULE, "3.5.13", GREENING)]
    listed = [
        _chunk(CHANGES, "3.9.12", BATTERIES_2023, _runs(BATTERIES_2023, (RUNAWAY, "content"), (GARAGES, "editorial"))),
        _chunk(CHANGES, "7.3.3", HOTELS_2023, _runs(HOTELS_2023, ("oberirdischen", "editorial"))),
        _chunk(CHANGES, "3.5.13", GREENING, _runs(GREENING, (GREENING, "content"))),
        _chunk(CHANGES, "11", SPECIAL, _runs(SPECIAL, (LARGE_HALLS, "content"))),
        _chunk(CHANGES, "3.4.5", SHAFTS, _runs(SHAFTS, ("EI2 30-S200", "content"))),
    ]
    return old + rule + listed


class _Store:
    def __init__(self, chunks):
        self.chunks = chunks

    async def retrieve(self, query, collection_name, top_k, filters):
        wanted = json.dumps(filters, ensure_ascii=False)
        found = [chunk.model_copy(deep=True) for chunk in self.chunks if f'"{chunk.file_name}"' in wanted]
        clause = next(
            (chunk.metadata["clause_id"] for chunk in found if f'"{chunk.metadata["clause_id"]}"' in wanted), None
        )
        found = [chunk for chunk in found if clause is None or chunk.metadata["clause_id"] == clause]
        return SimpleNamespace(chunks=found, success=True, error_message=None)


def _install(monkeypatch) -> None:
    store = _Store(_held())
    rows = [
        (RULE, RULE_TITLE, "oib_guideline"),
        (OLD, OLD_TITLE, "oib_guideline"),
        (CHANGES, CHANGES_TITLE, "oib_amendment"),
    ]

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


async def test_a_clause_says_how_its_wording_differs_from_the_edition_before_whatever_the_colours(monkeypatch):
    _install(monkeypatch)
    text = await _read(document=RULE_TITLE, clause="3.9.12")

    ours = "Our comparison of the two wordings, not the publisher's marks, against Ausgabe April 2019: "
    assert f'{ours}50 m² → 250 m² ("… Nutzfläche von jeweils nicht mehr als 250 m²")' in text
    assert 'd) "wenn die Umhüllung der Batterieanlage selbst den gleichen Feuerwiderstand aufweist' in text
    assert 'now stands under c) ("für stationäre Batterieanlagen bis höchstens 100 kWh, für die ein „thermal' in text
    assert 'without its own "und ein Energieinhalt von 100 kWh nicht überschritten wird"' in text


async def test_the_change_list_names_the_differences_its_content_marks_do_not_show(monkeypatch):
    _install(monkeypatch)
    text = await _read(document=CHANGES_TITLE, changes=True)

    assert f'against "{OLD_TITLE}": differences the content marks do not show' in text
    assert "- 3.9.12: 50 m² → 250 m²" in text
    assert '- 7.3.3: no longer says "Bei Beherbergungsstätten mit nicht mehr als sechs oberirdischen' in text
    assert "- 3.5.13" not in text


async def test_a_change_excerpt_keeps_the_lead_of_its_list_and_whole_sentences(monkeypatch):
    _install(monkeypatch)
    text = await _read(document=CHANGES_TITLE, changes=True)
    lines = [line.removeprefix("> ") for line in text.splitlines()]

    lead = lines.index("11 Für folgende Sondergebäude ist ein Brandschutzkonzept erforderlich:")
    assert lines[lead + 1 : lead + 5] == ["[…]", "b) Versammlungsstätten", "[…]", f"[+{LARGE_HALLS}+]"]
    shut = lines.index("Die Zugangsöffnungen sind mit einem Verschluss in [+EI2 30-S200+] oder in")
    assert lines[shut + 1] == "EI 30 allseitig dicht angeschlagen zu versehen."


async def test_a_wholly_new_clause_says_it_is_new_and_quotes_no_markers(monkeypatch):
    _install(monkeypatch)
    text = await _read(document=RULE_TITLE, clause="3.5.13")

    assert "Is new since Ausgabe April 2019: the change list marks the whole Punkt as new content." in text
    assert "[+" not in text.split("Is new since", 1)[1]
