from __future__ import annotations

from functools import cache

from agent.common import german_text
from knowledge_layer.chunk_positions import BREADCRUMB_SEP

from .clause_numbers import named_clauses
from .edition_changes import asks_for_changes
from .edition_changes import is_change_document
from .question_words import names_a_word_of
from .question_words import words

SPECIAL_CHAPTERS = ("besondere bestimmungen", "sonderbestimmungen", "special provisions")
MIN_PART_CHARS = 5

USES = (
    "Landwirtschaft forstwirtschaftlich landwirtschaftlich Stall Ställe Scheune Bauernhof Futterlager Melkbereich",
    "Schule Schulgebäude Kindergarten Kinderkrippe Krippe Hort Internat",
    "Beherbergung Beherbergungsstätte Hotel Pension Gasthof Gasthaus Herberge Hostel Studentenheim",
    "Verkaufsstätte Verkaufsfläche Kaufhaus Geschäft Laden Supermarkt Einkaufszentrum Handel",
    "Altersheim Altenheim Altenwohnheim Seniorenheim Seniorenwohnheim Seniorenresidenz Senioren",
    "Pflegeheim Pflegestation Pflege",
    "Krankenhaus Krankenanstalt Spital Klinik",
    "Versammlungsstätte Versammlung Veranstaltung Theater Kino Saal Sporthalle Stadion",
    "Schutzhütte Berghütte Hütte Extremlage",
)


@cache
def _use_stems() -> tuple[frozenset[str], ...]:
    return tuple(frozenset(german_text.analyze(names)) for names in USES)


def _uses(text: str | None) -> frozenset[int]:
    found = german_text.analyze(text)
    return frozenset(at for at, stems in enumerate(_use_stems()) if any(_names(stem, found) for stem in stems))


def _names(stem: str, found: list[str]) -> bool:
    return any(stem == word or len(stem) >= MIN_PART_CHARS and stem in word for word in found)


def use_heading(chunk) -> str | None:
    path = str((getattr(chunk, "metadata", None) or {}).get("clause_path") or "")
    levels = path.split(BREADCRUMB_SEP)
    if len(levels) < 3 or not any(name in levels[0].lower() for name in SPECIAL_CHAPTERS):
        return None
    return levels[1]


def special_uses_last(chunks, query: str | None) -> list:
    if asks_for_changes(query):
        return list(chunks)
    asked, uses, numbers = words(query), _uses(query), named_clauses(query or "")
    other = [_of_another_use(chunk, asked, uses, numbers) for chunk in chunks]
    return [chunk for chunk, last in zip(chunks, other, strict=True) if not last] + [
        chunk for chunk, last in zip(chunks, other, strict=True) if last
    ]


def _of_another_use(chunk, asked: frozenset[str], uses: frozenset[int], numbers: frozenset[str]) -> bool:
    heading = use_heading(chunk)
    if heading is None or is_change_document(chunk) or _named(chunk, heading, numbers):
        return False
    of_heading = _uses(heading)
    return bool(of_heading) and not of_heading & uses and not names_a_word_of(asked, heading)


def _named(chunk, heading: str, numbers: frozenset[str]) -> bool:
    clause = str((chunk.metadata or {}).get("clause_id") or "")
    section = heading.split(" ", 1)[0]
    return any(clause == number or clause.startswith(f"{number}.") or number == section for number in numbers)
