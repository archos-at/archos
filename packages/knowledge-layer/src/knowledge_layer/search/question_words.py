from __future__ import annotations

from agent.common import german_text

MIN_WORD_CHARS = 5

GENERIC_WORDS = frozenset(
    """
    gebaud ander nutzung vergleichbar anforder anforderung allgemein sonstig bestimm gemass punkt tabell welch braucht
    darf durft musst sollt konnt
    building other general requir table
    """.split()
)


def words(text: str | None) -> frozenset[str]:
    return frozenset(
        word
        for word in german_text.analyze(text)
        if len(word) >= MIN_WORD_CHARS and word.isalpha() and word not in GENERIC_WORDS
    )


def names_a_word_of(asked: frozenset[str], text: str | None) -> bool:
    return any(word in named for named in words(text) for word in asked)
