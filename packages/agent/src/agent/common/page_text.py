from __future__ import annotations

import re
from collections import Counter
from collections.abc import Sequence

FURNITURE_PAGE_SHARE = 0.5
FURNITURE_MIN_PAGES = 3
MARGIN_LINES = 3

_DIGITS = re.compile(r"\d+")
_PAGE_OF_PAGES = re.compile(r"^(?:seite|page)\s+\d+\s*(?:von|of|/)\s*\d+$", re.IGNORECASE)


def furniture_key(line: str) -> str:
    return _DIGITS.sub("#", line.strip().lower())


def running_furniture(pages: Sequence[Sequence[str]]) -> set[str]:
    if len(pages) < FURNITURE_MIN_PAGES:
        return set()
    counts: Counter[str] = Counter()
    for lines in pages:
        counts.update({furniture_key(line) for line in [*lines[:MARGIN_LINES], *lines[-MARGIN_LINES:]]})
    threshold = max(FURNITURE_MIN_PAGES, FURNITURE_PAGE_SHARE * len(pages))
    return {key for key, count in counts.items() if count >= threshold and key}


def is_furniture(line: str, furniture: set[str] | frozenset[str]) -> bool:
    return not line.strip() or furniture_key(line) in furniture or bool(_PAGE_OF_PAGES.match(line.strip()))


def without_furniture(lines: Sequence[str], furniture: set[str] | frozenset[str]) -> list[str]:
    start, end = 0, len(lines)
    while start < end and is_furniture(lines[start], furniture):
        start += 1
    while end > start and is_furniture(lines[end - 1], furniture):
        end -= 1
    return list(lines[start:end])
