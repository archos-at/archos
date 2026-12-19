from __future__ import annotations

import re

from knowledge_layer.chunk_positions import BREADCRUMB_SEP

ABBREVIATIONS = frozenset(
    {
        "z.b",
        "i.d.r",
        "u.a",
        "u.dgl",
        "dgl",
        "lit",
        "einschl",
        "bspw",
        "mind",
        "d.h",
        "z.t",
        "bzw",
        "vgl",
        "ca",
        "nr",
        "abs",
        "ggf",
        "evtl",
        "max",
        "min",
        "sog",
        "usw",
        "etc",
        "inkl",
        "exkl",
        "lt",
        "st",
        "rd",
        "mio",
        "mill",
        "str",
        "tel",
        "fax",
        "art",
        "ziff",
        "anm",
        "zzgl",
    }
)
_ELLIPSIS_AROUND = re.compile(r"\.\s*\.")
_BEFORE_DAY = re.compile(r"(?<!\d)\d{1,2}$")
_BEFORE_MONTH = re.compile(r"(?<!\d)\d{1,2}\.\s*\d{1,2}$")
_AFTER_YEAR = re.compile(r"\s*(?:19|20)?\d{2}(?!\d)")
_AFTER_MONTH_YEAR = re.compile(r"\s*\d{1,2}\.\s*(?:19|20)?\d{2}(?!\d)")
_MONTHS = "januar|jänner|februar|märz|april|mai|juni|juli|august|september|oktober|november|dezember"
_AFTER_MONTH_NAME_YEAR = re.compile(rf"\s*(?:{_MONTHS})\s+\d{{2,4}}(?!\d)", re.IGNORECASE)
_ABBREVIATION_TOKEN = re.compile(r"[A-Za-zÄÖÜäöüß.]+$")
_LABEL_LINE = re.compile(
    r"[ \t]*(?:"
    r"Zu\s+(?:den\s+)?Punkt(?:en)?\b[^\n]*(?:\n|$)"
    r"|(?:\S+[ \t]+){0,5}\d+(?:[./]\d+)*[a-z]?:?[ \t]*(?:\n|$)"
    r")"
)
_HEADING_LINES = 3


def content_start(text: str) -> int:
    start = 0
    while True:
        head, separator, _rest = text[start:].partition("\n\n")
        heading = (
            separator
            and head.count("\n") < _HEADING_LINES
            and (BREADCRUMB_SEP in head or not head.rstrip().endswith((".", "!", "?", ";")))
        )
        end = start + len(head) + len(separator) if heading else start
        line = _LABEL_LINE.match(text, end)
        end = line.end() if line else end
        if end == start:
            return start
        start = end


def period_continues(text: str, index: int) -> bool:
    if index and text[index - 1] == "." or index + 1 < len(text) and text[index + 1] == ".":
        return True
    window = text[max(0, index - 3) : min(len(text), index + 4)]
    if _ELLIPSIS_AROUND.search(window):
        return True
    if index + 1 < len(text) and text[index + 1].isdigit():
        return True
    if _date_period(text, index):
        return True
    return _abbreviation(text, index)


def _date_period(text: str, index: int) -> bool:
    before = text[max(0, index - 24) : index]
    after = text[index + 1 : index + 25]
    if _BEFORE_MONTH.search(before) and _AFTER_YEAR.match(after):
        return True
    return bool(_BEFORE_DAY.search(before) and (_AFTER_MONTH_YEAR.match(after) or _AFTER_MONTH_NAME_YEAR.match(after)))


def _abbreviation(text: str, index: int) -> bool:
    token = _ABBREVIATION_TOKEN.search(text[max(0, index - 40) : index])
    if token is None:
        return False
    word = token.group(0).casefold()
    if word in ABBREVIATIONS:
        return True
    return len(word.split(".")[-1]) == 1


_MEASURE_NEXT = frozenset(
    "m m2 m3 m² m³ cm mm km kg g l t h min s kwh mwh kw kwp w db lx stk lfm meter metern "
    "personen minuten stunden quadratmeter kubikmeter kilogramm zentimeter millimeter kilometer "
    "sekunden stück stueck prozent".split()
)


def leading_label_end(text: str) -> int:
    found = re.match(r"\s*\d+(?:\.\d+)*[a-z]?[ \t]+(?=\S)", text)
    if found is None:
        return 0
    rest = text[found.end() :]
    first = rest.split(None, 1)[0].strip(".,;:()[]").casefold()
    if rest[0] in "%‰°" or first in _MEASURE_NEXT:
        return 0
    return found.end()


def leading_label(text: str) -> str:
    end = leading_label_end(text)
    return text[:end].strip() if end else ""


def value_text(text: str) -> str:
    body = text[content_start(text) :]
    return body[leading_label_end(body) :].lstrip()


def number_kept(value: str, text: str) -> bool:
    return re.search(rf"(?<![\w.,]){re.escape(value)}(?![\w]|[.,]\d)", value_text(text)) is not None
