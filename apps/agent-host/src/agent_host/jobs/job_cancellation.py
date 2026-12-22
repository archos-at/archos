from __future__ import annotations

import asyncio
import contextlib
import logging
import time
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from typing import Any

from .event_store import EventStore

logger = logging.getLogger(__name__)


class CancellationMonitor:
    def __init__(
        self,
        db_url: str,
        job_id: str,
        poll_interval: float = 1.0,
    ):
        self.db_url = db_url
        self.job_id = job_id
        self.poll_interval = poll_interval
        self._cancelled = asyncio.Event()
        self._monitor_task: asyncio.Task | None = None

    @property
    def is_cancelled(self) -> bool:
        return self._cancelled.is_set()

    async def _poll_job_status(self) -> None:
        from nat.front_ends.fastapi.async_jobs.job_store import JobStatus
        from nat.front_ends.fastapi.async_jobs.job_store import JobStore

        job_store = JobStore(scheduler_address="", db_url=self.db_url)

        stop_statuses = (JobStatus.INTERRUPTED.value, JobStatus.FAILURE.value)

        while not self._cancelled.is_set():
            if await self._poll_safely(job_store, stop_statuses):
                break

            await asyncio.sleep(self.poll_interval)

    async def _poll_safely(self, job_store: Any, stop_statuses: tuple[str, ...]) -> bool:
        try:
            return await self._poll_once(job_store, stop_statuses)
        except Exception as e:
            logger.warning("Error checking job status for %s: %s", self.job_id, e)
            return False

    async def _poll_once(self, job_store: Any, stop_statuses: tuple[str, ...]) -> bool:
        job = await job_store.get_job(self.job_id)
        if job and job.status in stop_statuses:
            logger.info("Cancellation detected for job %s (status: %s)", self.job_id, job.status)
            self._cancelled.set()
            return True
        return False

    def start(self) -> None:
        if self._monitor_task is None:
            self._monitor_task = asyncio.create_task(self._poll_job_status())
            logger.debug("Started cancellation monitor for job %s", self.job_id)

    def stop(self) -> None:
        if self._monitor_task and not self._monitor_task.done():
            self._monitor_task.cancel()
            self._monitor_task = None
            logger.debug("Stopped cancellation monitor for job %s", self.job_id)

    def check(self) -> None:
        if self._cancelled.is_set():
            raise asyncio.CancelledError("Job cancelled by user")


HEARTBEAT_INTERVAL_SECONDS = 30


async def _cancel(task: asyncio.Task) -> None:
    task.cancel()
    try:
        await task
    except asyncio.CancelledError:
        pass


async def _stop(task: asyncio.Task) -> None:
    if task.done():
        return
    with contextlib.suppress(Exception):
        await _cancel(task)


async def _beat(db_url: str, job_id: str) -> None:
    start_time = time.monotonic()
    while True:
        await asyncio.sleep(HEARTBEAT_INTERVAL_SECONDS)
        beat = {"type": "job.heartbeat", "data": {"uptime_seconds": int(time.monotonic() - start_time)}}
        try:
            await asyncio.to_thread(lambda: EventStore(db_url, job_id).store(beat))
        except Exception:
            logger.warning("Could not store a heartbeat of job %s", job_id, exc_info=True)


@asynccontextmanager
async def heartbeats(db_url: str, job_id: str) -> AsyncIterator[None]:
    task = asyncio.create_task(_beat(db_url, job_id))
    try:
        yield
    finally:
        await _cancel(task)


async def run_with_cancellation(coro, monitor: CancellationMonitor) -> Any:
    task = asyncio.create_task(coro)
    monitor.start()
    try:
        await _watch(task, monitor)
        return task.result()
    finally:
        monitor.stop()
        await _stop(task)


async def _watch(task: asyncio.Task, monitor: CancellationMonitor) -> None:
    while not task.done():
        if monitor.is_cancelled:
            await _cancel(task)
            raise asyncio.CancelledError("Job cancelled by user")

        await asyncio.sleep(0.1)
