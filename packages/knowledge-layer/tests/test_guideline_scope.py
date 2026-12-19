from __future__ import annotations

from types import SimpleNamespace
from unittest import mock

import pytest
from knowledge_layer import vector_store
from knowledge_layer.search import folder_channel
from knowledge_layer.search.guideline_scope import other_guidelines
from knowledge_layer.search.guideline_scope import other_guidelines_notice
from knowledge_layer.vector_store.folders import FolderHit

QUESTION = "OIB-Richtlinie 2 wesentliche Änderungen gegenüber 2019"


def _hit(file_name: str, shelf: str = "base", content: str = "", doc_class: str | None = None) -> SimpleNamespace:
    metadata = {"collection": "base_corpus", "shelf": shelf, "doc_class": doc_class}
    return SimpleNamespace(
        file_name=file_name, metadata=metadata, content=content, chunk_id=f"{file_name}:{content[:9]}"
    )


RL_2 = _hit("oib-rl_2_ausgabe_mai_2023.pdf")
RL_23_NOTES = _hit("oib-rl_2.3_erlaeuterungen_ausgabe_mai_2023.pdf")
RL_2_CHANGES = _hit("aenderungen_oib-rl_2_ausgabe_mai_2023.pdf")
RL_6 = _hit("oib-rl_6_ausgabe_september_2025.pdf")
RL_1_NOTES = _hit("oib-rl_1_erlaeuterungen_ausgabe_mai_2023.pdf")
TERMS = _hit("oib-rl_begriffsbestimmungen_ausgabe_mai_2023.pdf")
OFFICE = _hit("Energieausweis OIB-Richtlinie 6.pdf", shelf="office_shelf")
ELEVATION = _hit("A-201 Ansicht Nord.pdf", "office_shelf", "Grundeigentümerschaft und Bauherrschaft")
REPORT = _hit("Planungsbericht_LPH5.pdf", "office_shelf", "1 Brandschutz: Fluchtwege nach OIB-Richtlinie 2")
OFFICE_NORM = _hit("ÖNORM B 3806.pdf", "office_shelf", "Anforderungen an das Brandverhalten", "external_standard")
PROJECT = _hit("Brandschutzkonzept.pdf", "project", "Fluchtweglänge 38 m")
OVERVIEW = _hit("Übersicht_Baurecht_Wien.jpg", "office_shelf", "OIB 1 Tragwerk | OIB 2 Brandschutz | OIB 6 Energie")
SCREENSHOT = _hit("Bildschirmfoto.png", "office_shelf", "Fragen: Fluchtweglänge nach OIB-2?")
SCREENSHOT.content_type = "drawing"


@pytest.fixture(autouse=True)
def _no_stored_titles(monkeypatch):
    monkeypatch.setattr("agent.knowledge.factory.get_document_display_titles", lambda *_a, **_k: {})
    monkeypatch.setattr("agent.knowledge.factory.get_document_doc_classes", lambda *_a, **_k: {})


def test_a_question_naming_a_guideline_leaves_out_the_other_guidelines_of_the_base_shelf():
    pool = [RL_6, RL_2, RL_1_NOTES, RL_23_NOTES, TERMS, RL_2_CHANGES, OFFICE]

    kept, left_out = other_guidelines(pool, QUESTION)

    assert kept == [RL_2, RL_23_NOTES, TERMS, RL_2_CHANGES]
    assert sorted(key[-1] for key in left_out.values()) == [
        "Energieausweis OIB-Richtlinie 6.pdf",
        "oib-rl_1_erlaeuterungen_ausgabe_mai_2023.pdf",
        "oib-rl_6_ausgabe_september_2025.pdf",
    ]


def test_office_files_stay_only_when_they_bear_on_an_asked_guideline():
    pool = [RL_2, ELEVATION, REPORT, OFFICE_NORM, PROJECT, OVERVIEW, SCREENSHOT]

    kept, left_out = other_guidelines(pool, QUESTION)

    assert kept == [RL_2, REPORT, OFFICE_NORM, PROJECT]
    assert [key[-1] for key in left_out.values()] == [
        "A-201 Ansicht Nord.pdf",
        "Übersicht_Baurecht_Wien.jpg",
        "Bildschirmfoto.png",
    ]
    assert other_guidelines(pool, "Fluchtweglänge GK 4") == (pool, {})


def test_an_office_file_classified_only_on_its_document_is_office_knowledge(monkeypatch):
    standard = _hit("ÖNORM B 1600.pdf", "office_shelf", "Barrierefreies Bauen")
    monkeypatch.setattr(
        "agent.knowledge.factory.get_document_doc_classes",
        lambda *_a, **_k: {"ÖNORM B 1600.pdf": "external_standard"},
    )

    assert other_guidelines([standard, ELEVATION], QUESTION)[0] == [standard]


