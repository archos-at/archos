from __future__ import annotations

from dataclasses import dataclass
from dataclasses import field
from typing import Any


@dataclass
class LookupTrace:
    searched: str = ""
    titles: list[str] = field(default_factory=list)
    collection: str = ""
    candidates: list[Any] = field(default_factory=list)
    fetched: list[str] = field(default_factory=list)
    failed: dict[str, str] = field(default_factory=dict)
    headings: list[str] = field(default_factory=list)
    listings: dict[str, str] = field(default_factory=dict)
    as_of: str = ""
    as_of_today: str = ""
    versions_dropped: int = 0
    source: str = ""
    source_revision: str = ""
    source_origin: str = ""
