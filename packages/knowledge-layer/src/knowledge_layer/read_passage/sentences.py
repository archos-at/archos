from __future__ import annotations

import re
from collections.abc import Sequence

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
    if _SPACED_ABBREVIATION_START.search(window) and _SPACED_ABBREVIATION_END.match(text[cut.end() :]):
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


_ROMAN_REFERENCE = re.compile(r"[IVXLCDM]+[a-e]?")
_ROMAN_NOT_WORDS = frozenset(
    {"im", "in", "da", "ia", "mi", "di", "id", "de", "mix", "cd", "dvd", "ci", "dm", "mild", "milde"}
)
_SPACED_ABBREVIATION_START = re.compile(r"(?<![\w.])[a-zäöü]\.$")
_SPACED_ABBREVIATION_END = re.compile(r"\s*[A-Za-zÄÖÜäöüß]{1,3}\.")


def _abbreviation_ends_sentence(text: str, cut: re.Match[str], name: str) -> bool:
    right = re.match(r"[„(\"']?\s*([A-Za-zÄÖÜäöüß]+)", text[cut.end() :])
    next_word = right.group(1) if right else ""
    if len(next_word) <= 1 or not next_word[:1].isupper():
        return False
    if _ROMAN_REFERENCE.fullmatch(next_word) and next_word.casefold() not in _ROMAN_NOT_WORDS:
        return False
    return next_word in _SENTENCE_STARTERS or name in _SENTENCE_END_ABBREVIATIONS


_MATCH_WORD = re.compile(r"\w+")
_LABEL = re.compile(r"^\d+(?:\.\d+)*[a-z]?[.):]?\s+")


def _match_words(text: str) -> list[str]:
    return [word.casefold() for word in _MATCH_WORD.findall(text)]


def core_words(sentence: str) -> list[str]:
    return _match_words(_LABEL.sub("", sentence, count=1))


def skip_unchanged(
    old_sentences: Sequence[tuple[tuple[int, int], str]],
    now: Sequence[tuple[tuple[int, int], str, Sequence[str]]],
) -> tuple[set[int], set[int]]:
    old_cores = [core_words(sentence) for _span, sentence in old_sentences]
    new_cores = [core_words(sentence) for _span, sentence, _words_ in now]
    skipped, used = set(), set()
    buckets: dict[tuple[str, ...], list[int]] = {}
    for at, words in enumerate(new_cores):
        buckets.setdefault(tuple(words), []).append(at)
    for at, words in enumerate(old_cores):
        bucket = buckets.get(tuple(words))
        if bucket:
            used.add(bucket.pop(0))
            skipped.add(at)
    for at, old_words in enumerate(old_cores):
        if at in skipped:
            continue
        match = _split_new_match(old_words, new_cores, used)
        if match:
            skipped.add(at)
            used.update(range(*match))
    for at, old_words in enumerate(old_cores):
        if at in skipped:
            continue
        other = _suffix_match(old_words, new_cores, used)
        if other is not None:
            skipped.add(at)
            used.add(other)
    max_new = max((len(words) for words in new_cores), default=0)
    lookup: dict[tuple[str, ...], list[int]] = {}
    for at, words in enumerate(new_cores):
        lookup.setdefault(tuple(words), []).append(at)
    for at, old_words in enumerate(old_cores):
        if at in skipped:
            continue
        match = _merged_old(old_cores, at, lookup, max_new, used)
        if match:
            skipped.update(range(at, match[0]))
            used.add(match[1])
    return skipped, used


def _split_new_match(
    old_words: Sequence[str], new_cores: Sequence[Sequence[str]], used: set[int]
) -> tuple[int, int] | None:
    return next(
        (found for other in range(len(new_cores)) if (found := _new_prefix(old_words, new_cores, other, used))),
        None,
    )


def _new_prefix(
    old_words: Sequence[str], new_cores: Sequence[Sequence[str]], other: int, used: set[int]
) -> tuple[int, int] | None:
    joined: list[str] = []
    stop = other
    while stop < len(new_cores) and stop not in used and len(joined) < len(old_words):
        joined.extend(new_cores[stop])
        stop += 1
        if stop > other + 1 and joined == list(old_words):
            return other, stop
    return None


def _suffix_match(old_words: Sequence[str], new_cores: Sequence[Sequence[str]], used: set[int]) -> int | None:
    if len(old_words) < 3:
        return None
    for other, new_words in enumerate(new_cores):
        if other not in used and len(new_words) > len(old_words) and new_words[-len(old_words) :] == list(old_words):
            return other
    return None


def _merged_old(
    old_cores: Sequence[Sequence[str]],
    at: int,
    lookup: dict[tuple[str, ...], list[int]],
    max_new: int,
    used: set[int],
) -> tuple[int, int] | None:
    joined: list[str] = []
    stop = at
    while stop < len(old_cores) and len(joined) < max_new:
        joined.extend(old_cores[stop])
        stop += 1
        candidates = lookup.get(tuple(joined), ())
        first = next((other for other in candidates if other not in used), None)
        if stop > at + 1 and first is not None:
            return stop, first
    return None
