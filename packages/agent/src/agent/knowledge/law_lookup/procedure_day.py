from __future__ import annotations

import re
from collections.abc import Iterator
from dataclasses import dataclass
from dataclasses import field
from datetime import date
from datetime import timedelta

from agent.knowledge.law_lookup.as_of import today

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
    rf"|(?:(?P<nd>\d{{1,2}})\.?\s*|(?P<mpart>{_PART})\s+)?(?P<month>{_MONTH})\s*(?P<ny>\d{{4}}|\d{{2}})"
    rf"|(?P<part>{_PART})\s+(?P<py>\d{{4}}))(?!\d)"
)
_FILING = re.compile(
    r"\b(?:eingereicht\w*|einreich\w*|eingebracht\w*|anh(?:ä|ae)ngig\w*|bauansuchen\w*|bauantr\w*|antr(?:a|ä)g\w*"
    r"|ansuchen\w*|baubewilligungsverfahren\w*|filed|submitted|lodged|pending|application\w*)"
)
_EVENT = re.compile(
    r"\b(?:bescheid\w*|kundmachung\w*|kundgemacht\w*|verhandlung\w*|verhandelt\w*|baubeginn\w*|fertigstellung\w*"
    r"|fertiggestellt\w*|inkrafttreten\w*|bewilligt\w*|baubewilligung(?!sverfahren)\w*|genehmigt\w*|zugestellt\w*"
    r"|decision\w*|decided|hearing\w*|published|completion|completed)"
)
_PENDING = re.compile(
    r"\b(?:eingereicht\w*|einreich\w*|eingebracht\w*|anh(?:ä|ae)ngig\w*|bauansuchen\w*|bauantr\w*"
    r"|baubewilligungsverfahren|filed|submitted|lodged|pending|application)\b"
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
_FILED_AFTER = re.compile(r"^\s*(?:anh(?:ä|ae)ngig|eingereicht|eingebracht|pending|filed)")
_BEFORE = re.compile(r"\b(?:vor(?:\s+dem)?|before)\s*$")
_AFTER = re.compile(r"\b(?:nach(?:\s+dem)?|after)\s*$")
_CLAUSE_END = re.compile(r"[;?!]|(?<=[a-zäöüß]{4})\.(?=\s+\S)")
_BREAK = re.compile(r"[,:()]")
_DETACHED = 1000
_YEAR_PARTS = {"anfang": (1, 3), "early": (1, 3), "beginning of": (1, 3), "mitte": (4, 9), "mid": (4, 9)}
_YEAR_PARTS |= {"middle of": (4, 9), "ende": (10, 12), "late": (10, 12), "end of": (10, 12)}
_MONTH_PARTS = {"anfang": (1, 10), "early": (1, 10), "beginning of": (1, 10), "mitte": (11, 20), "mid": (11, 20)}
_MONTH_PARTS |= {"middle of": (11, 20), "ende": (21, 31), "late": (21, 31), "end of": (21, 31)}

AN_EDITION = "an edition"
NOT_A_DAY = "not a valid date"
TOOK_EFFECT = "the day something took effect, not the filing"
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
    if len(match["ny"]) == 2 and not match["nd"]:
        return None
    year, month = _year(match["ny"], now), _MONTH_STEMS[match["month"][:3]]
    if match["nd"]:
        day = date(year, month, int(match["nd"]))
        return day, day
    end = _month_end(year, month)
    first, last = _MONTH_PARTS.get(match["mpart"] or "", (1, end.day))
    return date(year, month, first), date(year, month, min(last, end.day))


def _span(match: re.Match[str], now: date) -> tuple[date, date] | None:
    if match["iso"]:
        day = date.fromisoformat(match["iso"])
        return day, day
    if match["y"]:
        day = date(_year(match["y"], now), int(match["m"]), int(match["d"]))
        return day, day
    if match["month"]:
        return _month_span(match, now)
    first, last = _YEAR_PARTS[match["part"]]
    year = int(match["py"])
    return date(year, first, 1), _month_end(year, last)


def _shifted(text: str, match: re.Match[str], first: date, last: date) -> _Candidate:
    before = text[: match.start()]
    if earlier := _BEFORE.search(before):
        return _Candidate(earlier.start(), match.end(), first - timedelta(days=1), first - timedelta(days=1), "before")
    if later := _AFTER.search(before):
        return _Candidate(later.start(), match.end(), last + timedelta(days=1), last + timedelta(days=1), "after")
    return _Candidate(match.start(), match.end(), first, last)


def _dates(text: str, said: str, now: date) -> Iterator[_Candidate | Unread]:
    edition_end = -1
    for match in _DAYS.finditer(text):
        before, words = text[: match.start()], said[match.start() : match.end()]
        if (edition_end >= 0 and _LISTED_AFTER.match(text[edition_end : match.start()])) or _EDITION_BEFORE.search(
            before
        ):
            edition_end = match.end()
            yield Unread(words, AN_EDITION, match.start())
            continue
        edition_end = -1
        try:
            span = _span(match, now)
        except ValueError:
            yield Unread(words, NOT_A_DAY, match.start())
            continue
        if span is None:
            continue
        if _VALID_FROM_BEFORE.search(before) and not _FILED_AFTER.match(text[match.end() :]):
            yield Unread(words, TOOK_EFFECT, match.start())
            continue
        yield _shifted(text, match, *span)


def _clause_of(text: str, at: int) -> tuple[int, int]:
    start, end = 0, len(text)
    for stop in _CLAUSE_END.finditer(text):
        if stop.start() < at:
            start = stop.end()
        else:
            end = stop.start()
            break
    return start, end


def _anchor(text: str, candidate: _Candidate) -> tuple[int, re.Match[str], bool] | None:
    start, end = _clause_of(text, candidate.start)
    anchors = [(hit, True) for hit in _FILING.finditer(text, start, end)]
    anchors += [(hit, False) for hit in _EVENT.finditer(text, start, end)]
    scored = []
    for hit, filing in anchors:
        gap = text[hit.end() : candidate.start] if hit.end() <= candidate.start else text[candidate.end : hit.start()]
        scored.append((len(gap) + (_DETACHED if _BREAK.search(gap) else 0), hit, filing))
    return min(scored, key=lambda item: (item[0], not item[2]), default=None)


def _said(question: str, candidate: _Candidate) -> str:
    words = question[candidate.start : candidate.end]
    return f"{words}, the day {candidate.shift}" if candidate.shift else words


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
    found = list(_dates(text, said, now or today()))
    candidates = [item for item in found if isinstance(item, _Candidate)]
    day, unread = _chosen(said, text, candidates)
    skipped = [item for item in found if isinstance(item, Unread)]
    return ProcedureReading(day, tuple(sorted([*skipped, *unread], key=lambda item: item.at)))


def procedure_day(question: str, now: date | None = None) -> ProcedureDay | None:
    reading = read_procedure(question, now)
    return reading.day if reading else None
