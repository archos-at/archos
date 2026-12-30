from __future__ import annotations

from collections.abc import Iterable
from collections.abc import Sequence
from typing import Any

from agent.citations.entries import SourceEntry
from agent.citations.registry import bare_file_name
from agent.common.tool_facts import file_access_of
from agent.knowledge.turn_inventory import get_turn_documents

MAX_FILES = 20


def _key(name: str) -> str:
    return name.rsplit("/", 1)[-1].strip().casefold()


def _unopened(messages: Iterable[Any], still_reading: Iterable[str]) -> dict[str, dict[str, Any]]:
    """The last refusal of each file no try opened: one a look read is not unread because it could not be measured."""
    tries = [(name, "still_reading") for name in still_reading]
    tries += [tried for message in messages for tried in file_access_of(message)]
    opened = {_key(name) for name, reason in tries if not reason}
    refused = {_key(name): {"file_name": name, "reason": reason} for name, reason in tries if name and reason}
    return {key: file for key, file in refused.items() if key not in opened}


def _value(doc: Any, name: str) -> Any:
    return doc.get(name) if isinstance(doc, dict) else getattr(doc, name, None)


def _pages_not_read(doc: Any) -> int:
    coverage = _value(doc, "coverage")
    count = coverage.get("not_read") if isinstance(coverage, dict) else 0
    return count if isinstance(count, int) and count > 0 else 0


def _partly_read(sources: Sequence[SourceEntry]) -> list[dict[str, Any]]:
    ids = {source.document_id for source in sources if source.document_id}
    names = {(source.collection, _key(bare_file_name(source))) for source in sources if not source.document_id}
    partly: list[dict[str, Any]] = []
    for doc in get_turn_documents():
        pages, name = _pages_not_read(doc), str(_value(doc, "file_name") or "")
        drawn_on = _value(doc, "document_id") in ids or (_value(doc, "collection"), _key(name)) in names
        if pages and name and drawn_on:
            partly.append({"file_name": name, "reason": "pages", "pages": pages})
    return partly


def files_not_read(
    messages: Iterable[Any], turn_sources: Sequence[SourceEntry], still_reading: Iterable[str] = ()
) -> list[dict[str, Any]] | None:
    """The files this turn could not open, and those it drew on whose pages were not all read when they were filed."""
    read = {_key(bare_file_name(source)) for source in turn_sources}
    unopened = [file for key, file in _unopened(messages, still_reading).items() if key not in read]
    return [*unopened, *_partly_read(turn_sources)][:MAX_FILES] or None
