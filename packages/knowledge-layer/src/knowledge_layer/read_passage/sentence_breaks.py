from __future__ import annotations

import re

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


def period_continues(text: str, index: int) -> bool:
    if index and text[index - 1] == "." or index + 1 < len(text) and text[index + 1] == ".":
        return True
    window = text[max(0, index - 3) : min(len(text), index + 4)]
    if re.search(r"\.\s*\.", window):
        return True
    if index + 1 < len(text) and text[index + 1].isdigit():
        return True
    if _date_period(text, index):
        return True
    return _abbreviation(text, index)


def _date_period(text: str, index: int) -> bool:
    before, after = text[:index], text[index + 1 :]
    if re.search(r"(?<!\d)\d{1,2}\.\s*\d{1,2}$", before) and re.match(r"\s*(?:19|20)?\d{2}(?!\d)", after):
        return True
    return bool(re.search(r"(?<!\d)\d{1,2}$", before) and re.match(r"\s*\d{1,2}\.\s*(?:19|20)?\d{2}(?!\d)", after))


def _abbreviation(text: str, index: int) -> bool:
    token = re.search(r"[A-Za-zÄÖÜäöüß.]+$", text[:index])
    if token is None:
        return False
    word = token.group(0).casefold()
    if word in ABBREVIATIONS:
        return True
    return len(word.split(".")[-1]) == 1
