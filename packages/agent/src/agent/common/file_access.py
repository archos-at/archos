from __future__ import annotations

from collections.abc import Iterator
from contextlib import contextmanager

from agent.common.stored_file import StoredFileUnavailable
from agent.common.tool_facts import noted_facts
from agent.common.wire_answer_gaps import NotReadReason

_SAID_TO_THE_READER: dict[str, NotReadReason] = {
    "still_reading": "still_reading",
    "unread": "unread",
    "held": "held",
    "version_held": "held",
    "too_large": "too_large",
    "missing": "missing",
    "read_failed": "not_reached",
    "unreachable": "not_reached",
}


def note_opened(file_name: str) -> None:
    noted_facts().file_access.append((file_name, ""))


def note_unopened(file_name: str, reason: str) -> None:
    """A refusal that says nothing about the file itself (no permission, an unclear name) is not noted."""
    if said := _SAID_TO_THE_READER.get(reason):
        noted_facts().file_access.append((file_name, said))


@contextmanager
def noting_unopened(file_name: str) -> Iterator[None]:
    try:
        yield
    except StoredFileUnavailable as unavailable:
        note_unopened(file_name, unavailable.reason)
        raise
