from __future__ import annotations

import re

_MONTHS = frozenset(
    {
        "jän",
        "jänner",
        "jan",
        "januar",
        "feb",
        "februar",
        "mär",
        "märz",
        "apr",
        "april",
        "mai",
        "jun",
        "juni",
        "jul",
        "juli",
        "aug",
        "august",
        "sep",
        "sept",
        "september",
        "okt",
        "oktober",
        "nov",
        "november",
        "dez",
        "dezember",
    }
)
_ORDINAL_LEAD = frozenset(
    "der die das den dem des am im in vom von zum zur beim bei für mit nach vor ab seit bis um auf aus über unter"
    " zwischen an ein eine einen einem einer eines kein keine keinen keinem keiner keines jeder jede jedes jeden"
    " jedem dieser diese dieses diesem diesen jener jene jenes jenem jenen mancher manche manches manchem manchen"
    " welcher welche welches welchem welchen dieselbe dieselben derselbe dasselbe".split()
)
_ABBREVIATIONS = frozenset(
    {
        "abb",
        "abs",
        "abk",
        "abl",
        "allg",
        "anh",
        "anl",
        "art",
        "aufl",
        "ausg",
        "bd",
        "begr",
        "bsp",
        "bspw",
        "bzgl",
        "bzw",
        "ca",
        "dgl",
        "dipl",
        "dr",
        "etc",
        "evtl",
        "ff",
        "ggf",
        "ggü",
        "hrsg",
        "incl",
        "insb",
        "insbes",
        "jg",
        "kap",
        "lfd",
        "lit",
        "mag",
        "max",
        "min",
        "mio",
        "mrd",
        "nr",
        "oä",
        "pkt",
        "prof",
        "rd",
        "rn",
        "s",
        "sog",
        "st",
        "str",
        "tab",
        "uä",
        "ua",
        "usw",
        "uvm",
        "vgl",
        "ziff",
        "zl",
        "jän",
        "feb",
        "mär",
        "apr",
        "jun",
        "jul",
        "aug",
        "sep",
        "sept",
        "okt",
        "nov",
        "dez",
    }
)
_DOTTED_ABBREVIATION = re.compile(r"(?<![\w.])(?:[a-zäöü]\.\s?){1,3}[A-Za-zÄÖÜäöüß]{1,3}\.$")
_YEAR = re.compile(r"^(?:1[89]|20)\d{2}$")
SENTENCE = re.compile(r"(?<=[.;])\s+|[|•]|\n(?=[ \t]*(?:[a-z]\)|[-−–]))")


def boundaries(text: str) -> list[re.Match[str]]:
    return [cut for cut in SENTENCE.finditer(text) if _is_boundary(text, cut)]


def _is_boundary(text: str, cut: re.Match[str]) -> bool:
    if cut.start() == 0 or text[cut.start() - 1] != ".":
        return True
    if "\n" in cut.group(0) and re.match(r"[ \t]*(?:[a-z]\)|[-−–])", text[cut.end() :]):
        return True
    window = text[max(0, cut.start() - 60) : cut.start()]
    if _DOTTED_ABBREVIATION.search(window):
        return False
    abbreviated = re.search(r"([A-Za-zÄÖÜäöüß]+)\.$", window)
    if abbreviated and abbreviated.group(1).casefold() in _ABBREVIATIONS:
        return False
    match = re.search(r"(?<![\w.])(\d{1,4})\.$", window)
    if match is None:
        return True
    number = match.group(1)
    if _YEAR.match(number):
        return True
    before = window[: match.start()]
    if re.search(r"(?:Punkt|Punkten|Abs\.?|Absatz|Tabelle|Ziffer|lit\.?|§)\s*$", before):
        return True
    right = re.match(r"[„(\"']?\s*([A-Za-zÄÖÜäöüß]+)", text[cut.end() :])
    next_word = right.group(1).casefold() if right else ""
    if next_word in _MONTHS:
        return False
    previous = re.search(r"([A-Za-zÄÖÜäöüß]+)\s*$", before)
    if previous is None:
        return not next_word
    return previous.group(1).casefold() not in _ORDINAL_LEAD
