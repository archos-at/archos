from __future__ import annotations

import re
import unicodedata
from collections import Counter
from collections.abc import Sequence
from difflib import SequenceMatcher

from agent.common.quoted_lines import one_line

_TERM = re.compile(r"\w+")
_BROKEN = re.compile(r"(\w)-\s+(?!(?:und|oder|bzw|sowie)\b)(?=[a-zäöüß])")
_FOLD = str.maketrans({"ä": "a", "ö": "o", "ü": "u", "ß": "ss"})
_DETERMINER = re.compile(
    r"^(?:"
    r"d(?:er|ie|as|en|em|es)|dies|dies(?:er|e|es|en|em)"
    r"|dieselb(?:e|en|er|es|em)|derselb(?:e|en|er|es|em)|dasselb(?:e|en|er|es|em)"
    r"|denselb(?:e|en|er|es|em)|demselb(?:e|en|er|es|em)|desselb(?:e|en|er|es|em)"
    r"|jeder|jede|jedes|jeden|jedem|jener|jene|jenes|jenen|jenem|jener"
    r"|jedwed(?:e|er|es|en|em)|jedweder|jeglich(?:e|er|es|en|em)"
    r"|solcher|solche|solches|solchen|solchem|solcherlei"
    r"|mancher|manche|manches|manchem|manchen|mancherlei"
    r"|welcher|welche|welches|welchen|welchem|welcherlei"
    r"|ein|eine|einen|einem|einer|eines|einerlei|dieserlei|jederlei"
    r"|kein|keine|keinen|keinem|keiner|keines|keinerlei"
    r"|all|alle|allen|allem|aller|alles|allerlei"
    r"|sein|seine|seinen|seinem|seiner|seines"
    r"|ihr|ihre|ihren|ihrem|ihrer|ihres|es|sie|er|wir"
    r"|mein|meine|meinen|meinem|meiner|meines"
    r"|dein|deine|deinen|deinem|deiner|deines"
    r"|unser|unsere|unseren|unserem|unserer|unseres"
    r"|euer|eure|euren|eurem|eurer|eueres"
    r"|sämtlich|sämtliche|sämtlichen|sämtlichem|sämtlicher|sämtliches"
    r")$"
)
_MEANING = {
    "muss": "müssen",
    "müssen": "müssen",
    "darf": "dürfen",
    "dürfen": "dürfen",
    "kann": "können",
    "können": "können",
    "soll": "sollen",
    "sollen": "sollen",
    "nicht": "nicht",
    "keinesfalls": "nicht",
    "keineswegs": "nicht",
    "kein": "nicht",
    "keine": "nicht",
    "keinen": "nicht",
    "keiner": "nicht",
    "keines": "nicht",
    "keinem": "nicht",
    "keinerlei": "nicht",
    "ohne": "nicht",
    "niemals": "nicht",
    "nie": "nicht",
    "weder": "nicht",
    "mindestens": "at least",
    "zumindest": "at least",
    "wenigstens": "at least",
    "minimal": "at least",
    "höchstens": "at most",
    "allenfalls": "at most",
    "maximal": "at most",
    "spätestens": "no later than",
    "frühestens": "no earlier than",
    "unterschreiten": "less than",
    "unterschreitet": "less than",
    "unterschritten": "less than",
    "unter": "less than",
    "überschreiten": "more than",
    "überschreitet": "more than",
    "überschritten": "more than",
    "übersteigen": "more than",
    "übersteigt": "more than",
    "überstiegen": "more than",
    "über": "more than",
}
_PHRASES = {
    ("nicht", "weniger", "als"): "at least",
    ("nicht", "mehr", "als"): "at most",
    ("nicht", "unterschreiten"): "at least",
    ("nicht", "unterschreitet"): "at least",
    ("nicht", "unterschritten"): "at least",
    ("nicht", "überschreiten"): "at most",
    ("nicht", "überschreitet"): "at most",
    ("nicht", "überschritten"): "at most",
    ("nicht", "übersteigen"): "at most",
    ("nicht", "übersteigt"): "at most",
    ("nicht", "überstiegen"): "at most",
    ("mehr", "als"): "more than",
    ("weniger", "als"): "less than",
}
_LONGEST_PHRASE = max(map(len, _PHRASES))
_NOUN = 3
_NOUN_ENDINGS = ("innen", "ern", "en", "er", "em", "es", "e", "n", "s")
_SHORT_WORDS = frozenset(
    "und als wie wo wer was wem wen man mir dir ihm ihn ihr wir sie ich ist war hat tat sah gab kam mit bei aus auf"
    " für von vom vor zum zur ins mag tut nie nur nun oft".split()
)
_NUMBER = re.compile(r"\d")
_CARDINAL_UNIT = (
    r"null|eins|zwei|drei|vier|fünf|sechs|sieben|acht|neun|zehn|elf|zwölf|dreizehn|vierzehn|fünfzehn"
    r"|sechzehn|siebzehn|achtzehn|neunzehn|zwanzig|drei(?:ß|ss)ig|vierzig|fünfzig|sechzig|siebzig|achtzig|neunzig"
)
_CARDINAL_PREFIX = r"ein|zwei|drei|vier|fünf|sechs|sieben|acht|neun"
_CARDINAL_TEENS = r"zehn|elf|zwölf|dreizehn|vierzehn|fünfzehn|sechzehn|siebzehn|achtzehn|neunzehn"
_CARDINAL_TENS = r"zwanzig|drei(?:ß|ss)ig|vierzig|fünfzig|sechzig|siebzig|achtzig|neunzig"
_CARDINAL_BETWEEN = rf"(?:{_CARDINAL_PREFIX})und(?:{_CARDINAL_TENS})"
_CARDINAL_REST = rf"(?:{_CARDINAL_UNIT}|{_CARDINAL_BETWEEN})"
_CARDINAL_HUNDRED = rf"(?:(?:{_CARDINAL_PREFIX})?hundert(?:{_CARDINAL_REST})?)"
_CARDINAL_THOUSAND_PREFIX = (
    rf"(?:{_CARDINAL_PREFIX}|{_CARDINAL_TEENS}|{_CARDINAL_TENS}|{_CARDINAL_BETWEEN}|{_CARDINAL_HUNDRED})"
)
_CARDINAL_THOUSAND = rf"(?:(?:{_CARDINAL_THOUSAND_PREFIX})?tausend(?:(?:{_CARDINAL_HUNDRED})|(?:{_CARDINAL_REST}))?)"
_ORDINAL = (
    r"erst|zweit|dritt|viert|fünft|sechst|siebt|acht|neunt|zehnt|elft|zwölft|dreizehnt|vierzehnt"
    r"|fünfzehnt|sechzehnt|siebzehnt|achtzehnt|neunzehnt|zwanzigst|drei(?:ß|ss)igst|vierzigst|fünfzigst"
    r"|sechzigst|siebzigst|achtzigst|neunzigst"
)
_CARDINAL = rf"(?:{_CARDINAL_UNIT}|{_CARDINAL_BETWEEN}|{_CARDINAL_HUNDRED}|{_CARDINAL_THOUSAND})"
_ORDINAL_SMALL = rf"(?:{_ORDINAL}|{_CARDINAL_BETWEEN}st)"
_ORDINAL_HUNDRED = rf"(?:(?:{_CARDINAL_PREFIX})?hundert(?:st|{_ORDINAL_SMALL}))"
_ORDINAL_THOUSAND = rf"(?:(?:{_CARDINAL_THOUSAND_PREFIX})?tausend(?:st|{_ORDINAL_HUNDRED}|{_ORDINAL_SMALL}))"
_ORDINAL_SUFFIX = r"(?:e|er|es|en|em|te|ter|tes|ten|tem)"
_ORDINAL_WORD_PATTERN = rf"(?:{_ORDINAL_SMALL}|{_ORDINAL_HUNDRED}|{_ORDINAL_THOUSAND})"
_ORDINAL_WORD = re.compile(rf"^(?P<stem>{_ORDINAL_WORD_PATTERN}){_ORDINAL_SUFFIX}$")
_NUMBER_WORD = re.compile(rf"^(?:{_CARDINAL}|{_ORDINAL_WORD_PATTERN}{_ORDINAL_SUFFIX})$")
_ROMAN = re.compile(r"^([IVXLCDMivxlcdm]+?)([a-e]?)$")
_ROMAN_NOT = frozenset(
    {"im", "in", "da", "ia", "mi", "di", "id", "de", "mix", "cd", "dvd", "ci", "dm", "mild", "milde"}
)
_ROMAN_STRICT = re.compile(r"^M{0,3}(?:CM|CD|D?C{0,3})(?:XC|XL|L?X{0,3})(?:IX|IV|V?I{0,3})$")
_ROMAN_LOWER = frozenset({"i", "v"})
_MARKS = str.maketrans(dict.fromkeys("ʼ’´`′‘", "'"))
_HIDDEN = frozenset({"Cc", "Cf", "Cs", "Co"})


