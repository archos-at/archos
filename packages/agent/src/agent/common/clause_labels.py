from __future__ import annotations

import re

PATH_SEPARATOR = " › "

_TORN_WORD = re.compile(r"\w -\w")
_REPEAT = re.compile(r" \(\d+\)$")


def _is_scan_noise(segment: str) -> bool:
    text = segment.strip()
    return not text[:1].isalnum() or bool(_TORN_WORD.search(text))


def shown_clause(clause: str) -> str:
    *above, own = clause.split(PATH_SEPARATOR)
    return PATH_SEPARATOR.join([*(segment for segment in above if not _is_scan_noise(segment)), own])


def heading_of(clause: str) -> str:
    return _REPEAT.sub("", clause.rsplit(PATH_SEPARATOR, maxsplit=1)[-1]).strip()
