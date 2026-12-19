from __future__ import annotations

import re
from collections.abc import Iterator
from dataclasses import dataclass
from datetime import date
from datetime import timedelta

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
_DAYS = re.compile(
    rf"(?<![\d.])(?:(?P<iso>\d{{4}}-\d{{2}}-\d{{2}})"
    rf"|(?P<d>\d{{1,2}})\.\s?(?P<m>\d{{1,2}})\.\s?(?P<y>\d{{4}}|\d{{2}})"
    rf"|(?:(?P<nd>\d{{1,2}})\.?\s*|(?P<mpart>{_PART})\s+)?(?P<month>{_MONTH})\s*(?P<ny>\d{{4}})"
    rf"|(?P<part>{_PART})\s+(?P<py>\d{{4}}))(?!\d)"
)
_FILING = re.compile(
    r"\b(?:eingereicht\w*|einreich\w*|eingebracht\w*|anh(?:ä|ae)ngig\w*|bauansuchen\w*|bauantr\w*|antr(?:a|ä)g\w*"
    r"|ansuchen\w*|baubewilligungsverfahren\w*|filed|submitted|lodged|pending|application\w*)"
)
_PENDING = re.compile(
    r"\b(?:eingereicht\w*|einreich\w*|eingebracht\w*|anh(?:ä|ae)ngig\w*|bauansuchen\w*|bauantr\w*"
    r"|baubewilligungsverfahren|filed|submitted|lodged|pending|application)\b"
)
_TRANSITION = re.compile(r"\b(?:(?:ü|ue)bergang\w*|transitional|transition)\b")
_EDITION_BEFORE = re.compile(r"\b(?:ausgabe|edition|fassung|version|novelle)(?:\s+(?:vom|von|of|from|aus))?\s*$")
_DESIGNATION_BEFORE = re.compile(
    r"(?:richtlinie|\brl|\bnr\.?|§|\babs\.?|\btabelle|\bteil)\s*-?\s*(?:\d+[a-z]?\s*,?\s*)?$"
)
_LISTED_AFTER = re.compile(r"^\s*(?:,|/|oder|or|und|and|bzw\.?|bis|to|-|–)\s*$")
_VALID_FROM_BEFORE = re.compile(
    r"\b(?:seit|ab|since|from|effective|wirksam|in\s+kraft(?:\s+(?:seit|ab))?)(?:\s+(?:dem|der|the))?\s*$"
)
_BEFORE = re.compile(r"\b(?:vor(?:\s+dem)?|before)\s*$")
_AFTER = re.compile(r"\b(?:nach(?:\s+dem)?|after)\s*$")
_CLAUSE_END = re.compile(r"[;?!]|(?<=[a-zäöüß]{4})\.(?=\s+\S)")
_PART_DAYS = {
    "mitte": (7, 1),
    "mid": (7, 1),
    "middle of": (7, 1),
    "ende": (12, 31),
    "late": (12, 31),
    "end of": (12, 31),
}
_PART_READ = {(7, 1): "its middle", (12, 31): "its last day", (1, 1): "its first day"}


@dataclass(frozen=True)
class ProcedureDay:
    day: str
    said: str


@dataclass(frozen=True)
class _Candidate:
    start: int
    end: int
    day: date
    read: str


def _year(text: str) -> int:
    return int(text) + 2000 if len(text) == 2 else int(text)


def _month_day(match: re.Match[str]) -> tuple[date, str]:
    month = _MONTH_STEMS[match["month"][:3]]
    year = int(match["ny"])
    if match["nd"]:
        return date(year, month, int(match["nd"])), ""
    if match["mpart"] in {"mitte", "mid", "middle of"}:
        return date(year, month, 15), "its middle"
    if match["mpart"] in {"ende", "late", "end of"}:
        following = date(year + month // 12, month % 12 + 1, 1)
        return following - timedelta(days=1), "its last day"
    return date(year, month, 1), "its first day"


def _read(match: re.Match[str]) -> tuple[date, str] | None:
    try:
        if match["iso"]:
            return date.fromisoformat(match["iso"]), ""
        if match["y"]:
            return date(_year(match["y"]), int(match["m"]), int(match["d"])), ""
        if match["month"]:
            return _month_day(match)
        month, day = _PART_DAYS.get(match["part"], (1, 1))
        return date(int(match["py"]), month, day), _PART_READ[(month, day)]
    except ValueError:
        return None


def _candidates(text: str) -> Iterator[_Candidate]:
    edition_end = -1
    for match in _DAYS.finditer(text):
        before = text[: match.start()]
        listed = edition_end >= 0 and _LISTED_AFTER.match(text[edition_end : match.start()]) is not None
        if listed or _EDITION_BEFORE.search(before) or _DESIGNATION_BEFORE.search(before):
            edition_end = match.end()
            continue
        edition_end = -1
        read = _read(match)
        if read is None or _VALID_FROM_BEFORE.search(before):
            continue
        day, how = read
        if earlier := _BEFORE.search(before):
            yield _Candidate(earlier.start(), match.end(), day - timedelta(days=1), "the day before")
        elif later := _AFTER.search(before):
            yield _Candidate(later.start(), match.end(), day + timedelta(days=1), "the day after")
        else:
            yield _Candidate(match.start(), match.end(), day, how)


def _clause_of(text: str, at: int) -> tuple[int, int]:
    start, end = 0, len(text)
    for stop in _CLAUSE_END.finditer(text):
        if stop.start() < at:
            start = stop.end()
        else:
            end = stop.start()
            break
    return start, end


def _distance(text: str, candidate: _Candidate) -> int | None:
    start, end = _clause_of(text, candidate.start)
    gaps = [
        max(candidate.start - filing.end(), filing.start() - candidate.end, 0)
        for filing in _FILING.finditer(text, start, end)
    ]
    return min(gaps) if gaps else None


def asks_pending(question: str) -> bool:
    text = (question or "").lower()
    return _PENDING.search(text) is not None or _TRANSITION.search(text) is not None


def procedure_day(question: str) -> ProcedureDay | None:
    text = (question or "").lower()
    tied = [
        (distance, candidate) for candidate in _candidates(text) if (distance := _distance(text, candidate)) is not None
    ]
    if not tied:
        return None
    _, best = min(tied, key=lambda pair: (pair[0], pair[1].start))
    said = (question or "")[best.start : best.end]
    return ProcedureDay(best.day.isoformat(), f"{said}, {best.read}" if best.read else said)
