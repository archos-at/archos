from __future__ import annotations

import re
from collections.abc import Iterator
from collections.abc import Sequence
from dataclasses import dataclass
from dataclasses import field
from datetime import date
from datetime import timedelta

from agent.knowledge.law_lookup.as_of import today

_WORD = re.compile(r"[^\W_]+")
_MONTH_STEMS = {
    "jän": 1,
    "jae": 1,
    "jan": 1,
    "feb": 2,
    "mär": 3,
    "mae": 3,
    "mrz": 3,
    "mar": 3,
    "apr": 4,
    "mai": 5,
    "may": 5,
    "jun": 6,
    "jul": 7,
    "aug": 8,
    "sep": 9,
    "okt": 10,
    "oct": 10,
    "nov": 11,
    "dez": 12,
    "dec": 12,
}
_MONTH = (
    r"(?:jänner|jaenner|januar|january|feber|februar|february|märz|maerz|march|april|mai|may|juni|june|juli|july"
    r"|august|september|oktober|october|november|dezember|december"
    r"|jän|jan|feb|mär|mrz|mar|apr|jun|jul|aug|sept|sep|okt|oct|nov|dez|dec)(?![a-zäöü])\.?"
)
_PART = r"(?:mitte|anfang|ende|mid|early|late|middle of|beginning of|end of)"
_SEASON = r"(?:frühjahr|frühling|fruehjahr|fruehling|sommer|herbst|winter|spring|summer|autumn)"
_ENGLISH_MONTH = r"(?:january|february|march|april|may|june|july|august|september|october|november|december)"
_ENGLISH_ONLY_MONTHS = frozenset(("january", "february", "march", "may", "june", "july", "october", "december"))
_DAYS = re.compile(
    rf"(?<![\d./])(?:(?P<iso>\d{{4}}-\d{{2}}-\d{{2}})"
    rf"|(?P<d>\d{{1,2}})\.\s?(?P<m>\d{{1,2}})\.\s?(?P<y>\d{{4}}|\d{{2}})"
    rf"|(?P<emonth>{_ENGLISH_MONTH})\s+(?P<eday>\d{{1,2}})(?:st|nd|rd|th)?,?\s+(?P<ey>\d{{4}}|\d{{2}})"
    rf"|(?:(?P<nd>\d{{1,2}})\.?\s*|(?P<mpart>{_PART})\s+)?(?P<month>{_MONTH})\s*(?P<ny>\d{{4}}|\d{{2}})"
    rf"|(?P<part>{_PART})\s+(?P<py>\d{{4}}|\d{{2}})"
    rf"|(?P<season>{_SEASON})\s+(?P<sy>\d{{4}}|\d{{2}})(?:/(?:\d{{2}}|\d{{4}}))?"
    rf"|\b(?:jahr|jahre)\s+(?P<jy>\d{{2}})"
    rf"|(?P<mm>\d{{1,2}})/(?P<my>\d{{4}}|\d{{2}})"
    rf"|(?P<year>(?:19|20)\d{{2}}))(?![\d/])"
)
_DAY_MONTH = r"(?:0?[1-9]|[12]\d|3[01])\.\s?(?:0?[1-9]|1[0-2])"
_NO_YEAR = re.compile(
    rf"(?<![\w./])(?:(?P<numeric>{_DAY_MONTH}\.?)|"
    rf"(?P<named>(?:0?[1-9]|[12]\d|3[01])\.?\s*{_MONTH})|"
    rf"(?P<english>{_ENGLISH_MONTH}\s+(?:0?[1-9]|[12]\d|3[01]))|"
    rf"(?:im|vom|seit|ab|bis|anfang|mitte|ende|since|until)\s+{_MONTH})"
    r"(?=(?:st|nd|rd|th)?(?![a-zäöü]))(?!\d)(?!\.(?=[\d.]))(?!\s*\d)"
)
_PAREN = re.compile(r"\([^()]*\)|\[[^\[\]]*\]|\{[^{}]*\}")
_PRE_WORDS = frozenset(
    (
        "am",
        "an",
        "im",
        "in",
        "vom",
        "von",
        "zum",
        "zur",
        "seit",
        "ab",
        "bis",
        "aus",
        "für",
        "fuer",
        "per",
        "on",
        "by",
        "since",
        "until",
        "after",
        "before",
        "from",
        "of",
        "um",
        "zwischen",
    )
)
_PRE_ARTICLES = frozenset(("dem", "der", "den", "die", "das", "the", "einem", "einer", "einen"))
_PRE_ARTICLE_HEADS = frozenset(
    ("nach", "vor", "seit", "ab", "von", "vom", "zu", "zum", "zur", "in", "im", "an", "am", "für", "fuer")
)
_PRE_SKIP = _PRE_ARTICLES | frozenset(
    (
        "spätestens",
        "spaetestens",
        "längstens",
        "laengstens",
        "höchstens",
        "hoechstens",
        "maximal",
        "etwa",
        "rund",
        "circa",
        "ca",
        "ungefähr",
        "ungefaehr",
        "und",
        "oder",
        "wurde",
        "wurden",
        "worden",
        "ist",
        "sind",
        "war",
        "waren",
        "wird",
        "werden",
    )
)
_PRE_FILING = re.compile(
    r"^(?:eingereicht\w*|einreich\w*|eingebracht\w*|gestellt|beantragt|filed|submitted|lodged|"
    r"\w*ansuchen\w*|\w*antr(?:a|ä)g\w*)$"
)
_OPEN_BRACKET = re.compile(r"[(\[{][\s\S]*$")
_TIME_AFTER = re.compile(r"^\s*uhr\b")
_TIME_HEAD = re.compile(
    r"^\s*(?:bis|[-–—])\s*(?:(?:ca\.?|zirka\.?|circa|etwa|rund|ungefähr|ungefaehr)\s*)*"
    r"(?P<hour>\d{1,2})(?P<clock>[:.](?P<minute>\d{2}))?\s*(?P<uhr>uhr\b)?"
)
_MONTHS_AS_TEXT = frozenset(f"{month:02d}" for month in range(1, 13))
_UNIT_AFTER = re.compile(
    r"^\s*(?:"
    r"%|‰|°|"
    r"(?:m|cm|mm|km|dm|qm|kg|g|mg|t|h|min|s|l|ml|ha|kw|mw|gw|kwh|mwh|gwh|kwp|mwp|m²|m2|m3|cbm|"
    r"std|sek|stk|stück|stueck)(?![a-zäöüß])|"
    r"[a-zäöüß0-9²³]*(?:meter|metern|liter|litern|gramm|tonne|tonnen|hektar|grad|prozent|promille|"
    r"stunde|stunden|minute|minuten|sekunde|sekunden|watt|wattstunde|wattstunden)(?![a-zäöüß])"
    r")"
)
_REFERENCE_BEFORE = re.compile(
    r"(?:"
    r"\b(?:punkt|pkt|abschnitt|unterabschnitt|uabs|unterabs|abs|absatz|ziffer|ziff|z|litera|lit|kapitel|tabelle|anhang|nr|nummer|"
    r"paragraph|art|artikel|aktenzahl|aktenzeichen|geschäftszahl|geschaeftszahl|gz|zahl|breite|version|fassung|"
    r"richtlinie|rl|gemäß|gemass|laut)\b\.?"
    r"|§+(?:\s*§+)*"
    r")(?:\s+von)?[\s,:-]*$"
)
_SEASONS = {"früh": (3, 5), "frue": (3, 5), "spri": (3, 5), "somm": (6, 8), "summ": (6, 8), "herb": (9, 11)}
_SEASONS |= {"autu": (9, 11), "wint": (12, 14)}
_YEAR_BEFORE = re.compile(r"\b(?:aus|vom|von|am|im|in|jahre?|from|of|on|year|seit|since|ab|bis|until|by)\s*$")
_APPLICATION_NOUN = r"(?:\w*(?<!be)antr(?:a|ä)g\w*|\w*beantr(?:a|ä)g(?:ung|ens)\w*)"
_FILING = re.compile(
    rf"\b(?:eingereicht\w*|einreich\w*|eingebracht\w*|anh(?:ä|ae)ngig\w*|\w*ansuchen\w*|{_APPLICATION_NOUN}"
    r"|baubewilligungsverfahren\w*|filed|submitted|lodged|pending|application\w*)"
)
_EVENT = re.compile(
    r"\b(?:bescheid\w*|kundmachung\w*|kundgemacht\w*|verhandlung\w*|verhandelt\w*|baubeginn\w*|fertigstellung\w*"
    r"|fertiggestellt\w*|inkrafttreten\w*|bewilligt\w*|baubewilligung(?!s(?:verfahren|antr(?:a|ä)g|ansuchen))\w*"
    r"|genehmigt\w*|zugestellt\w*|decision\w*|decided|hearing\w*|published|completion|completed)"
)
_PENDING = re.compile(
    rf"\b(?:eingereicht\w*|einreich\w*|eingebracht\w*|beantragt\w*(?=\s+(?:\w*ansuchen\w*|{_APPLICATION_NOUN})\b)|"
    rf"gestellt\w*(?=\s+(?:\w*ansuchen\w*|{_APPLICATION_NOUN})\b)|anh(?:ä|ae)ngig\w*|"
    rf"\w*ansuchen\w*|{_APPLICATION_NOUN}|baubewilligungsverfahren|filed|submitted|lodged|pending|application)\b"
)
_TRANSITION = re.compile(r"\b(?:(?:ü|ue)bergang\w*|transitional|transition)\b")
_EDITION_BEFORE = re.compile(
    r"(?:\bausgabe|\bedition|\bfassung|\bversion|\bnovelle|richtlinie|\brl|\boib)(?:[\s-]*\d+[a-z]?)?[\s,]*"
    r"(?:\(|\b(?:vom|von|aus|of|from)\b)?\s*$"
)
_LISTED_AFTER = re.compile(r"^\s*(?:,|/|oder|or|und|and|bzw\.?|bis|to|-|–)\s*$")
_VALID_FROM_BEFORE = re.compile(
    r"\b(?:seit|ab|since|from|effective|wirksam|in\s+kraft(?:\s+(?:seit|ab))?)(?:\s+(?:dem|der|the))?\s*$"
)
_DEADLINE = r"(?:spätestens|spaetestens|längstens|laengstens|höchstens|hoechstens|maximal)"
_DEADLINE_LEAD = rf"(?:(?:bis(?:\s+{_DEADLINE})?|{_DEADLINE})(?:\s+(?:am|zum))?)"
_SHIFTS = (
    (re.compile(r"\b(?:vor(?:\s+dem)?|before)\s*$"), -1, "the day before"),
    (re.compile(r"\b(?:nach(?:\s+dem)?|after)\s*$"), 1, "the day after"),
    (re.compile(rf"\b(?:{_DEADLINE_LEAD}|until|by|no\s+later\s+than)\s*$"), 0, ""),
)
_EFFECT = re.compile(
    r"\b(?:gelt\w*|gilt|gelten|galt|gültig\w*|gueltig\w*|anwendbar\w*|anzuwend\w*|maßgeblich\w*|"
    r"massgeblich\w*|wirksam|in\s+kraft|effective|valid|applies|apply)\b"
)
_ADJECTIVAL_EFFECT = re.compile(r"^(?:geltend|gültig|gueltig)\w+$")
_PROCEDURE_NOUN = rf"(?:\w*ansuchen\w*|{_APPLICATION_NOUN})"
_PENDING_VERB = re.compile(
    r"\b(?:eingereicht\w*|einreich\w*|eingebracht\w*|"
    rf"(?:beantragt|gestellt)\w*(?=\s+{_PROCEDURE_NOUN}\b)|anh(?:ä|ae)ngig\w*|"
    r"filed|submitted|lodged|pending)\b"
)
_SCOPE = re.compile(r"\b(?:für|fuer|mit|an|bei|beim|gegenüber|gegenueber|von|unter)\b")
_OBJECT_DET = r"(?:der|die|das|den|dem|einer|eines|einem|einen|eine|ein|des)"
_OBJECT_STEM = r"(?:erlang|erteil|erheb|erwirk|beantrag|ausstell|einhol|genehmig|erwerb|erhalt)"
_OBJECT_ACTION = rf"{_OBJECT_STEM}(?:ung(?:s|en)?|ens|s|en)?"
_OBJECT_WORD = (
    rf"(?!(?:{_OBJECT_DET})\b)"
    r"(?![a-zäöüß]*(?:ung|heit|keit|schaft|nis|tum|ling)\b)[a-zäöüß]+"
)
_OBJECT_HEAD = (
    r"(?:auf|um|zur|zu\s+dem\s+zweck(?:e|es)?(?:\s+(?:der|des))?|zu|für|fuer|zwecks|betreffend|wegen|"
    r"hinsichtlich|ueber|über|zum(?:\s+zweck(?:e|es)?(?:\s+(?:der|des))?)?)"
)
_OBJECT_REST = (
    rf"(?:\s+{_OBJECT_WORD})*"
    rf"(?:\s+{_OBJECT_ACTION}(?:\s+{_OBJECT_DET})?)?"
    rf"(?:\s+{_OBJECT_WORD})*"
)
_OBJECT_PHRASE = re.compile(rf"^\s*{_OBJECT_HEAD}\b(?:\s+{_OBJECT_DET})?{_OBJECT_REST}\s*$")
_GENITIVE_OBJECT = re.compile(rf"^\s+{_OBJECT_DET}{_OBJECT_REST}\s*$")
_OBJECT_BLOCKED = re.compile(
    r"\b(?:widerruf\w*|nichtigerklärung\w*|nichtigerklaerung\w*|nichtigkeitserklärung\w*|"
    r"grundlage\w*|grund(?:e|es|en)?|gründe(?:s|n)?|basis\w*|aufhebung\w*|verlängerung\w*|verlaengerung\w*|"
    r"vorlage\w*|einsicht\w*|nachweis\w*|verkauf\w*|bau(?:e?s|ten?)?)\b"
)
_OPEN_SHIFT = re.compile(r"\b(?:vor|nach|before|after)(?:\s+(?:dem|der|the))?(?:\s+jahre?)?\s*$")
LATEST = "the latest day it can be; an earlier filing can fall under an earlier edition"
_ABBREV_GUARD = (
    r"(?<!ziff)(?<!inkl)(?<!evtl)(?<!ggf)(?<!bzw)(?<!usw)(?<!vgl)"
    r"(?<!uabs)(?<!unterabs)(?<!insb)(?<!allg)(?<!bspw)(?<!zzgl)(?<!einschl)"
    r"(?<!abgb)(?<!stgb)(?<!stpo)(?<!asvg)(?<!estg)(?<!ustg)(?<!eheg)"
    r"(?<!urhg)(?<!vwgh)(?<!eugh)(?<!vfgg)(?<!vwgg)(?<!egvg)(?<!aktg)(?<!gewo)(?<!gmbhg)"
    r"(?<!kschg)(?<!finstg)(?<!bl)(?<!sept)(?<!vfslg)(?<!idgf)(?<!aufl)(?<!hrsg)"
    r"(?<!abs)(?<!pkt)(?<!nr)(?<!lit)(?<!art)(?<![a-zäöüß]z)(?<!ca)(?<!max)(?<!min)"
    r"(?<!tel)(?<!str)(?<!rd)(?<!hr)(?<!dr)(?<!prof)(?<!jän)(?<!jan)(?<!feb)(?<!mär)(?<!mrz)"
    r"(?<!mar)(?<!apr)(?<!jun)(?<!jul)(?<!aug)(?<!sep)(?<!okt)(?<!oct)(?<!nov)(?<!dez)(?<!dec)"
)
_CLAUSE_END = re.compile(rf"[;?!]|{_ABBREV_GUARD}(?<=[a-zäöüß])\.(?=\s+\S)|(?<=\d)\.(?=\s+(?!{_MONTH})\S)")
_SEGMENT_END = re.compile(rf"[,;?!]|{_ABBREV_GUARD}(?<=[a-zäöüß])\.(?=\s+\S)|(?<=\d)\.(?=\s+(?!{_MONTH})\S)")
_BREAK = re.compile(r"[,:()]")
_DETACHED = 1000
_YEAR_PARTS = {"anfang": (1, 3), "early": (1, 3), "beginning of": (1, 3), "mitte": (4, 9), "mid": (4, 9)}
_YEAR_PARTS |= {"middle of": (4, 9), "ende": (10, 12), "late": (10, 12), "end of": (10, 12)}
_MONTH_PARTS = {"anfang": (1, 10), "early": (1, 10), "beginning of": (1, 10), "mitte": (11, 20), "mid": (11, 20)}
_MONTH_PARTS |= {"middle of": (11, 20), "ende": (21, 31), "late": (21, 31), "end of": (21, 31)}

