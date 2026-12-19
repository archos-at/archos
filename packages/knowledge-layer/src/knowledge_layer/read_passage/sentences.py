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
    " welcher welche welches welchem welchen dieselbe dieselben derselbe dasselbe"
    " ins fürs übers durchs ums ans aufs trotz laut gemäss".split()
)
_ORDINAL_DETERMINERS = frozenset(
    "der die das den dem des am im zum zur beim vom ins fürs übers durchs ums ans aufs trotz laut gemäss"
    " ein eine einen einem einer eines kein keine keinen keinem keiner keines jeder jede jedes jeden jedem"
    " dieser diese dieses diesem diesen jener jene jenes jenem jenen mancher manche manches manchem manchen"
    " welcher welche welches welchem welchen dieselbe dieselben derselbe dasselbe".split()
)
_SENTENCE_STARTERS = frozenset(
    (
        "Die Der Das Den Dem Des Ein Eine Einen Einem Einer Eines Es Er Sie Wir Man Ist Sind War Waren"
        " Wird Werden Wurde Wurden Hat Haben Muss Müssen Darf Dürfen Kann Können Soll Sollen"
        " Gilt Gelten Galt Galten Bleibt Bleiben Tritt Treten Und Oder Aber Doch Jedoch Sowie"
        " Bei Beim Im In Am An Auf Aus Außer Mit Nach Von Vom Vor Über Unter Durch Für Gegen Ohne Um Bis"
        " Seit Ab Zum Zur Wenn Falls Sofern Soweit Weil Da Dass Damit Dabei Dafür Dazu Davon Deshalb"
        " Deswegen Daher Außerdem Zusätzlich Weiters Ferner Diese Dieser Dieses Diesem Diesen Jede Jeder"
        " Jedes Jeden Keine Kein Keinen Alle Allen Nur Auch Dann Dort Hier Nun So"
    ).split()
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
_SENTENCE_END_ABBREVIATIONS = frozenset(
    {
        "art",
        "dez",
        "etc",
        "ff",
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
        "oä",
        "uä",
        "udgl",
        "usw",
        "uvm",
    }
)
_DOTTED_ABBREVIATION = re.compile(r"(?<![\w.])(?:[a-zäöü]\.\s?){1,3}[A-Za-zÄÖÜäöüß]{1,3}\.$")
_YEAR = re.compile(r"^\d{4}$")
SENTENCE = re.compile(r"(?<=[.;])\s+|[|•]|\n(?=[ \t]*(?:[a-z]\)|[-−–]))")


def boundaries(text: str) -> list[re.Match[str]]:
    return [cut for cut in SENTENCE.finditer(text) if _is_boundary(text, cut)]


def _is_boundary(text: str, cut: re.Match[str]) -> bool:
    if cut.start() == 0 or text[cut.start() - 1] != ".":
        return True
    if "\n" in cut.group(0) and re.match(r"[ \t]*(?:[a-z]\)|[-−–])", text[cut.end() :]):
        return True
    window = text[max(0, cut.start() - 60) : cut.start()]
    dotted = _DOTTED_ABBREVIATION.search(window)
    if dotted:
        dotted_name = re.sub(r"[^A-Za-zÄÖÜäöüß]", "", dotted.group(0)).casefold()
        if dotted_name in _SENTENCE_END_ABBREVIATIONS:
            return _abbreviation_ends_sentence(text, cut, dotted_name)
        return False
    abbreviated = re.search(r"([A-Za-zÄÖÜäöüß]+)\.$", window)
    name = abbreviated.group(1).casefold() if abbreviated else ""
    if name in _ABBREVIATIONS:
        return _abbreviation_ends_sentence(text, cut, name)
    match = re.search(r"(?<![\w.,/\-−–:])(\d{1,4}(?:[,/\-−–:]\d+)*)\.$", window)
    if match is None:
        return True
    number = match.group(1)
    if re.search(r"[,/\-−–:]", number):
        return True
    before = window[: match.start()]
    if re.search(r"(?:Punkt|Punkten|Abs\.?|Absatz|Tabelle|Ziffer|lit\.?|§)\s*$", before):
        return True
    right = re.match(r"[„(\"']?\s*([A-Za-zÄÖÜäöüß]+)", text[cut.end() :])
    next_word = right.group(1) if right else ""
    folded = next_word.casefold()
    previous = re.search(r"([A-Za-zÄÖÜäöüß]+)\s*$", before)
    prior = previous.group(1).casefold() if previous else ""
    if _YEAR.match(number):
        if next_word in _SENTENCE_STARTERS:
            return True
        if previous is None:
            return not folded
        return prior not in _ORDINAL_DETERMINERS
    if folded in _MONTHS:
        return False
    if previous is None:
        return not folded
    return prior not in _ORDINAL_LEAD


_ROMAN_REFERENCE = re.compile(r"[IVXLCDM]+[a-c]?")
_ROMAN_NOT_WORDS = frozenset({"im", "in", "da", "ia", "mi", "di", "mix", "cd", "dvd", "ci", "dm", "mild", "milde"})


def _abbreviation_ends_sentence(text: str, cut: re.Match[str], name: str) -> bool:
    right = re.match(r"[„(\"']?\s*([A-Za-zÄÖÜäöüß]+)", text[cut.end() :])
    next_word = right.group(1) if right else ""
    if len(next_word) <= 1 or not next_word[:1].isupper():
        return False
    if _ROMAN_REFERENCE.fullmatch(next_word) and next_word.casefold() not in _ROMAN_NOT_WORDS:
        return False
    return next_word in _SENTENCE_STARTERS or name in _SENTENCE_END_ABBREVIATIONS
