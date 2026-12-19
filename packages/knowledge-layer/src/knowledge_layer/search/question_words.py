from __future__ import annotations

from agent.common import german_text

MIN_WORD_CHARS = 4
MIN_INNER_CHARS = 6

GENERIC_WORDS = frozenset(
    """
    gebaud gebaudeklass ander nutzung vergleichbar anforder anforderung allgemein sonstig bestimm gemass punkt tabell
    welch braucht brauch darf durft durf musst muss sollt soll konnt konn steht steh stand gilt gelt gibt uber nach
    werd sein dies jed sowi wenn oder wann gross viel erforderlich notwendig zulassig regel
    building other general requir table what which does must should need with from that this have
    """.split()
)


def words(text: str | None) -> frozenset[str]:
    return frozenset(
        word
        for word in german_text.analyze(text)
        if len(word) >= MIN_WORD_CHARS and word.isalpha() and word not in GENERIC_WORDS
    )


def names_a_word_of(asked: frozenset[str], text: str | None) -> bool:
    return any(_names(word, named) for named in words(text) for word in asked)


def _names(asked: str, named: str) -> bool:
    return asked in named or len(named) >= MIN_INNER_CHARS and named in asked
