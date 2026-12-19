from __future__ import annotations

import re
from dataclasses import dataclass
from datetime import date

_MONTHS = {
    "jaenner": 1,
    "januar": 1,
    "january": 1,
    "feber": 2,
    "februar": 2,
    "february": 2,
    "maerz": 3,
    "march": 3,
    "april": 4,
    "mai": 5,
    "may": 5,
    "juni": 6,
    "june": 6,
    "juli": 7,
    "july": 7,
    "august": 8,
    "september": 9,
    "oktober": 10,
    "october": 10,
    "november": 11,
    "dezember": 12,
    "december": 12,
}
_MONTH = "|".join(sorted(_MONTHS, key=len, reverse=True))
_DAYS = re.compile(
    rf"\b(?:(?P<iso>\d{{4}}-\d{{2}}-\d{{2}})"
    rf"|(?P<d>\d{{1,2}})\.\s?(?P<m>\d{{1,2}})\.\s?(?P<y>\d{{4}})"
    rf"|(?:(?P<nd>\d{{1,2}})\.?\s+)?(?P<month>{_MONTH})\s+(?P<ny>\d{{4}}))\b"
)
_PROCEDURE = re.compile(
    r"\b(eingereicht\w*|einreich\w*|eingebracht\w*|anhaengig\w*|bauansuchen\w*|bauantr\w*|baubewilligungsverfahren"
    r"|filed|submitted|lodged|pending|application)\b"
)
_TRANSITION = re.compile(r"\b(uebergang\w*|transitional|transition)\b")
_EDITION_BEFORE = re.compile(r"\b(ausgabe|edition|fassung|version|vom|of)\s*$")


@dataclass(frozen=True)
class ProcedureDay:
    day: str
    said: str


def _folded(text: str) -> str:
    return text.lower().replace("ä", "ae").replace("ö", "oe").replace("ü", "ue").replace("ß", "ss")


def _day_of(match: re.Match[str]) -> str:
    if match["iso"]:
        return match["iso"]
    if match["y"]:
        year, month, day = int(match["y"]), int(match["m"]), int(match["d"])
    else:
        year, month, day = int(match["ny"]), _MONTHS[match["month"]], int(match["nd"] or 1)
    try:
        return date(year, month, day).isoformat()
    except ValueError:
        return ""


def asks_pending(question: str) -> bool:
    text = _folded(question or "")
    return _PROCEDURE.search(text) is not None or _TRANSITION.search(text) is not None


def procedure_day(question: str) -> ProcedureDay | None:
    text = _folded(question or "")
    if _PROCEDURE.search(text) is None:
        return None
    for match in _DAYS.finditer(text):
        if _EDITION_BEFORE.search(text[: match.start()]) is None and (day := _day_of(match)):
            month_only = bool(match["month"]) and not match["nd"]
            return ProcedureDay(day, f"{match.group(0)}, its first day" if month_only else match.group(0))
    return None
