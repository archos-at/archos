from __future__ import annotations

import unicodedata
from collections.abc import Sequence
from typing import Protocol
from typing import TypeVar


class NamedDocument(Protocol):
    @property
    def file_name(self) -> str: ...

    @property
    def document_id(self) -> str | None: ...

    @property
    def paths(self) -> frozenset[str]: ...


Row = TypeVar("Row", bound=NamedDocument)


def nfc(value: str | None) -> str:
    return unicodedata.normalize("NFC", value or "").strip()


def name_key(value: str | None) -> str:
    """How every tool compares a name the model wrote with a file's name."""
    return nfc(value).casefold()


def documents_named(name: str, rows: Sequence[Row]) -> list[Row]:
    """The first rule that names any document wins: id, folder path, exact name, name without suffix, part of a name.

    More than one row back means the name is ambiguous; the caller asks which one is meant, never picks.
    """
    wanted = name_key(name)
    if not wanted:
        return []
    for found in (
        [row for row in rows if row.document_id and row.document_id == name.strip()],
        [row for row in rows if "/" in wanted and (wanted in row.paths or wanted.strip("/") in row.paths)],
        [row for row in rows if name_key(row.file_name) == wanted],
        [row for row in rows if name_key(row.file_name.rsplit(".", 1)[0]) == wanted],
        [row for row in rows if wanted in name_key(row.file_name)],
    ):
        if found:
            return found
    return []
