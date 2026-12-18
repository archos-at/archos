from __future__ import annotations

from collections.abc import Mapping
from collections.abc import Sequence
from typing import Any

from agent.common import german_text

MIN_WORD_CHARS = 5

CARD_WORDS = frozenset(
    """
    enthalt inhalt dokument dokumentiert unterlag datei aktuell fassung beschreibt beschreibung
    angab nennt ersichtlich bearbeitung weiter unterschiedlich zeigt projekt materiali vorliegend erlaut erlautert
    document contain project about
    """.split()
)

QUESTION_WORDS = frozenset(
    """
    welch steht braucht letzt wurd werd sollt konnt durft mocht ander anderung jeder zwisch gemass nicht
    which where there should would could
    """.split()
)

_IGNORED = CARD_WORDS | QUESTION_WORDS


def words(text: str) -> frozenset[str]:
    return frozenset(
        word
        for word in german_text.analyze(text)
        if len(word) >= MIN_WORD_CHARS and word.isalpha() and word not in _IGNORED
    )


def card_words(folder_path: str, abstract: str, key_facts: Sequence[Any]) -> frozenset[str]:
    statements = [fact.get("statement") if isinstance(fact, Mapping) else fact for fact in key_facts or ()]
    parts = [folder_path.replace("/", " ").replace("_", " "), abstract, *(str(each or "") for each in statements)]
    return words(" ".join(parts))


def shared_words(question: frozenset[str], card: frozenset[str]) -> list[str]:
    return sorted({word for word in question for named in card if word in named or named in word})
