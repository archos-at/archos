from __future__ import annotations

import re

NUMBER = re.compile(r"(?<!\d)(?<!\d\.)\d{1,2}(?:\.\d{1,2})+(?!\d|\.\d|,\d{1,2}(?!\.\d))")
CLAUSE_WORD = re.compile(r"(?:punkte?|pkt\.?|abschnitte?|ziffer|kapitel|clause|section)\s*$", re.IGNORECASE)
NOT_A_CLAUSE_BEFORE = re.compile(
    r"(?:\brl|richtlinie|\boib|leitfaden|ausgabe|version|\bteil|\bam|\bvom|\bbis|\bab|\bseit|stand|\bzum|\bper"
    r"|stichtag|datum|termin|frist|gültig)"
    r"[\s.:-]*$",
    re.IGNORECASE,
)
UNIT_AFTER = re.compile(
    r"\s*(?:(?:m²|m³|m2|m3|mm|cm|dm|km|m|%|‰|kwh|kw|w|db|kg|kn|t|l|h|min|s|pa|°)(?![\w²³])"
    r"|(?:quadrat|kubik|milli|zenti|dezi|kilo|lauf)?meter|meters|prozent|percent|grad"
    r"|stunde|minute|sekunde|tonne|liter|kilo|dezibel|pascal|newton|watt)",
    re.IGNORECASE,
)
LOOK_BACK = 20


def named_clauses(query: str) -> frozenset[str]:
    from agent.common.family_query import listed_guideline_numbers

    text = query or ""
    guidelines = listed_guideline_numbers(text)
    return frozenset(found.group() for found in NUMBER.finditer(text) if _is_clause(found, text, guidelines))


def _is_clause(found: re.Match, text: str, guidelines: frozenset[str]) -> bool:
    before = text[max(0, found.start() - LOOK_BACK) : found.start()]
    if CLAUSE_WORD.search(before):
        return True
    unit = UNIT_AFTER.match(text, found.end())
    return found.group() not in guidelines and not NOT_A_CLAUSE_BEFORE.search(before) and not unit
