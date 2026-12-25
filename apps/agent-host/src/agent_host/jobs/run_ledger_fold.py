from __future__ import annotations

import asyncio
import logging
import threading
import time
from datetime import UTC
from datetime import datetime
from typing import Any

from agent.common.run_ledger import MAX_BASIS_DOCS
from agent.common.run_ledger import MAX_ERROR_REASON_CHARS
from agent.common.run_ledger import MAX_NAME_CHARS
from agent.common.run_ledger import MAX_REFERENCE_ID_CHARS
from agent.common.run_ledger import MAX_SHELF_CHARS
from agent.common.run_ledger import MAX_TITLE_CHARS
from agent.common.run_ledger import RunError
from agent.common.run_ledger import RunFinishError
from agent.common.run_ledger import RunLedger
from agent.common.run_ledger import RunLedgerAppendRequest
from agent.common.run_ledger import RunLedgerDoc
from agent.common.run_ledger import RunLedgerFinishRequest
from agent.common.run_ledger import RunResult
from agent.common.run_ledger import RunStatus
from agent.common.run_ledger import next_run_status
from agent.common.run_ledger import to_wire

from .run_ledger_client import RunLedgerClient

logger = logging.getLogger(__name__)

RUN_LEDGER_EVENT_TYPE = "run.ledger"

JOB_ERROR_EVENT_TYPE = "job.error"
JOB_CANCELLED_EVENT_TYPE = "job.cancelled"
JOB_DEGRADED_EVENT_TYPE = "job.degraded"

TRUNCATED_KEY = "research_truncated"


def _now() -> str:
    return datetime.now(UTC).isoformat().replace("+00:00", "Z")


def _clip(value: Any, limit: int) -> str:
    text = str(value or "").strip()
    return text[:limit]