def reworded(
    old: str, new: str, kept: tuple[str, str], context: int, bounds: bool = True
) -> tuple[str, str, tuple[tuple[int, int], ...]] | None:
    before, after = _plain(old), _plain(new)
    was, now = _TERM.findall(before), _TERM.findall(after)
    olds, news = _TERM.findall(_plain(kept[0])), _TERM.findall(_plain(kept[1]))
    changed, flagged = _changed(was, now, olds, news, bounds)
    if not changed:
        return None
    spans = _term_spans(new)
    shown = tuple(spans[at] for at in sorted(flagged) if at < len(spans))
    was_said, now_said = around(before, after, context)
    return was_said, now_said, shown


def _changed(
    was: Sequence[str], now: Sequence[str], olds: Sequence[str], news: Sequence[str], bounds: bool = True
) -> tuple[bool, set[int]]:
    before, after = _terms(was), _terms(now)
    changed_labels = _changed_labels([label for label, _low, _high in before], [label for label, _low, _high in after])
    if not bounds:
        changed_labels -= _BOUNDS
    contexts = _Contexts(was, now, olds, news)
    steps = SequenceMatcher(None, [word.casefold() for word in was], [word.casefold() for word in now], autojunk=False)
    changed, flagged = False, set()
    for kind, start, end, first, last in steps.get_opcodes():
        run, put = was[start:end], now[first:last]
        if kind == "equal" or _spaced(run) == _spaced(put):
            continue
        old_here, new_here = _overlap(before, start, end), _overlap(after, first, last)
        changed_here = (old_here - new_here) + (new_here - old_here)
        labels = set(changed_here) & changed_labels
        meaning = bool(labels)
        telling, marked = contexts.telling(run, put, first)
        if not (meaning or telling):
            continue
        changed = True
        if meaning:
            flagged |= _meaning_flags(after, first, last, labels)
        flagged |= marked
    return changed, flagged