def test_two_documents_of_one_title_are_counted_as_two():
    first, second = (
        SimpleNamespace(
            file_name="Bericht.pdf",
            metadata={"collection": "office", "shelf": "office_shelf", "document_id": document},
            content="Lageplan",
            chunk_id=document,
        )
        for document in ("doc-1", "doc-2")
    )

    _, left_out = other_guidelines([first, second], QUESTION)

    assert other_guidelines_notice(left_out, QUESTION).startswith("Left out 2 passages of 2 documents ")


def test_a_search_narrowed_to_a_file_or_folder_keeps_what_it_names():
    pool = [RL_6, ELEVATION]
    narrowed = SimpleNamespace(file_name="A-201 Ansicht Nord.pdf", folder=None, title_contains=None)

    assert other_guidelines(pool, QUESTION, narrowed) == (pool, {})


def test_the_notice_counts_what_was_left_out_and_says_how_to_widen():
    left_out = {"a": "OIB-Richtlinie 6", "b": "OIB-Richtlinie 6", "c": "A-201 Ansicht Nord.pdf"}

    assert other_guidelines_notice(left_out, QUESTION) == (
        "Left out 3 passages of 2 documents that name another guideline, or office files that name none of "
        "those asked. To search them too, name their guideline in the question, or pass file_name or folder."
    )
    assert other_guidelines_notice({"a": "OIB-Richtlinie 6"}, QUESTION).startswith("Left out 1 passage of 1 document ")


def test_a_question_naming_no_guideline_keeps_every_passage():
    pool = [RL_6, RL_2]

    assert other_guidelines(pool, "Fluchtweglänge GK 4") == (pool, {})
    assert other_guidelines_notice({}, "Fluchtweglänge GK 4") == ""


def test_guidelines_joined_in_one_question_are_each_kept():
    pool = [RL_6, RL_2, RL_1_NOTES, RL_23_NOTES]

    kept, left_out = other_guidelines(pool, "Fluchtwege nach OIB-Richtlinien 2 und 6")

    assert kept == [RL_6, RL_2, RL_23_NOTES]
    assert other_guidelines(pool, "OIB-RL 1 bis 2.3")[0] == [RL_2, RL_1_NOTES, RL_23_NOTES]
    assert other_guidelines(pool, "RL 2.1 bis 2.3")[0] == [RL_2, RL_23_NOTES]


def test_a_title_joining_guidelines_is_kept_when_it_names_the_asked_one(monkeypatch):
    joined = _hit("oib-rl_1_und_2_anhang.pdf")
    monkeypatch.setattr(
        "agent.knowledge.factory.get_document_display_titles",
        lambda *_a, **_k: {"oib-rl_1_und_2_anhang.pdf": "Anhang zu den OIB-Richtlinien 1 und 2"},
    )

    assert other_guidelines([joined], QUESTION)[0] == [joined]


SECTIONS = FolderHit("org_x", "Schnitte", "Der Ordner enthält Schnitte zu Fassaden.", "fresh", 0.4)
FIRE = FolderHit("org_x", "Brandschutz", "Nachweise nach OIB-Richtlinie 2 für Bauteil B.", "fresh", 0.3)


def _routes(query: str) -> str:
    with (
        mock.patch.object(vector_store, "search_folders", lambda *_a, **_k: [SECTIONS, FIRE]),
        mock.patch.object(vector_store, "get_store", lambda _identity: mock.MagicMock()),
    ):
        return folder_channel.folder_lines(folder_channel._matches(mock.MagicMock(), ["org_x"], query, None), query)


def test_a_question_naming_a_guideline_points_only_at_a_folder_about_it():
    routes = _routes("Wie lang darf der Fluchtweg nach OIB-Richtlinie 2 sein?")

    assert 'folder "Brandschutz"' in routes
    assert "Schnitte" not in routes


def test_a_question_naming_no_guideline_points_at_every_matching_folder():
    routes = _routes("Wo liegen die Schnitte der Fassade?")

    assert 'folder "Schnitte"' in routes
    assert 'folder "Brandschutz"' in routes


def test_a_folder_naming_one_of_joined_guidelines_is_shown():
    assert 'folder "Brandschutz"' in _routes("Wie lang darf der Fluchtweg nach OIB-Richtlinien 4 und 2 sein?")


def test_a_question_naming_no_guideline_answered_from_one_points_only_at_folders_about_it():
    stairwell = "Welches Treppenhaus brauche ich in Gebäudeklasse 5 mit nur einem Fluchtweg?"

    from_the_law = folder_channel.folder_lines([SECTIONS, FIRE], stairwell, [RL_2, ELEVATION])
    from_the_office = folder_channel.folder_lines([SECTIONS, FIRE], stairwell, [ELEVATION, RL_2])

    assert 'folder "Brandschutz"' in from_the_law and "Schnitte" not in from_the_law
    assert 'folder "Schnitte"' in from_the_office and 'folder "Brandschutz"' in from_the_office
