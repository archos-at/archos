from __future__ import annotations

import re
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
    r"|jän|jan|febr|feb|mär|mrz|mar|apr|jun|jul|aug|sept|sep|okt|oct|nov|dez|dec)(?![a-zäöü])\.?"
)
_PART = r"(?:mitte|anfang|ende|mid|early|late|middle of|beginning of|end of)"
_SEASON = r"(?:frühjahr|frühling|fruehjahr|fruehling|sommer|herbst|winter|spring|summer|autumn)"
_ENGLISH_MONTH = (
    r"(?:january|february|march|april|may|june|july|august|september|october|november|december"
    r"|jan|feb|mar|apr|may|jun|jul|aug|sept|sep|oct|nov|dec)(?![a-zäöü])\.?"
)
_ENGLISH_MONTH_NAMES = frozenset(
    (
        "january",
        "february",
        "march",
        "april",
        "may",
        "june",
        "july",
        "august",
        "september",
        "october",
        "november",
        "december",
        "jan",
        "feb",
        "mar",
        "apr",
        "jun",
        "jul",
        "aug",
        "sept",
        "sep",
        "oct",
        "nov",
        "dec",
    )
)
_GERMAN_MONTH_LEAD = re.compile(r"\b(?:im|am|vom|seit|ab|bis|für|fuer|jahr|jahre)\s*$")
_DAYS = re.compile(
    rf"(?<![\d./])(?:(?P<iso>\d{{4}}-\d{{2}}-\d{{2}})"
    rf"|(?P<sd>\d{{1,2}})(?P<sep>[/-])(?P<sm>\d{{1,2}})(?P=sep)(?P<sly>\d{{4}}|\d{{2}})"
    rf"|(?P<d>\d{{1,2}})\.\s?(?P<m>\d{{1,2}})\.\s?(?P<y>\d{{4}}|\d{{2}})"
    rf"|(?P<edday>\d{{1,2}})(?:st|nd|rd|th)?\.?\s*(?:of\s+)?(?P<edmonth>{_ENGLISH_MONTH})\s*,?\s+(?P<edy>\d{{4}}|\d{{2}})"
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
    rf"(?P<named>(?:0?[1-9]|[12]\d|3[01])(?:st|nd|rd|th)?\.?\s*{_MONTH})|"
    rf"(?P<english>{_ENGLISH_MONTH}\s+(?:0?[1-9]|[12]\d|3[01]))|"
    rf"(?:im|vom|seit|ab|bis|anfang|mitte|ende|since|until)\s+{_MONTH})"
    r"(?=(?:st|nd|rd|th)?(?![a-zäöü]))(?!\d)(?!\.(?=[\d.]))(?!\s*\d)"
)
_MONTHS_AS_TEXT = frozenset(f"{month:02d}" for month in range(1, 13))

_SEASONS = {"früh": (3, 5), "frue": (3, 5), "spri": (3, 5), "somm": (6, 8), "summ": (6, 8), "herb": (9, 11)}
_SEASONS |= {"autu": (9, 11), "wint": (12, 14)}
_YEAR_PARTS = {"anfang": (1, 3), "early": (1, 3), "beginning of": (1, 3), "mitte": (4, 9), "mid": (4, 9)}
_YEAR_PARTS |= {"middle of": (4, 9), "ende": (10, 12), "late": (10, 12), "end of": (10, 12)}
_MONTH_PARTS = {"anfang": (1, 10), "early": (1, 10), "beginning of": (1, 10), "mitte": (11, 20), "mid": (11, 20)}
_MONTH_PARTS |= {"middle of": (11, 20), "ende": (21, 31), "late": (21, 31), "end of": (21, 31)}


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
    if match["sd"]:
        first, second = int(match["sd"]), int(match["sm"])
        year = _year(match["sly"], now)
        day_number, month = (first, second) if first > 12 or second <= 12 else (second, first)
        day = date(year, month, day_number)
        return day, day
    if match["y"]:
        day = date(_year(match["y"], now), int(match["m"]), int(match["d"]))
        return day, day
    if match["edday"]:
        month = _MONTH_STEMS[match["edmonth"][:3].rstrip(".")]
        day = date(_year(match["edy"], now), month, int(match["edday"]))
        return day, day
    if match["emonth"]:
        month = _MONTH_STEMS[match["emonth"][:3].rstrip(".")]
        day = date(_year(match["ey"], now), month, int(match["eday"]))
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


def _english_month_day_number(match: re.Match[str], text: str) -> bool:
    month = (match["month"] or "").rstrip(".")
    if month not in _ENGLISH_MONTH_NAMES:
        return False
    if match["nd"] is not None or match["mpart"] is not None:
        return False
    number = match["ny"]
    if number is None or len(number) != 2 or not 1 <= int(number) <= 31:
        return False
    return _GERMAN_MONTH_LEAD.search(text[: match.start()]) is None
