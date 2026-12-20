from __future__ import annotations

import pytest
from knowledge_layer.vector_store.folder_words import card_words
from knowledge_layer.vector_store.folder_words import shared_words
from knowledge_layer.vector_store.folder_words import words

DETAILS = card_words(
    "Details",
    "Der Ordner enthält Detailzeichnungen einer Dachterrasse mit Sitzstufen. Die Blätter erläutern den Aufbau.",
    [{"statement": "Anschluss eines Fertigteilbalkons an eine Außenwand."}],
)
SECTIONS = card_words(
    "Schnitte",
    "Der Ordner enthält Architekturzeichnungen zu Fassaden- und perspektivischen Schnitten. Aktuelle Fassung ist B.",
    [],
)
FIRE = card_words("P2", "Der Ordner P2 enthält Hinweise zu Brandschutz, Energieausweis und Protokoll.", [])


@pytest.mark.parametrize(
    "question",
    [
        "OIB-Richtlinie 2 Brandschutz",
        "Änderungen OIB-Richtlinie 2 Ausgabe Mai 2023 gegenüber April 2019",
        "Welche Unterlagen enthält der Ordner in der aktuellen Fassung?",
        "Gehweglänge 40 m Messung Fluchtweg Erläuterungen Punkt 5.1.1",
    ],
)
def test_a_law_question_names_no_word_of_a_drawing_folder(question):
    assert shared_words(words(question), DETAILS) == []
    assert shared_words(words(question), SECTIONS) == []


@pytest.mark.parametrize(
    ("question", "card", "shared"),
    [
        ("OIB-Richtlinie 2 Brandschutz", FIRE, ["brandschutz"]),
        ("Brandschutzplan Treppenhaus", FIRE, ["brandschutzplan"]),
        ("Anschluss Balkon", DETAILS, ["anschluss", "balkon"]),
        ("perspektivischer Schnitt", SECTIONS, ["perspektivisch", "schnitt"]),
        ("Energieausweis", FIRE, ["energieausweis"]),
    ],
)
def test_a_folder_question_meets_its_card_in_compounds_and_inflections(question, card, shared):
    assert shared_words(words(question), card) == shared


def test_the_words_every_card_and_question_use_carry_no_match():
    assert words("Der Ordner enthält Dokumente und Unterlagen zum Projekt, aktuelle Fassung") == frozenset()
    assert words("Welche Änderungen braucht es?") == frozenset()