AN_EDITION = "an edition"
NOT_A_DAY = "not a valid date"
TOOK_EFFECT = "the day something took effect, not the filing"
NO_YEAR = "no year"
NO_DAY = "no day, only a year"
NO_PROCEDURE = "not tied to the application"
ANOTHER_DAY = "further from the application than the day read"


@dataclass(frozen=True)
class ProcedureDay:
    day: str
    said: str
    last: str = ""


@dataclass(frozen=True)
class Unread:
    said: str
    why: str
    at: int = field(default=0, compare=False)


@dataclass(frozen=True)
class ProcedureReading:
    day: ProcedureDay | None
    unread: tuple[Unread, ...]


@dataclass(frozen=True)
class _Candidate:
    start: int
    end: int
    first: date
    last: date
    shift: str = ""


def _month_end(year: int, month: int) -> date:
    return date(year + month // 12, month % 12 + 1, 1) - timedelta(days=1)


def _year(text: str, now: date) -> int:
    if len(text) != 2:
        return int(text)
    year = 2000 + int(text)
    return year if year <= now.year else year - 100


def _month_span(match: re.Match[str], now: date) -> tuple[date, date] | None:
    year, month = _year(match["ny"], now), _MONTH_STEMS[match["month"][:3]]
    if match["nd"]:
        day = date(year, month, int(match["nd"]))
        return day, day
    end = _month_end(year, month)
    first, last = _MONTH_PARTS.get(match["mpart"] or "", (1, end.day))
    return date(year, month, first), date(year, month, min(last, end.day))


def _whole_month(year: int, month: int) -> tuple[date, date]:
    if not 1 <= month <= 12:
        raise ValueError("month out of range")
    return date(year, month, 1), _month_end(year, month)


def _span(match: re.Match[str], now: date) -> tuple[date, date] | None:
    if match["iso"]:
        day = date.fromisoformat(match["iso"])
        return day, day
    if match["y"]:
        day = date(_year(match["y"], now), int(match["m"]), int(match["d"]))
        return day, day
    if match["emonth"]:
        day = date(_year(match["ey"], now), _MONTH_STEMS[match["emonth"][:3]], int(match["eday"]))
        return day, day
    if match["month"]:
        return _month_span(match, now)
    if match["season"]:
        year, (first, last) = _year(match["sy"], now), _SEASONS[match["season"][:4]]
        return date(year, first, 1), _month_end(year, last)
    if match["mm"]:
        return _whole_month(_year(match["my"], now), int(match["mm"]))
    if match["jy"]:
        year = _year(match["jy"], now)
        return date(year, 1, 1), date(year, 12, 31)
    if match["year"]:
        return date(int(match["year"]), 1, 1), date(int(match["year"]), 12, 31)
    first, last = _YEAR_PARTS[match["part"]]
    year = _year(match["py"], now)
    return date(year, first, 1), _month_end(year, last)


def _shifted(text: str, match: re.Match[str], first: date, last: date) -> _Candidate:
    before = text[: match.start()]
    for words, step, said in _SHIFTS:
        if shift := words.search(before):
            day = first - timedelta(days=1) if step < 0 else last + timedelta(days=step)
            return _Candidate(shift.start(), match.end(), day, day, said or LATEST)
    return _Candidate(match.start(), match.end(), first, last)


def _silent(match: re.Match[str], before: str) -> bool:
    return (match["year"] or match["mm"] or match["jy"]) is not None and _YEAR_BEFORE.search(before) is None


def _segment_of(text: str, at: int) -> tuple[int, int]:
    start, end = 0, len(text)
    for stop in _SEGMENT_END.finditer(text):
        if stop.start() < at:
            start = stop.end()
        else:
            end = stop.start()
            break
    return start, end


def _effect_of(local: str) -> re.Match[str] | None:
    return next(
        (effect for effect in _EFFECT.finditer(local) if _ADJECTIVAL_EFFECT.fullmatch(effect.group(0)) is None),
        None,
    )


def _took_effect(text: str, match: re.Match[str]) -> bool:
    before = text[: match.start()]
    if _VALID_FROM_BEFORE.search(before) is None:
        return False
    start, end = _segment_of(text, match.start())
    local = text[start:end]
    if _FILING.search(local) is None:
        return True
    if _PENDING_VERB.search(local) is None:
        return _EFFECT.search(local) is not None
    effect = _effect_of(local)
    if effect is None:
        return False
    date_end = match.end() - start
    later_effect = next((hit.start() for hit in _EFFECT.finditer(local) if hit.start() >= date_end), len(local))
    if any(
        date_end <= hit.start() < later_effect and _SCOPE.search(local[date_end : hit.start()]) is None
        for hit in _PENDING_VERB.finditer(local)
    ):
        return False
    indicators = [hit.start() for hit in _FILING.finditer(local)]
    return any(scope.end() <= min(indicators) for scope in _SCOPE.finditer(local))


def _shift_of(before: str) -> re.Match[str] | None:
    for words, _, _ in _SHIFTS:
        if found := words.search(before):
            return found
    return None


def _silent_dates(match: re.Match[str], before: str, said: str) -> tuple[Unread, ...] | None:
    open_shift = _OPEN_SHIFT.search(before)
    if open_shift is not None and (match["year"] or match["jy"]):
        return (Unread(said[open_shift.start() : match.end()], NO_DAY, open_shift.start()),)
    if not _silent(match, before):
        return None
    shift = _shift_of(before)
    if shift is None:
        return ()
    return (Unread(said[shift.start() : match.end()], NO_DAY, shift.start()),)


def _dates(text: str, said: str, now: date) -> Iterator[_Candidate | Unread]:
    edition_end = -1
    for match in _DAYS.finditer(text):
        before, words = text[: match.start()], said[match.start() : match.end()]
        if (
            match["month"] in _ENGLISH_ONLY_MONTHS
            and match["ny"] is not None
            and len(match["ny"]) == 2
            and 1 <= int(match["ny"]) <= 31
        ):
            continue
        if _dotted_reference(text, match):
            continue
        if (edition_end >= 0 and _LISTED_AFTER.match(text[edition_end : match.start()])) or _EDITION_BEFORE.search(
            before
        ):
            edition_end = match.end()
            yield Unread(words, AN_EDITION, match.start())
            continue
        edition_end = -1
        if (silent := _silent_dates(match, before, said)) is not None:
            yield from silent
            continue
        try:
            span = _span(match, now)
        except ValueError:
            yield Unread(words, NOT_A_DAY, match.start())
            continue
        if span is None:
            yield Unread(words, NOT_A_DAY, match.start())
            continue
        if _took_effect(text, match):
            yield Unread(words, TOOK_EFFECT, match.start())
            continue
        yield _shifted(text, match, *span)


def _pre_date(before: str) -> bool:
    cleaned = before
    while _PAREN.search(cleaned):
        cleaned = _PAREN.sub(" ", cleaned)
    cleaned = _OPEN_BRACKET.sub(" ", cleaned)
    words = _WORD.findall(cleaned)
    index = len(words) - 1
    while index >= 0 and (words[index] in _PRE_SKIP or words[index].isdigit()):
        index -= 1
    if index < 0:
        return False
    word = words[index]
    if word in _PRE_WORDS or _PRE_FILING.fullmatch(word):
        return True
    return word in _PRE_ARTICLE_HEADS and any(item in _PRE_ARTICLES for item in words[index + 1 :])


def _time_range(after: str) -> bool:
    head = _TIME_HEAD.match(after)
    if head is None:
        return False
    if head["uhr"] is not None:
        return True
    if head["clock"] is not None and head["clock"].startswith(":"):
        return True
    return head["minute"] is not None and head["minute"] not in _MONTHS_AS_TEXT


def _yearless_date(text: str, hit: re.Match[str]) -> bool:
    if hit.group("numeric") is None:
        return True
    before = text[: hit.start()]
    if not _pre_date(before):
        return False
    after = text[hit.end() :]
    return _TIME_AFTER.match(after) is None and not _time_range(after) and _UNIT_AFTER.match(after) is None


def _dotted_reference(text: str, match: re.Match[str]) -> bool:
    if match["d"] is None or match["y"] is None or len(match["y"]) != 2:
        return False
    before, after = text[: match.start()], text[match.end() :]
    return _REFERENCE_BEFORE.search(before) is not None or _UNIT_AFTER.match(after) is not None


def _without_year(text: str, said: str, found: list[_Candidate | Unread]) -> list[Unread]:
    taken = [
        (item.start, item.end) if isinstance(item, _Candidate) else (item.at, item.at + len(item.said))
        for item in found
    ]
    return [
        Unread(said[hit.start() : hit.end()], NO_YEAR, hit.start())
        for hit in _NO_YEAR.finditer(text)
        if _yearless_date(text, hit)
        and not any(start <= hit.start() < end or hit.start() <= start < hit.end() for start, end in taken)
    ]


def _clause_of(text: str, at: int) -> tuple[int, int]:
    start, end = 0, len(text)
    for stop in _CLAUSE_END.finditer(text):
        if stop.start() < at:
            start = stop.end()
        else:
            end = stop.start()
            break
    return start, end


def _object_of_filing(text: str, event: re.Match[str], filings: Sequence[re.Match[str]]) -> bool:
    if not event.group(0).startswith("baubewilligung"):
        return False
    for filing in filings:
        if filing.end() > event.start():
            continue
        gap = text[filing.end() : event.start()]
        if _OBJECT_BLOCKED.search(gap) is not None:
            continue
        if _OBJECT_PHRASE.fullmatch(gap) is not None:
            return True
        filing_text = text[filing.start() : filing.end()]
        if ("beantragung" in filing_text or "beantragens" in filing_text) and _GENITIVE_OBJECT.fullmatch(gap):
            return True
    return False


def _anchor(text: str, candidate: _Candidate) -> tuple[int, re.Match[str], bool] | None:
    start, end = _clause_of(text, candidate.start)
    filings = list(_FILING.finditer(text, start, end))
    anchors = [(hit, True) for hit in filings]
    anchors += [(hit, False) for hit in _EVENT.finditer(text, start, end) if not _object_of_filing(text, hit, filings)]
    scored = []
    for hit, filing in anchors:
        gap = text[hit.end() : candidate.start] if hit.end() <= candidate.start else text[candidate.end : hit.start()]
        scored.append((len(gap) + (_DETACHED if _BREAK.search(gap) else 0), hit, filing))
    return min(scored, key=lambda item: (item[0], not item[2]), default=None)


def _said(question: str, candidate: _Candidate) -> str:
    words = question[candidate.start : candidate.end]
    return f"{words}, {candidate.shift}" if candidate.shift else words


def _chosen(question: str, text: str, candidates: list[_Candidate]) -> tuple[ProcedureDay | None, list[Unread]]:
    unread: list[Unread] = []
    tied: list[tuple[int, _Candidate]] = []
    for candidate in candidates:
        anchor = _anchor(text, candidate)
        if anchor is None:
            unread.append(Unread(_said(question, candidate), NO_PROCEDURE, candidate.start))
        elif not anchor[2]:
            event = question[anchor[1].start() : anchor[1].end()]
            unread.append(Unread(_said(question, candidate), f"the day of the {event}", candidate.start))
        else:
            tied.append((anchor[0], candidate))
    if not tied:
        return None, unread
    _, best = min(tied, key=lambda pair: (pair[0], pair[1].start))
    unread += [Unread(_said(question, other), ANOTHER_DAY, other.start) for _, other in tied if other is not best]
    last = best.last.isoformat() if best.last != best.first else ""
    return ProcedureDay(best.first.isoformat(), _said(question, best), last), unread


def asks_pending(question: str) -> bool:
    text = (question or "").lower()
    return _PENDING.search(text) is not None or _TRANSITION.search(text) is not None


def read_procedure(question: str, now: date | None = None) -> ProcedureReading | None:
    said = question or ""
    text = said.lower()
    if len(text) != len(said) or _FILING.search(text) is None:
        return None
    found: list[_Candidate | Unread] = list(_dates(text, said, now or today()))
    found += _without_year(text, said, found)
    candidates = [item for item in found if isinstance(item, _Candidate)]
    day, unread = _chosen(said, text, candidates)
    skipped = [item for item in found if isinstance(item, Unread)]
    return ProcedureReading(day, tuple(sorted([*skipped, *unread], key=lambda item: item.at)))


def procedure_day(question: str, now: date | None = None) -> ProcedureDay | None:
    reading = read_procedure(question, now)
    return reading.day if reading else None
