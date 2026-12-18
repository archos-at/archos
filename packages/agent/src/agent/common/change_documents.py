from __future__ import annotations

import re
from collections.abc import Iterable
from pathlib import Path

_EARLIER_CHANGES = re.compile(r"aenderungen-gegenueber-version-\d{4}")


def lists_earlier_changes(file_name: str) -> bool:
    return bool(_EARLIER_CHANGES.search(_name(file_name)))


def names_guideline(file_name: str, numbers: Iterable[str]) -> bool:
    name = _name(file_name)
    return any(re.search(rf"(?<=[_-]){re.escape(number)}(?=[_-])", name) for number in numbers)


def _name(file_name: str) -> str:
    return Path(file_name or "").name.lower()
