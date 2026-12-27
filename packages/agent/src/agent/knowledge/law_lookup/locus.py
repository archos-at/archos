from __future__ import annotations

import re
from dataclasses import dataclass

from public_sources.lookup import NUMBER
from public_sources.lookup import Locus
from public_sources.lookup import LocusUnit

DASHES = ("–", "-")


def _form(form: str, *, dot: bool) -> str:
    stem = form[:-1] if form.endswith(".") else form
    if form.endswith("."):
        tail = r"\.?" if len(stem) > 1 else r"\."
    else:
        tail = r"\.?" if dot else ""
    lead = r"\b" if re.match(r"\w", stem) else ""
    return lead + re.escape(stem) + tail


def _word(form: str) -> str:
    pattern = _form(form, dot=False)
    return pattern + r"\b" if re.search(r"\w$", form) else pattern


def _longest_first(forms) -> list[str]:
    return sorted(forms, key=len, reverse=True)


def _part(forms: tuple[str, ...]) -> str:
    longest = max(len(form) for form in forms)
    alternatives = [_form(f, dot=len(forms) == 1 or len(f) < longest) for f in _longest_first(forms)]
    return "(?:" + "|".join(alternatives) + ")"


def _inserted(locus: Locus, before: str) -> str:
    suffixes = "|".join(re.escape(suffix) for suffix in _longest_first(locus.inserted_suffixes))
    return rf"(?:{before}(?:{suffixes})(?!\w)|{before})" if suffixes else before


def _mark(written: str, number: str) -> str:
    before, after = (r"\s+".join(re.escape(part) for part in side.split(" ")) for side in written.split(NUMBER))
    return (rf"{before}\s*" if before else "") + rf"({number})\s*{after}"


def unit_pattern(unit: LocusUnit, *, repeat: bool = True) -> str:
    body = "(?:" + "|".join(_form(f, dot=unit.dot) for f in _longest_first(unit.forms)) + ")"
    return body + "+" if repeat and unit.repeatable else body


def _flags(unit: LocusUnit) -> int:
    return re.IGNORECASE if unit.word else 0


@dataclass(frozen=True)
class Grammar:
    units: tuple[LocusUnit, ...]
    first: dict[str, re.Pattern[str]]
    signed: dict[str, re.Pattern[str]]
    subsection: re.Pattern[str]
    join: re.Pattern[str]
    range_joins: frozenset[str]
    qualifier: re.Pattern[str]
    subsection_list: re.Pattern[str]
    trailing_reference: re.Pattern[str]
    promulgation: re.Pattern[str]
    bare: re.Pattern[str]
    section_line: re.Pattern[str]
    subsection_line: re.Pattern[str]
    subsection_inline: re.Pattern[str]
    subsection_label: str
    range_word: str

    def unit_index(self, match: re.Match[str]) -> int:
        return next(i for i in range(len(self.units)) if match.group(f"u{i}"))


def compile_grammar(locus: Locus) -> Grammar:
    units, tail = locus.units, _inserted(locus, "[a-z]?")
    number, mark = r"\d+" + tail, _mark(locus.subsection_mark, r"\d+" + tail)
    joins = [*_longest_first(locus.conjunctions), *_longest_first(locus.range_words)]
    join_words = "|".join([",", *(_word(w) for w in joins), *(re.escape(d) for d in DASHES)])
    qualifier_join = rf"\s*(?:{join_words})\s*"
    return Grammar(
        units=units,
        first={
            u.sign: re.compile(unit_pattern(u) + rf"\s*({number})" + (r"\b" if u.word else ""), _flags(u))
            for u in units
        },
        signed={u.sign: re.compile(r"\s*" + unit_pattern(u) + rf"\s*(\d+)({tail})\b", re.IGNORECASE) for u in units},
        subsection=re.compile(_part(locus.subsection) + rf"\s*({number})\b", re.IGNORECASE),
        join=re.compile(rf"\s*({join_words})", re.IGNORECASE),
        range_joins=frozenset({w.lower() for w in locus.range_words} | set(DASHES)),
        qualifier=re.compile(_qualifier(locus, qualifier_join, number), re.IGNORECASE),
        subsection_list=re.compile(
            _part(locus.subsection) + rf"\s*{number}(?:{qualifier_join}{number})*", re.IGNORECASE
        ),
        trailing_reference=_trailing_reference(locus),
        promulgation=_promulgation(locus),
        bare=re.compile(rf"\s*(\d{{1,3}})({tail})\b", re.IGNORECASE),
        section_line=re.compile(
            r"^\s*(?:" + "|".join(rf"(?P<u{i}>{unit_pattern(u)})\s*" for i, u in enumerate(units)) + ")"
            rf"(?P<number>{number})\s*(?:\*+\))?\s*(?:\.|$)",
            re.IGNORECASE,
        ),
        subsection_line=re.compile(rf"(?m)^{mark}"),
        subsection_inline=re.compile(
            r"^\s*(?:" + "|".join(unit_pattern(u, repeat=False) for u in units) + rf")\s*{number}(?!\w)\s*\.?\s*{mark}"
        ),
        subsection_label=locus.subsection[0],
        range_word=locus.range_words[0] if locus.range_words else DASHES[0],
    )


def _qualifier(locus: Locus, join: str, number: str) -> str:
    numbered = "(?:" + "|".join(_part(p) for p in (locus.subsection, locus.item) if p) + ")"
    branches = [rf"{numbered}\s*{number}\b(?:{join}(?:{numbered}\s*)?{number}\b(?!\.\s*\w))*"]
    if locus.letter:
        word, letter = _part(locus.letter), f"(?-i:{_inserted(locus, '[a-z]')})"
        branches.append(rf"{word}\s*{letter}\b(?:{join}(?:{word}\s*)?{letter}\b(?!\.\s*\w))*")
    if locus.sentence:
        branches.append(rf",?\s*\d+\.\s*{re.escape(locus.sentence)}\b")
    return r"\s*(?:" + "|".join(branches) + ")"


def _trailing_reference(locus: Locus) -> re.Pattern[str]:
    if not locus.see_also:
        return re.compile(r"(?!)")
    words = "(?:" + "|".join(_form(w, dot=False) for w in _longest_first(locus.see_also)) + ")"
    return re.compile(rf"(?:[\s,;]+{words}|\s*\(\s*{words}(?:\s*\))?)+$", re.IGNORECASE)


def _promulgation(locus: Locus) -> re.Pattern[str]:
    if not locus.gazettes:
        return re.compile(r"(?!)")
    gazette = "(?:" + "|".join(_form(w, dot=False) for w in _longest_first(locus.gazettes)) + ")"
    amended = "|".join(_word(w) for w in _longest_first(locus.as_amended))
    lead = rf"(?:[\s,;]+(?:{amended})?|\s+)" if amended else r"[\s,;]+"
    return re.compile(rf"{lead}\s*{gazette}\s.*$", re.IGNORECASE)
