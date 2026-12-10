from __future__ import annotations

import re
from collections.abc import Iterator
from dataclasses import dataclass

PLACE_DIRECTIVE = "place"
MAX_ANSWER_PLACES = 12

_LETTER = re.compile(r"^[A-Z]$")
_PLACE = re.compile(r"(?<![\w:\\]):place\[([^\]\n]{0,200})\](?:\{([^}\n]{0,300})\})?", re.ASCII)
_ATTRIBUTE = re.compile(r"""([A-Za-z]+)=(?:"([^"\n]*)"|'([^'\n]*)'|([^\s"'}]+))""")
_FENCE = re.compile(r"^[ \t]*(`{3,}|~{3,})")
_INLINE_CODE = re.compile(r"(`[^`]*`)")
_EDGE = 1e-6


@dataclass(frozen=True)
class AnswerPlace:
    letter: str
    page: int
    region: tuple[float, float, float, float] | None = None
    point: tuple[float, float] | None = None
    document: str | None = None


def place_letter(label: str | None) -> str | None:
    letter = (label or "").strip().upper()
    return letter if _LETTER.match(letter) else None


def attributes(text: str | None) -> dict[str, str]:
    found: dict[str, str] = {}
    for match in _ATTRIBUTE.finditer(text or ""):
        value = next(group for group in match.groups()[1:] if group is not None)
        found.setdefault(match.group(1).lower(), value)
    return found


def _share(value: str | None) -> float | None:
    try:
        number = float(value) if value is not None else None
    except ValueError:
        return None
    return number if number is not None and 0 <= number <= 1 else None


def _page(value: str | None) -> int | None:
    return int(value) if value is not None and value.isdigit() and int(value) >= 1 else None


def read_place(label: str | None, written: str | None) -> AnswerPlace | None:
    letter = place_letter(label)
    values = attributes(written)
    page = _page(values.get("page"))
    x, y = _share(values.get("x")), _share(values.get("y"))
    if letter is None or page is None or x is None or y is None:
        return None
    document = values.get("doc", "").strip() or None
    if "w" not in values and "h" not in values:
        return AnswerPlace(letter, page, point=(x, y), document=document)
    w, h = _share(values.get("w")), _share(values.get("h"))
    if not w or not h or x + w > 1 + _EDGE or y + h > 1 + _EDGE:
        return None
    return AnswerPlace(letter, page, region=(x, y, w, h), document=document)


def _closes(line: str, fence: str) -> bool:
    stripped = line.strip()
    return len(stripped) >= len(fence) and set(stripped) == {fence[0]}


def _places_in_line(line: str) -> Iterator[tuple[str, str | None]]:
    prose = _INLINE_CODE.split(line)[::2]
    return ((match.group(1), match.group(2)) for part in prose for match in _PLACE.finditer(part))


def _written_places(text: str) -> Iterator[tuple[str, str | None]]:
    fence: str | None = None
    for line in text.split("\n"):
        if fence is not None:
            fence = None if _closes(line, fence) else fence
            continue
        if opened := _FENCE.match(line):
            fence = opened.group(1)
            continue
        yield from _places_in_line(line)


def answer_places(text: str) -> list[AnswerPlace]:
    places: dict[str, AnswerPlace] = {}
    if f":{PLACE_DIRECTIVE}[" not in text:
        return []
    for label, written in _written_places(text):
        place = read_place(label, written)
        if place is not None and place.letter not in places and len(places) < MAX_ANSWER_PLACES:
            places[place.letter] = place
    return list(places.values())