def _terms(words: Sequence[str]) -> list[tuple[str, int, int]]:
    folded = [word.casefold() for word in words]
    found: list[tuple[str, int, int]] = []
    at = 0
    while at < len(folded):
        chosen = _term_at(folded, at)
        if chosen is None:
            at += 1
            continue
        label, length = chosen
        found.append((label, at, at + length))
        at += length
    return found


def _term_at(folded: Sequence[str], at: int) -> tuple[str, int] | None:
    for length in range(min(_LONGEST_PHRASE, len(folded) - at), 0, -1):
        piece = tuple(folded[at : at + length])
        chosen = _PHRASES.get(piece)
        if chosen is None and length == 1:
            chosen = _MEANING.get(piece[0])
        if chosen is not None:
            return chosen, length
    return None


def _changed_labels(before: Sequence[str], after: Sequence[str]) -> set[str]:
    if list(before) == list(after):
        return set()
    return set(before) | set(after)


def _overlap(terms: Sequence[tuple[str, int, int]], start: int, end: int) -> Counter[str]:
    return Counter(label for label, low, high in terms if low < end and high > start)


def _meaning_flags(terms: Sequence[tuple[str, int, int]], start: int, end: int, labels: set[str]) -> set[int]:
    return {
        at
        for label, low, high in terms
        if label in labels and low < end and high > start
        for at in range(max(low, start), min(high, end))
    }


