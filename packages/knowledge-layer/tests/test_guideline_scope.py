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


def _hit(file_name: str, shelf: str = "base") -> SimpleNamespace:
    return SimpleNamespace(file_name=file_name, metadata={"collection": "base_corpus", "shelf": shelf})


RL_2 = _hit("oib-rl_2_ausgabe_mai_2023.pdf")
RL_23_NOTES = _hit("oib-rl_2.3_erlaeuterungen_ausgabe_mai_2023.pdf")
RL_2_CHANGES = _hit("aenderungen_oib-rl_2_ausgabe_mai_2023.pdf")
RL_6 = _hit("oib-rl_6_ausgabe_september_2025.pdf")
RL_1_NOTES = _hit("oib-rl_1_erlaeuterungen_ausgabe_mai_2023.pdf")
TERMS = _hit("oib-rl_begriffsbestimmungen_ausgabe_mai_2023.pdf")
OFFICE = _hit("Energieausweis OIB-Richtlinie 6.pdf", shelf="office_shelf")


@pytest.fixture(autouse=True)
def _no_stored_titles(monkeypatch):
    monkeypatch.setattr("agent.knowledge.factory.get_document_display_titles", lambda *_a, **_k: {})


def test_a_question_naming_a_guideline_leaves_out_the_other_guidelines_of_the_base_shelf():
    pool = [RL_6, RL_2, RL_1_NOTES, RL_23_NOTES, TERMS, RL_2_CHANGES, OFFICE]

    kept, left_out = other_guidelines(pool, QUESTION)

    assert kept == [RL_2, RL_23_NOTES, TERMS, RL_2_CHANGES, OFFICE]
    assert other_guidelines_notice(left_out, QUESTION) == (
        'Left out passages of "OIB-Richtlinie 1, Ausgabe Mai 2023", '
        '"OIB-Richtlinie 6, Ausgabe September 2025": each names a guideline the question does not.\n\n'
    )


def test_the_notice_names_four_titles_and_counts_the_rest():
    titles = frozenset(f"OIB-Richtlinie {number}" for number in "13456")

    assert other_guidelines_notice(titles, QUESTION).startswith(
        'Left out passages of "OIB-Richtlinie 1", "OIB-Richtlinie 3", "OIB-Richtlinie 4", '
        '"OIB-Richtlinie 5" and 1 more:'
    )


def test_a_question_naming_no_guideline_keeps_every_passage():
    pool = [RL_6, RL_2]

    assert other_guidelines(pool, "Fluchtweglänge GK 4") == (pool, frozenset())
    assert other_guidelines_notice(frozenset(), "Fluchtweglänge GK 4") == ""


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
        return folder_channel._routes(mock.MagicMock(), ["org_x"], query, None, query)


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
