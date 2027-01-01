from __future__ import annotations

import asyncio
import contextlib
import sys
import time
from collections.abc import Callable
from pathlib import Path
from typing import Any

from agent.knowledge.folder_cards import gate
from agent.knowledge.folder_cards import queue
from agent.knowledge.folder_cards import worker
from agent.knowledge.folder_cards import workflow

SLOW_SECONDS = 6.0
BACKOFF_FACTOR = 2.0


class ScriptedBuilder:
    def __init__(self, events: Path) -> None:
        self.events = events

    def _log(self, event: str, folder: queue.Due, attempt: int) -> None:
        with self.events.open("a") as handle:
            handle.write(f"{event}\t{folder.collection}\t{folder.folder_path}\t{attempt}\t{time.monotonic():.3f}\n")

    def _attempt(self, folder: queue.Due) -> int:
        if not self.events.exists():
            return 1
        lines = [line.split("\t") for line in self.events.read_text().splitlines()]
        return 1 + sum(1 for line in lines if line[:3] == ["start", folder.collection, folder.folder_path])

    async def build(self, folder: queue.Due, context, llm, report) -> str:
        attempt = self._attempt(folder)
        name = folder.folder_path.rsplit("/", 1)[-1]
        self._log("start", folder, attempt)
        try:
            if name.startswith("slow-"):
                await asyncio.sleep(SLOW_SECONDS)
            if name.startswith("bad-") or (name.startswith("flaky-") and attempt == 1):
                raise RuntimeError(f"scripted failure of {folder.folder_path}")
            return "fresh"
        finally:
            self._log("end", folder, attempt)


def script(events: Path, patch: Callable[[Any, str, Any], None] = setattr) -> None:
    patch(queue, "QUIET_SECONDS", 0)
    patch(workflow, "BACKOFF_FACTOR", BACKOFF_FACTOR)
    patch(gate, "_fetch", lambda organization_id: True)
    patch(worker, "summary_llm", lambda: object())
    patch(worker.client, "read_collection", lambda organization_id, collection: ({}, {}, None))
    patch(worker, "_build", ScriptedBuilder(events).build)


def main(directory: str) -> None:
    events = Path(directory) / "events.log"
    script(events)

    @contextlib.asynccontextmanager
    async def lifespan():
        yield None

    workflow.serve(lifespan)


if __name__ == "__main__":
    main(sys.argv[1])
