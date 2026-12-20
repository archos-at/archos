from __future__ import annotations

import re
from collections.abc import Iterable
from pathlib import Path

_EARLIER_CHANGES = re.compile(r"aenderungen-gegenueber-version-\d{4}")
_CHANGED_GUIDELINE = re.compile(r"^Änderungen zu (?P<guideline>[^,]+)")
_GUIDE = re.compile(r"[_-]leitfaden")
_YEAR = re.compile(r"(?:19|20)\d{2}")

COLOUR_MARKS = "the PDF marks content changes in blue and editorial ones in green, and the marks are not in this text"


def lists_earlier_changes(file_name: str) -> bool:
    return bool(_EARLIER_CHANGES.search(_name(file_name)))


def names_guideline(file_name: str, numbers: Iterable[str]) -> bool:
    name = _name(file_name)
    return any(re.search(rf"(?<=[_-]){re.escape(number)}(?=[_-])", name) for number in numbers)


def is_guide(file_name: str) -> bool:
    return bool(_GUIDE.search(_name(file_name)))


def change_list_note(file_name: str | None, marked_against: str | None = None) -> str:
    if marked_against is not None:
        return f"a change list against {marked_against}, not law"
    earlier = earlier_edition(file_name or "")
    return f"a change list against {earlier or 'the edition before'}, not law; {COLOUR_MARKS}"


def earlier_edition(file_name: str) -> str | None:
    from agent.common.knowledge_context import editions_in_reach

    own = _year_of(_name(file_name))
    if own is None:
        return None
    older = [
        (year, edition.label) for edition in editions_in_reach() if (year := _year_of(edition.label)) and year < own
    ]
    return max(older)[1] if older else None


def changed_guideline(title: str) -> str | None:
    found = _CHANGED_GUIDELINE.match(title)
    return found["guideline"] if found else None


def _year_of(text: str) -> int | None:
    found = _YEAR.findall(text)
    return int(found[-1]) if found else None


def _name(file_name: str) -> str:
    return Path(file_name or "").name.lower()
