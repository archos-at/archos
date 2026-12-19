from __future__ import annotations

import re

from knowledge_layer.chunk_positions import BREADCRUMB_SEP

ABBREVIATIONS = frozenset(
    {
        "z.b",
        "i.d.r",
        "u.a",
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
_LABEL_LINE = re.compile(r"[ \t]*(?:\S+[ \t]+){0,5}\d+(?:\.\d+)+:?[ \t]*\n")
_HEADING_LINES = 3


def content_start(text: str) -> int:
    head, separator, _rest = text.partition("\n\n")
    heading = separator and BREADCRUMB_SEP in head and head.count("\n") < _HEADING_LINES
    start = len(head) + len(separator) if heading else 0
    line = _LABEL_LINE.match(text, start) if heading else None
    return line.end() if line else start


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