_BOUNDS = frozenset({"at least", "at most", "more than", "less than"})


def _spaced(words: Sequence[str]) -> str:
    return "".join(words).casefold()


class _Contexts:
    def __init__(self, was: Sequence[str], now: Sequence[str], olds: Sequence[str], news: Sequence[str]) -> None:
        self.was = [word for word in was if _is_noun(word)]
        self.now = [word for word in now if _is_noun(word)]
        self.olds = [word for word in olds if _is_noun(word)]
        self.news = [word for word in news if _is_noun(word)]
        self.swapped = _swapped_nouns(self.was, self.now)

    def telling(self, run: Sequence[str], put: Sequence[str], first: int) -> tuple[bool, set[int]]:
        told = bool(self.swapped)
        for word in dict.fromkeys(run):
            if _is_noun(word) and (
                _noun_count(word, self.was) > _noun_count(word, self.news)
                or _noun_count(word, self.was) > _noun_count(word, self.now)
            ):
                told = True
                break
        marked = _swapped_flags(put, first, self.swapped)
        for at, word in enumerate(put):
            if _is_noun(word) and (
                _noun_count(word, self.now) > _noun_count(word, self.olds)
                or _noun_count(word, self.now) > _noun_count(word, self.was)
            ):
                marked.add(first + at)
        if _numbers(put) != _numbers(run):
            told = True
            marked |= _number_flags(run, put, first)
        return told or bool(marked), marked


def _swapped_nouns(old: Sequence[str], new: Sequence[str]) -> set[str]:
    if len(old) < 2 or len(new) < 2:
        return set()
    taken: set[int] = set()
    matched: list[tuple[int, str]] = []
    for word in new:
        found = next((at for at, before in enumerate(old) if at not in taken and _same_stem(before, word)), None)
        if found is not None:
            taken.add(found)
        matched.append((found if found is not None else -1, word))
    positions = [pos for pos, _word in matched if pos >= 0]
    if positions == sorted(positions):
        return set()
    return {word for pos, word in matched if pos >= 0}


def _swapped_flags(put: Sequence[str], first: int, swapped: set[str]) -> set[int]:
    return {first + at for at, word in enumerate(put) if word in swapped}


def _number_flags(run: Sequence[str], put: Sequence[str], first: int) -> set[int]:
    shown = Counter(_number_key(word) for word in run if _number_key(word))
    marked = set()
    for at, word in enumerate(put):
        key = _number_key(word)
        if not key:
            continue
        if shown[key]:
            shown[key] -= 1
        else:
            marked.add(first + at)
    return marked


def _is_noun(word: str) -> bool:
    folded = word.casefold()
    if not word[:1].isupper() or not word.isalpha() or len(word) < _NOUN or _DETERMINER.match(folded):
        return False
    return len(word) > _NOUN or folded not in _SHORT_WORDS


def _noun_count(word: str, nouns: Sequence[str]) -> int:
    return sum(1 for other in nouns if _same_stem(word, other))


def _is_roman(word: str) -> bool:
    match = _ROMAN.match(word)
    if not match or word.casefold() in _ROMAN_NOT:
        return False
    base, suffix = match.groups()
    if suffix:
        base_folded = base.casefold()
        if not (base.isupper() or set(base_folded) <= _ROMAN_LOWER):
            return False
        return bool(_ROMAN_STRICT.match(base.upper()))
    if word.isupper():
        return True
    if len(word) == 1:
        return word.casefold() in _ROMAN_LOWER
    return bool(_ROMAN_STRICT.match(word.upper()))


