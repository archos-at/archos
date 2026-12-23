from __future__ import annotations

from collections.abc import Awaitable
from collections.abc import Callable
from dataclasses import dataclass

from agent.common.source_records import SourceVersion
from agent.common.stored_file import StoredFile


@dataclass(frozen=True)
class DrawnDocument:
    """A stored document drawn elsewhere: its pages as a PDF, and the version they show."""

    pdf: bytes
    what: str
    version: SourceVersion | None = None


DrawDocument = Callable[[StoredFile], Awaitable[DrawnDocument | str | None]]
