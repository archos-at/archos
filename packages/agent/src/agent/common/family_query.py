from __future__ import annotations

import re
import unicodedata
from collections.abc import Iterable
from difflib import get_close_matches
from typing import Any

_FAMILY_ANCHOR_RE = re.compile(
    r"\b(?:oib[-\s]*(?:rl|richtlinien?|guidelines?)?|rl|richtlinien?|guidelines?)[-\s.]*(?:nr\.?|nummer|no\.?)?\s*(\d+(?:\.\d+)?)\b",
    re.IGNORECASE,
)

_FAMILY_JOINED_KEY_RE = re.compile(
    r"\s*(?:,|/|&|\bund\b|\boder\b|\bbzw\.?)\s*(\d{1,2}(?:\.\d+)?)(?!\d|\.\d)",
    re.IGNORECASE,
)

_FAMILY_RANGE_RE = re.compile(r"\s*(?:\bbis\b|–|-)\s*(\d{1,2}(?:\.\d+)?)(?!\d|\.\d)", re.IGNORECASE)
_MAX_RANGE = 12

_FAMILY_BLOCKER_RE = re.compile(
    "|".join(
        (
            r"\bpkt\.?\s*\d",
            r"\bpunkt\w*\s*\d",
            r"§",
            r"\babs\.?\s*\d",
            r"\bseite\s*\d",
            r"\bpage\s*\d",
            r"\btabelle",
            r"\banhang",
            r"\.pdf\b",
            r"oib-rl_",
            r"oib-richtlinie_",
        )
    ),
    re.IGNORECASE,
)

_FUNCTION_AND_INTENT_WORDS = frozenset(
    """
    was wer wie wo welche welcher welches welchem welchen warum wieso weshalb worum wofuer wozu ob
    der die das den dem des ein eine einer eines einem einen und oder aber in im zu zum zur von vom
    ueber um an am auf aus bei fuer mit nach es ich du mir mich dir dich sie man sich bitte mal denn
    noch schon alles etwas mehr kurz genau eigentlich ueberhaupt gibt gibts gib ist sind war waren
    hat haben habe hast kannst kann koennen sagen sagst sag sage erzaehl erzaehle zeig zeige zeigen
    weisst weiss wissen kennst kennen lies lesen geht gehts handelt steht regelt regeln behandelt
    enthaelt umfasst beinhaltet beschreibt bedeutet sagt drin darin dazu davon nenn nenne liste fasse
    fass zusammen erklaer erklaere brauche moechte will
    ueberblick uebersicht inhalt inhalte inhalts gliederung aufbau struktur thema themen punkte
    kapitel teil teile teilen zusammenfassung zusammenfassen allgemein allgemeine allgemeines
    ausgabe ausgaben edition fassung version aktuell aktuelle aktueller aktuellen gueltige geltende
    stand rev revision leitfaden
    jaenner januar februar maerz april mai juni juli august september oktober november dezember
    oib rl richtlinie richtlinien
    what do you know about the tell me is of on a an and give show summarize summarise please it
    its overview summary contents scope guideline guidelines regulate regulates cover covers
    """.split()
)

_FAMILY_TOKEN_RE = re.compile(r"[^\W\d_]+|\d+(?:[.,]\d+)?")
_MIN_TYPO_LENGTH = 5
_TYPO_CUTOFF = 0.84


def _fold(text: str) -> str:
    text = text.casefold()
    for umlaut, digraph in (("ä", "ae"), ("ö", "oe"), ("ü", "ue"), ("ß", "ss")):
        text = text.replace(umlaut, digraph)
    return "".join(ch for ch in unicodedata.normalize("NFKD", text) if not unicodedata.combining(ch))


def _is_known_word(token: str, vocabulary: frozenset[str]) -> bool:
    if token.isdigit() or token in vocabulary:
        return True
    return len(token) >= _MIN_TYPO_LENGTH and bool(get_close_matches(token, vocabulary, n=1, cutoff=_TYPO_CUTOFF))