class RunLedgerFold:
    DEBOUNCE_SECONDS = 1.0

    def __init__(
        self,
        *,
        job_id: str,
        run_id: str | None = None,
        event_store: Any | None = None,
        client: RunLedgerClient | None = None,
        loop: asyncio.AbstractEventLoop | None = None,
        autoflush: bool = True,
        basis: list[dict[str, Any]] | None = None,
    ) -> None:
        self._job_id = job_id
        self._run_id = run_id
        self._event_store = event_store
        self._client = client if client is not None else RunLedgerClient()
        self._loop = (loop if loop is not None else _running_loop()) if autoflush else None
        self._lock = threading.RLock()

        started = _now()
        self._started_at = started
        self._status = "created"
        self._result: RunResult | None = None
        self._error_reason: str | None = None
        self._finished_at: str | None = None
        self._updated_at = started
        self._basis: list[RunLedgerDoc] = [doc for doc in map(_basis_doc, basis or []) if doc][:MAX_BASIS_DOCS]
        self._sent_basis: int = 0

        self._dirty = False
        self._flush_now = False
        self._last_flush: float | None = None
        self._sent_status: str | None = None

    def start(self) -> None:
        with self._lock:
            self._status = next_run_status(self._status, "running")
            self._flush_now = True
        self._schedule_flush()

    def observing(self, event_store: Any) -> FoldingEventStore:
        return FoldingEventStore(event_store, self)

    def observe(self, event: dict[str, Any]) -> None:
        try:
            with self._lock:
                changed = self._ingest(event)
        except Exception:  # noqa: BLE001 — best-effort by contract
            logger.warning("Job %s: could not fold an event into the run ledger", self._job_id, exc_info=True)
            return
        if changed:
            self._schedule_flush()

    def _ingest(self, event: dict[str, Any]) -> bool:
        kind = event.get("type")
        data = event.get("data") if isinstance(event.get("data"), dict) else {}
        if kind == JOB_ERROR_EVENT_TYPE:
            return self._ingest_error(data)
        if kind == JOB_CANCELLED_EVENT_TYPE:
            return self._ingest_cancelled()
        if kind == JOB_DEGRADED_EVENT_TYPE:
            return self._ingest_degraded(data)
        return False

    def _ingest_error(self, data: dict[str, Any]) -> bool:
        if next_run_status(self._status, "failed") != "failed":
            return False
        reason = _clip(data.get("error"), MAX_ERROR_REASON_CHARS)
        self._error_reason = reason or "Der Lauf ist fehlgeschlagen."
        self._status = "failed"
        self._flush_now = True
        return True

    def _ingest_cancelled(self) -> bool:
        self._status = next_run_status(self._status, "cancelled")
        self._flush_now = True
        return True

    def _ingest_degraded(self, data: dict[str, Any]) -> bool:
        if not data.get(TRUNCATED_KEY):
            return False
        self._status = next_run_status(self._status, "interrupted")
        return True

    def note_result(self, *, report_message_id: str | None = None, file_id: str | None = None) -> None:
        with self._lock:
            self._result = RunResult(
                fileId=_clip(file_id, MAX_REFERENCE_ID_CHARS) or None,
                reportMessageId=_clip(report_message_id, MAX_REFERENCE_ID_CHARS) or None,
                filedAt=_now(),
            )
            self._status = next_run_status(self._status, "done")  # Stored, so done; interrupted stands.
            self._flush_now = True
            self._dirty = True

    def _schedule_flush(self) -> None:
        with self._lock:
            self._dirty = True
        loop = self._loop
        if loop is None or loop.is_closed():
            return
        try:
            asyncio.run_coroutine_threadsafe(self.flush(), loop)
        except Exception:  # noqa: BLE001 — a loop that will not take work costs a flush, not a run
            logger.debug("Job %s: could not schedule a run-ledger flush", self._job_id, exc_info=True)

    async def flush(self, *, force: bool = False) -> None:
        try:
            await self._flush(force=force)
        except Exception:  # noqa: BLE001 — best-effort by contract
            logger.warning("Job %s: a run-ledger flush failed", self._job_id, exc_info=True)

    async def _flush(self, *, force: bool) -> None:
        with self._lock:
            if not self._dirty and not force:
                return
            if not (force or self._flush_now or self._debounce_elapsed()):
                return
            self._dirty = False
            self._flush_now = False
            self._last_flush = time.monotonic()
            self._updated_at = _now()
            snapshot = self._ledger_wire()
            body = self._pending_append()

        self._emit_snapshot(snapshot)
        if body is None or not self._run_id:
            return
        if await self._client.append(self._run_id, body):
            self._mark_sent(body)

    def _debounce_elapsed(self) -> bool:
        return self._last_flush is None or time.monotonic() - self._last_flush >= self.DEBOUNCE_SECONDS

    async def close(self, *, status: RunStatus | None = None) -> None:
        with self._lock:
            if status is not None:
                self._status = next_run_status(self._status, status)
            self._finished_at = _now()
            self._flush_now = True
        await self.flush(force=True)
        await self._send_finish()

    async def _send_finish(self) -> None:
        with self._lock:
            run_id, result, reason = self._run_id, self._result, self._error_reason
        if not run_id or (result is None and reason is None):
            return
        error = RunFinishError(reason=reason) if result is None else None
        try:
            await self._client.finish(run_id, RunLedgerFinishRequest(result=result, error=error))
        except Exception:  # noqa: BLE001 — best-effort by contract
            logger.warning("Job %s: the run ledger could not be finished", self._job_id, exc_info=True)

    def snapshot(self) -> dict[str, Any] | None:
        with self._lock:
            return self._ledger_wire()

    def _ledger_wire(self) -> dict[str, Any] | None:
        try:
            return to_wire(self._ledger())
        except Exception:  # noqa: BLE001 — a payload this tier cannot build is a log line, not a failure
            logger.warning("Job %s: the run ledger could not be built", self._job_id, exc_info=True)
            return None

    def _ledger(self) -> RunLedger:
        error = None
        if self._error_reason is not None:
            error = RunError(reason=self._error_reason)
        return RunLedger(
            runId=self._run_id or self._job_id,
            status=self._status,
            result=self._result,
            error=error,
            basis=list(self._basis) or None,
            startedAt=self._started_at,
            updatedAt=self._updated_at,
            finishedAt=self._finished_at,
        )

    def _pending_append(self) -> RunLedgerAppendRequest | None:
        status = self._status if self._status != self._sent_status else None
        basis = list(self._basis) if len(self._basis) != self._sent_basis else None
        if status is None and basis is None:
            return None
        return RunLedgerAppendRequest(status=status, basis=basis)

    def _mark_sent(self, body: RunLedgerAppendRequest) -> None:
        with self._lock:
            if body.status is not None:
                self._sent_status = body.status
            if body.basis is not None:
                self._sent_basis = len(body.basis)

    def _emit_snapshot(self, ledger: dict[str, Any] | None) -> None:
        if ledger is None or self._event_store is None:
            return
        try:
            self._event_store.store({"type": RUN_LEDGER_EVENT_TYPE, "data": {"ledger": ledger}})
        except Exception:  # noqa: BLE001 — best-effort by contract
            logger.warning("Job %s: could not emit the run.ledger snapshot", self._job_id, exc_info=True)


class FoldingEventStore:
    def __init__(self, event_store: Any, fold: RunLedgerFold) -> None:
        self._event_store = event_store
        self._fold = fold

    @property
    def job_id(self) -> str | None:
        return getattr(self._event_store, "job_id", None)

    def store(self, event: dict[str, Any]) -> None:
        self._fold.observe(event)
        self._event_store.store(event)

    def flush(self) -> None:
        flush = getattr(self._event_store, "flush", None)
        if flush is not None:
            flush()


def _basis_doc(row: Any) -> RunLedgerDoc | None:
    if not isinstance(row, dict):
        return None
    name = _clip(row.get("name") or row.get("file_name"), MAX_NAME_CHARS)
    if not name:
        return None
    title = _clip(row.get("title"), MAX_TITLE_CHARS)
    return RunLedgerDoc(
        name=name,
        title=title if title and title != name else None,
        shelf=_clip(row.get("shelf"), MAX_SHELF_CHARS) or None,
        loci=[],
    )


def _running_loop() -> asyncio.AbstractEventLoop | None:
    try:
        return asyncio.get_running_loop()
    except RuntimeError:
        return None
