from __future__ import annotations

import regex

SOFT_HYPHEN = "\u00ad"

TORN_GAP = r"(?:[\u00ad-][ \t]*\r?\n[ \t]*|\u00ad)?"

TORN_MIN_LETTERS = 2

_TORN_AT_LINE_END = regex.compile(r"(?<=\p{L})[\u00ad-][ \t]*\r?\n[ \t]*(?=\p{Ll})(?!(?:und|oder|bzw|sowie|bis|als)\b)")


def searched_text(text: str) -> str:
    return _TORN_AT_LINE_END.sub("", text or "").replace(SOFT_HYPHEN, "")
