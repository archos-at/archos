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


def _chunk(
    file_name: str,
    clause: str,
    content: str,
    marks: list | None = None,
    against: str = "Ausgabe April 2019",
    part: int = 0,
) -> Chunk:
    metadata: dict[str, object] = {"clause_id": clause, "page_label": "28", "chunking": "clause"}
    metadata |= {"document_id": file_name, "chunk_ordinal": part}
    if marks is not None:
        metadata |= {"change_marks": marks, "changes_against": against}
    return Chunk(
        chunk_id=f"{file_name}-{clause}-{part}",
        content=content,
        score=0.7,
        file_name=file_name,
        page_number=28,
        display_citation=f"{file_name}, p.28",
        content_type=ContentType.TEXT,
        metadata=metadata,
    )


def _held(against: str = "Ausgabe April 2019") -> list[Chunk]:
    old = [_chunk(OLD, "3.9.12", BATTERIES_2019), _chunk(OLD, "7.3.3", HOTELS_2019), _chunk(OLD, "11", SPECIAL)]
    rule = [_chunk(RULE, "3.9.12", BATTERIES_2023), _chunk(RULE, "3.5.13", GREENING)]
    listed = [
        _chunk(
            CHANGES,
            "3.9.12",
            BATTERIES_2023,
            _runs(BATTERIES_2023, (RUNAWAY, "content"), (GARAGES, "editorial")),
            against,
        ),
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


def _install(monkeypatch, held: list[Chunk] | None = None) -> None:
    store = _Store(held if held is not None else _held())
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

    ours = f'Our comparison of the two wordings, not the publisher\'s marks, against "{OLD_TITLE}": '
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


def _edited(clause: str, old: str, new: str, *runs: tuple[str, str]) -> list[Chunk]:
    return [_chunk(OLD, clause, old), _chunk(RULE, clause, new), _chunk(CHANGES, clause, new, _runs(new, *runs))]


WIDTH_2019 = "5.1 Die lichte Breite der Tür beträgt mindestens 1 m und die lichte Höhe beträgt mindestens 2 m."
WIDTH_2023 = "5.1 Die lichte Breite der Tür beträgt mindestens 2 m und die lichte Höhe beträgt mindestens 2 m."
ACCESS_2019 = "5.2 Der Zugang zum Gebäude beträgt 15 m zur Grenze. Die Höhe der Brüstung beträgt 5 m."
ACCESS_2023 = "5.2 Die Höhe der Brüstung beträgt 6 m."
ROOMS_2019 = (
    "5.3 Es gilt für folgende Räume:\na) Garagen\n- mit einer Lüftung über Dach ins Freie\nb) Betriebsräume\n"
    "- mit einer Brandmeldeanlage im ganzen Raum"
)
ROOMS_2023 = (
    "5.3 Es gilt für folgende Räume:\na) Garagen\nb) Betriebsräume\n- mit einer Lüftung über Dach ins Freie\n"
    "- mit einer Brandmeldeanlage im ganzen Raum"
)
CASING_2019 = (
    "5.4 Für Batterieanlagen gilt:\nc) in Räumen ohne Fenster\n"
    "d) die Umhüllung hat den gleichen Feuerwiderstand wie der Raum selbst"
)
CASING_2023 = (
    "5.4 Für Batterieanlagen gilt:\nc) in Räumen ohne Fenster\n"
    "- die Umhüllung hat stets den gleichen Feuerwiderstand wie der Raum selbst"
)
DOORS = "5.6 Die Tür ist selbstschließend auszuführen; der Rahmen bleibt aus Stahl."
WIDE = (
    "12 Für folgende Fälle ist ein Konzept erforderlich:\nb) Versammlungsstätten\n- mit einer Grundfläche von\n"
    "mehr als 250 m²."
)
ESCAPE_2019 = "7.4 Erster Satz über die Fluchtwege im Gebäude. Zweiter Satz über die Rauchabzüge im Treppenhaus."
ESCAPE_READ = "7.4 Erster Satz über die Fluchtwege im Gebäude."
ESCAPE_UNREAD = "Zweiter Satz über die Rauchabzüge im Treppenhaus."
PATHS_2019 = "7.5 Die Fluchtwege sind mindestens 1,20 m breit auszuführen."
PATHS_2023 = "7.5 Die Fluchtwege sind mindestens 1,50 m breit auszuführen."


def _reviewed() -> list[Chunk]:
    return [
        *_held(),
        *_edited("5.1", WIDTH_2019, WIDTH_2023),
        *_edited("5.2", ACCESS_2019, ACCESS_2023),
        *_edited("5.3", ROOMS_2019, ROOMS_2023),
        *_edited("5.4", CASING_2019, CASING_2023, ("stets", "content")),
        _chunk(CHANGES, "5.6", DOORS, _runs(DOORS, (";", "content"), ("Stahl", "content"))),
        _chunk(RULE, "5.6", DOORS),
        _chunk(CHANGES, "12", WIDE, _runs(WIDE, ("250", "content"))),
        _chunk(OLD, "7.4", ESCAPE_2019),
        _chunk(CHANGES, "7.4", ESCAPE_READ, _runs(ESCAPE_READ, ("Fluchtwege", "content"))),
        _chunk(CHANGES, "7.4", ESCAPE_UNREAD, part=1),
        *_edited("7.5", PATHS_2019, PATHS_2023),
    ]


async def test_a_changed_value_shows_though_the_same_value_stands_elsewhere_in_the_clause(monkeypatch):
    _install(monkeypatch, _reviewed())
    text = await _read(document=RULE_TITLE, clause="5.1")

    assert '1 m → 2 m ("… lichte Breite der Tür beträgt mindestens 2 m")' in text


async def test_a_removed_sentence_shows_though_its_value_resembles_a_changed_one(monkeypatch):
    _install(monkeypatch, _reviewed())
    text = await _read(document=RULE_TITLE, clause="5.2")

    assert 'against "OIB-Richtlinie 2, Ausgabe April 2019": 5 m → 6 m (' in text
    assert "15 m → 6 m" not in text
    assert 'no longer says "5.2 Der Zugang zum Gebäude beträgt 15 m zur Grenze"' in text


async def test_an_item_moved_from_one_lettered_item_to_another_shows(monkeypatch):
    _install(monkeypatch, _reviewed())
    text = await _read(document=RULE_TITLE, clause="5.3")

    assert '- "mit einer Lüftung über Dach ins Freie" now stands under b) ("Betriebsräume")' in text


async def test_a_moved_item_with_a_word_inserted_keeps_the_rest_of_its_wording(monkeypatch):
    _install(monkeypatch, _reviewed())
    text = await _read(document=RULE_TITLE, clause="5.4")

    assert 'now stands under c) ("in Räumen ohne Fenster")' in text
    assert "without its own" not in text


async def test_a_mark_on_one_word_of_a_moved_item_does_not_show_the_move(monkeypatch):
    _install(monkeypatch, _reviewed())
    text = await _read(document=CHANGES_TITLE, changes=True)

    assert '- 5.4: d) "die Umhüllung hat den gleichen Feuerwiderstand wie der Raum selbst" now stands under c)' in text


async def test_a_mark_on_punctuation_alone_quotes_the_punctuation(monkeypatch):
    _install(monkeypatch, _reviewed())
    text = await _read(document=RULE_TITLE, clause="5.6")

    assert 'added ";" in "ist selbstschließend auszuführen ; der Rahmen bleibt"' in text


async def test_a_mark_under_a_wrapped_list_item_keeps_the_lead_of_the_list(monkeypatch):
    _install(monkeypatch, _reviewed())
    text = await _read(document=CHANGES_TITLE, changes=True)
    lines = [line.removeprefix("> ") for line in text.splitlines()]

    lead = lines.index("12 Für folgende Fälle ist ein Konzept erforderlich:")
    assert lines[lead + 1 : lead + 4] == [
        "b) Versammlungsstätten",
        "- mit einer Grundfläche von",
        "mehr als [+250+] m².",
    ]


async def test_the_comparison_names_the_edition_it_read_and_claims_no_missed_mark_against_another(monkeypatch):
    _install(monkeypatch, _held("Ausgabe Oktober 2015"))
    clause = await _read(document=RULE_TITLE, clause="3.9.12")
    listing = await _read(document=CHANGES_TITLE, changes=True)

    assert "Changed against Ausgabe Oktober 2015:" in clause
    assert f'the publisher\'s marks, against "{OLD_TITLE}": 50 m² → 250 m²' in clause
    assert "differences the content marks do not show" not in listing


async def test_a_clause_partly_unread_for_marks_is_not_said_to_have_lost_its_unread_text(monkeypatch):
    _install(monkeypatch, _reviewed())
    text = await _read(document=CHANGES_TITLE, changes=True)

    assert "Zweiter Satz über die Rauchabzüge" not in text.split("differences the content marks do not show", 1)[1]


async def test_a_clause_without_marks_is_not_called_unchanged_when_its_wording_differs(monkeypatch):
    _install(monkeypatch, _reviewed())
    text = await _read(document=CHANGES_TITLE, changes=True, clause="7.5")

    assert "No change is marked in Punkt 7.5" in text
    assert "unchanged" not in text
    assert "- 7.5: 1,20 m → 1,50 m" in text


def _overlapping() -> list[Chunk]:
    words = [f"Begriff{number:03d}" for number in range(100)]
    marked, shared, rest = " ".join(words[:70]), " ".join(words[36:70]), " ".join(words[70:])
    one = f"3.5.14 Diese Anforderung gilt sinngemäß auch für Zubauten und Umbauten. {marked}"
    two = f"{shared} {rest}"
    return [
        _chunk(RULE, "3.5.14", f"{one} {rest}"),
        _chunk(CHANGES, "3.5.14", one, _runs(one, (marked, "content"))),
        _chunk(CHANGES, "3.5.14", two, _runs(two, (two, "content")), part=1),
    ]


async def test_text_repeated_where_two_passages_overlap_counts_once_toward_a_new_clause(monkeypatch):
    _install(monkeypatch, [*_held(), *_overlapping()])
    text = await _read(document=RULE_TITLE, clause="3.5.14")

    assert "Changed against Ausgabe April 2019:" in text
    assert "Is new since" not in text


ROWS_2019 = (
    "7.8.4 Die lichte Durchgangsbreite zwischen den Sitzplatzreihen darf 40 cm nicht unterschreiten. Bei Klappsitzen "
    "gilt dies hochgeklappt. Im Freien darf die lichte Durchgangsbreite zwischen den Sitzplatzreihen mindestens 35 cm "
    "betragen."
)
ROWS_2023 = (
    "7.8.4 In Räumen darf die lichte Durchgangsbreite zwischen den Sitzplatzreihen 40 cm nicht unterschreiten. Im "
    "Freien darf die lichte Durchgangsbreite zwischen den Sitzplatzreihen 35 cm nicht unterschreiten. Bei Klappsitzen "
    "gilt dies hochgeklappt."
)
BOTH = (
    "a) Verkaufsstätten\n- mit drei offen verbundenen Geschoßen\nb) Versammlungsstätten\n"
    "- mit drei offen verbundenen Geschoßen"
)
HUTS_2019 = "7.9.3 Abweichend zu Punkt 3.9.2 genügt bei Gebäuden der Gebäudeklassen 3 und 4 eine Ausführung in REI 60."
HUTS_2023 = "7.9.3 Abweichend zu Punkt 3.9.2 genügt bei Gebäuden der Gebäudeklassen 1 bis 4 eine Ausführung in REI 60."


async def test_values_items_and_changed_parts_the_marks_show_are_not_listed_as_missed(monkeypatch):
    held = [
        *_held(),
        *_edited("7.8.4", ROWS_2019, ROWS_2023, ("In Räumen", "content")),
        *_edited("11.1", f"11.1 Es gilt:\n{BOTH}", f"11.1 Es gilt:\n{BOTH}\nc) Justizanstalten", ("Justiz", "content")),
        *_edited("7.9.3", HUTS_2019, HUTS_2023, ("1 bis", "content")),
    ]
    _install(monkeypatch, held)
    text = await _read(document=CHANGES_TITLE, changes=True)
    missed = text.split("differences the content marks do not show", 1)[1]

    assert "- 7.8.4" not in missed
    assert "- 11.1" not in missed
    assert "- 7.9.3" not in missed


WALLS_2019 = (
    "| | Bauteil | GK 4 | GK 5 |\n|---|---|---|---|\n"
    "| 1 | Brandverhalten | bei ≤ 3 oberirdischen Geschoßen: Tab. 1b GK 3 | A2 |\n"
    "| 2 | Feuerwiderstand | R 60 | R 90 |\n"
    "(1) Gilt nicht für Dächer."
)
WALLS_2023 = (
    "| | Bauteil | GK 4 | GK 5 |\n|---|---|---|---|\n"
    "| 1 | Brandverhalten | Gebäude der GK 1 bis GK 3: Tab. 1b GK 3 | A2 |\n"
    "| 2 | Feuerwiderstand | R 60 | R 90 |\n"
    "| 3 | Treppenhäuser | gemäß Tab. 3 GK 5 | gemäß Tab. 3 GK 5 |"
)
STORE_2019 = (
    "3.9.7 In einem Heizraum mit einer Nennwärmeleistung von mehr als 50 kW ist eine gemeinsame Aufstellung von "
    "Behältern für feste Brennstoffe zulässig, falls nicht mehr als 15 m³ gelagert werden."
)
STORE_2023 = (
    "3.9.7 In einem Heizraum ist eine gemeinsame Aufstellung von Behältern für feste Brennstoffe zulässig, falls "
    "nicht mehr als 15 m³ gelagert werden."
)
FUEL = (
    "3.9.6 Ein Brennstofflagerraum ist erforderlich, wenn\n"
    "a) mehr als 15 m³ feste Brennstoffe ohne automatische Beschickung gelagert werden, oder\n"
    "b) mehr als 30 m³ Pellets gelagert werden."
)
HEADER = "| Gegenstand | GK 5 mit Schleuse | GK 5 mit Gang |\n|---|---|---|"
STAIRS_ONE = f"{HEADER}\n| 1 Wände | REI 90 | REI 90 |"
STAIRS_TWO = f"{HEADER}\n| 9 Rauchabzug | oben | oben |"


def _tabled() -> list[Chunk]:
    return [
        *_held(),
        *_edited("Tabelle 5", WALLS_2019, WALLS_2023, ("Gebäude der", "editorial"), ("Treppenhäuser", "editorial")),
        *_edited("3.9.7", STORE_2019, STORE_2023, ("In einem Heizraum ist eine", "editorial")),
        _chunk(RULE, "3.9.6", FUEL),
        _chunk(CHANGES, "3.9.6", FUEL, _runs(FUEL, ("mehr als 15 m³ feste Brennstoffe", "editorial"))),
        _chunk(CHANGES, "Tabelle 2b", STAIRS_ONE, _runs(STAIRS_ONE, ("GK 5 mit Gang", "content"), ("REI", "content"))),
        _chunk(CHANGES, "Tabelle 2b", STAIRS_TWO, _runs(STAIRS_TWO, ("GK 5 mit Gang", "content")), part=1),
    ]


async def test_a_table_cell_that_changed_under_an_editorial_mark_is_named_by_its_row(monkeypatch):
    _install(monkeypatch, _tabled())
    text = await _read(document=CHANGES_TITLE, changes=True)
    missed = text.split("differences the content marks do not show", 1)[1]

    cell = (
        'table row "1 Brandverhalten", "GK 4": "bei ≤ 3 oberirdischen Geschoßen: Tab. 1b GK 3" → '
        '"Gebäude der GK 1 bis GK 3: Tab. 1b GK 3"'
    )
    assert f'table: adds row "3 Treppenhäuser"; {cell}\n' in f"{missed}\n"


async def test_a_table_the_list_calls_editorial_is_not_said_to_have_only_editorial_changes(monkeypatch):
    _install(monkeypatch, _tabled())
    text = await _read(document=RULE_TITLE, clause="Tabelle 5")

    assert "editorial changes only" not in text
    assert "the change list marks only editorial changes, yet the wording differs as our comparison shows" in text


async def test_a_dropped_condition_is_named_though_its_sentence_stays(monkeypatch):
    _install(monkeypatch, _tabled())
    text = await _read(document=CHANGES_TITLE, changes=True)
    missed = text.split("differences the content marks do not show", 1)[1]

    assert '- 3.9.7: drops "mit einer Nennwärmeleistung von mehr als 50 kW" after "… 3.9.7 In einem Heizraum"' in missed


async def test_a_marked_first_item_keeps_the_lead_that_ends_in_a_word(monkeypatch):
    _install(monkeypatch, _tabled())
    text = await _read(document=CHANGES_TITLE, changes=True, clause="3.9.6")
    lines = [line.removeprefix("> ") for line in text.splitlines()]

    lead = lines.index("3.9.6 Ein Brennstofflagerraum ist erforderlich, wenn")
    assert lines[lead + 1].startswith("a) [~mehr als 15 m³ feste Brennstoffe~]")


async def test_a_table_part_marked_only_in_its_repeated_header_is_left_out(monkeypatch):
    _install(monkeypatch, _tabled())
    text = await _read(document=CHANGES_TITLE, changes=True, clause="Tabelle 2b")

    assert text.count("| Gegenstand |") == 1


async def test_a_column_head_marked_in_every_part_is_still_shown_once(monkeypatch):
    held = [
        *_held(),
        _chunk(CHANGES, "Tabelle 2b", STAIRS_ONE, _runs(STAIRS_ONE, ("GK 5 mit Gang", "content"))),
        _chunk(CHANGES, "Tabelle 2b", STAIRS_TWO, _runs(STAIRS_TWO, ("GK 5 mit Gang", "content")), part=1),
    ]
    _install(monkeypatch, held)
    text = await _read(document=CHANGES_TITLE, changes=True, clause="Tabelle 2b")

    assert "GK 5 mit Gang" in text
    assert "No change is marked" not in text
