from __future__ import annotations

from collections.abc import Awaitable
from collections.abc import Sequence
from typing import Any

from .fusion import failure_of
from .results import place_words


class UnreadCollections:
    def __init__(self) -> None:
        self._failed: dict[str, Any] = {}
        self._read: set[str] = set()

    async def watching(self, entry: Any, retrieval: Awaitable[Any]) -> Any:
        try:
            result = await retrieval
        except Exception as exc:
            if failure_of(exc):
                self._failed[entry.collection] = entry
            raise
        if getattr(result, "success", False):
            self._read.add(entry.collection)
        elif failure_of(result):
            self._failed[entry.collection] = entry
        return result

    @property
    def entries(self) -> list[Any]:
        return [entry for collection, entry in self._failed.items() if collection not in self._read]

    def without(self, targets: Sequence[Any]) -> list[Any]:
        unread = {entry.collection for entry in self.entries}
        return [entry for entry in targets if entry.collection not in unread]

    def said_in(self, merged: Any) -> Any:
        if not self.entries or not merged.success:
            return merged
        places = ", ".join(place_words(entry.shelf for entry in self.entries)) or f"{len(self.entries)} collection(s)"
        said = (
            f"INCOMPLETE: {places} could not be searched just now. What lies there is missing from this answer; "
            "tell the reader so instead of turning it into a no."
        )
        told = getattr(merged, "error_message", None)
        return merged.model_copy(update={"error_message": f"{told} {said}" if told else said})