def _is_topic_free(text: str) -> bool:
    return all(_is_known_word(token, _FUNCTION_AND_INTENT_WORDS) for token in _FAMILY_TOKEN_RE.findall(_fold(text)))


def _joined_keys(text: str, start: int) -> list[re.Match[str]]:
    found: list[re.Match[str]] = []
    while (joined := _FAMILY_JOINED_KEY_RE.match(text, start)) is not None:
        found.append(joined)
        start = joined.end()
    return found


_ANCHOR_WORD_BEFORE_NUMBER_RE = re.compile(r"[^\W\d_]{7,}(?=[-\s]*\d)")


def _repair_anchor_typo(text: str) -> str:
    def repaired(match: re.Match[str]) -> str:
        close = get_close_matches(_fold(match.group(0)), ("richtlinie", "richtlinien"), n=1, cutoff=_TYPO_CUTOFF - 0.04)
        return close[0] if close else match.group(0)

    return _ANCHOR_WORD_BEFORE_NUMBER_RE.sub(repaired, text)


def _corpus_keys(families: Iterable[Any] | None) -> frozenset[str] | None:
    keys = frozenset(str(family.key) for family in families or ())
    return keys or None


def guideline_numbers(query: str) -> frozenset[str]:
    text = _repair_anchor_typo((query or "").strip())
    return frozenset(match.group(1) for match in _FAMILY_ANCHOR_RE.finditer(text))


def listed_guideline_numbers(text: str) -> frozenset[str]:
    text = _repair_anchor_typo((text or "").strip())
    numbers: set[str] = set()
    for match in _FAMILY_ANCHOR_RE.finditer(text):
        previous, cursor = match.group(1), match.end()
        numbers.add(previous)
        while (joined := _FAMILY_JOINED_KEY_RE.match(text, cursor) or _FAMILY_RANGE_RE.match(text, cursor)) is not None:
            spanned = joined.re is _FAMILY_RANGE_RE
            numbers |= _spanned(previous, joined.group(1)) if spanned else {joined.group(1)}
            previous, cursor = joined.group(1), joined.end()
    return frozenset(numbers)


def _spanned(first: str, last: str) -> set[str]:
    head, _, low = first.rpartition(".")
    last_head, _, high = last.rpartition(".")
    if head != last_head or not 0 < int(high) - int(low) <= _MAX_RANGE:
        return {first, last}
    return {f"{head}.{number}" if head else str(number) for number in range(int(low), int(high) + 1)}


def _named_numbers(query: str, families: Iterable[Any] | None) -> tuple[str, frozenset[str]] | None:
    text = _repair_anchor_typo((query or "").strip())
    if not text or _FAMILY_BLOCKER_RE.search(text):
        return None
    numbers: set[str] = set()
    rest: list[str] = []
    cursor = 0
    for match in _FAMILY_ANCHOR_RE.finditer(text):
        numbers.add(match.group(1))
        rest.append(text[cursor : match.start()])
        cursor = match.end()
        for joined in _joined_keys(text, cursor):
            numbers.add(joined.group(1))
            cursor = joined.end()
    rest.append(text[cursor:])
    keys = {number.split(".")[0] for number in numbers}
    if len(keys) != 1:
        return None
    key = keys.pop()
    known = _corpus_keys(families)
    if known is not None and key not in known:
        return None
    return (key, frozenset(numbers)) if _is_topic_free(" ".join(rest)) else None


def family_query_number(query: str, families: Iterable[Any] | None = None) -> str | None:
    named = _named_numbers(query, families)
    return named[0] if named is not None else None


def family_query_part(query: str, families: Iterable[Any] | None = None) -> str | None:
    named = _named_numbers(query, families)
    if named is None or len(named[1]) != 1:
        return None
    (number,) = named[1]
    return number if "." in number else None