def _number_key(word: str) -> str:
    folded = word.casefold()
    if _NUMBER.search(folded):
        return folded
    if _is_roman(word):
        return f"roman:{word.upper()}"
    ordinal = _ORDINAL_WORD.match(folded)
    if ordinal:
        return f"ordinal:{ordinal.group('stem')}"
    return folded if _NUMBER_WORD.match(folded) else ""


def _numbers(words: Sequence[str]) -> Counter[str]:
    return Counter(key for word in words if (key := _number_key(word)))


def _plain(text: str) -> str:
    return one_line(_BROKEN.sub(r"\1", text.translate(_MARKS)))


def _term_spans(text: str) -> list[tuple[int, int]]:
    plain, owners = _plain_mapping(text)
    return [(owners[found.start()], owners[found.end() - 1] + 1) for found in _TERM.finditer(plain)]


def _plain_mapping(text: str) -> tuple[str, list[int]]:
    chars, owners = _broken(text.translate(_MARKS))
    words = _words_of(chars, owners)
    plain: list[str] = []
    taken: list[int] = []
    for number, word in enumerate(words):
        if number:
            plain.append(" ")
            taken.append(word[0][1])
        chars_out, owners_out = _visible(word)
        plain.extend(chars_out)
        taken.extend(owners_out)
    return "".join(plain), taken


def _broken(marked: str) -> tuple[list[str], list[int]]:
    chars: list[str] = []
    owners: list[int] = []
    last = 0
    for found in _BROKEN.finditer(marked):
        _take(marked, last, found.start(), chars, owners)
        _take(marked, found.start(1), found.end(1), chars, owners)
        last = found.end()
    _take(marked, last, len(marked), chars, owners)
    return chars, owners


def _take(source: str, start: int, end: int, chars: list[str], owners: list[int]) -> None:
    chars.extend(source[start:end])
    owners.extend(range(start, end))


def _words_of(chars: Sequence[str], owners: Sequence[int]) -> list[list[tuple[str, int]]]:
    words: list[list[tuple[str, int]]] = []
    current: list[tuple[str, int]] = []
    for char, at in zip(chars, owners, strict=True):
        if not char.isspace():
            current.append((char, at))
            continue
        if current:
            words.append(current)
            current = []
    if current:
        words.append(current)
    return words


def _visible(word: Sequence[tuple[str, int]]) -> tuple[list[str], list[int]]:
    plain = [char for char, _at in word if unicodedata.category(char) not in _HIDDEN]
    taken = [at for char, at in word if unicodedata.category(char) not in _HIDDEN]
    return plain, taken


def around(was: str, now: str, context: int) -> tuple[str, str]:
    before, after = was.split(" "), now.split(" ")
    head = next((at for at, pair in enumerate(zip(before, after, strict=False)) if pair[0] != pair[1]), 0)
    ends = zip(reversed(before[head:]), reversed(after[head:]), strict=False)
    tail = next((at for at, pair in enumerate(ends) if pair[0] != pair[1]), 0)
    start, cut = max(0, head - context), max(0, tail - context)
    return _kept(before, start, len(before) - cut), _kept(after, start, len(after) - cut)


def _kept(words: Sequence[str], start: int, end: int) -> str:
    return f"{'… ' if start else ''}{' '.join(words[start:end])}{' …' if end < len(words) else ''}"


def _fold_stem(word: str) -> str:
    return re.sub(r"(.)\1+", r"\1", word.casefold().translate(_FOLD))


def _same_stem(one: str, other: str) -> bool:
    first, second = _fold_stem(one), _fold_stem(other)
    if first == second:
        return True
    longer, shorter = (first, second) if len(first) >= len(second) else (second, first)
    return any(longer.endswith(ending) and _fold_stem(longer[: -len(ending)]) == shorter for ending in _NOUN_ENDINGS)
