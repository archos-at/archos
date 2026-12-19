from __future__ import annotations

from knowledge_layer.chunk_positions import BREADCRUMB_SEP

from .question_words import names_a_word_of
from .question_words import words

SPECIAL_CHAPTERS = ("besondere bestimmungen", "sonderbestimmungen", "special provisions")


def use_heading(chunk) -> str | None:
    path = str((getattr(chunk, "metadata", None) or {}).get("clause_path") or "")
    levels = path.split(BREADCRUMB_SEP)
    if len(levels) < 3 or not any(name in levels[0].lower() for name in SPECIAL_CHAPTERS):
        return None
    return levels[1]


def special_uses_last(chunks, query: str | None) -> list:
    asked = words(query)
    other = [_of_another_use(chunk, asked) for chunk in chunks]
    return [chunk for chunk, last in zip(chunks, other, strict=True) if not last] + [
        chunk for chunk, last in zip(chunks, other, strict=True) if last
    ]


def _of_another_use(chunk, asked: frozenset[str]) -> bool:
    heading = use_heading(chunk)
    return heading is not None and not names_a_word_of(asked, heading)
