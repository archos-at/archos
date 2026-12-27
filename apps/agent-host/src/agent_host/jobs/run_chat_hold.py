from __future__ import annotations

import asyncio
import contextlib
import logging
import time
from collections.abc import AsyncIterator

from agent.common.write_fence import bind_write_fence
from agent.common.write_fence import unbind_write_fence
from agent.core.deep.job import RunChat

from ..chat_fencing import chat_affinity_enabled
from ..conversation_bus import BusUnavailable
from ..conversation_bus import ConversationBus
from ..conversation_bus import is_multi_replica_bus
from ..conversation_bus import open_bus
from ..conversation_bus import running_renew_interval
from ..conversation_bus import running_ttl
from ..turn_fence import TurnFence

logger = logging.getLogger(__name__)

CHAT_FREE_WITHIN_SECONDS = 900.0
CHAT_POLL_SECONDS = 0.5


class ChatBusyError(RuntimeError):
    def __init__(self) -> None:
        super().__init__("the run's chat was still answering a person, so the run could not start in it")


@contextlib.asynccontextmanager
async def holding_run_chat(chat: RunChat | None, job_id: str) -> AsyncIterator[None]:
    """A run and a chat turn write the same thread, so the run holds the marker every chat turn asks for."""
    if chat is None or not is_multi_replica_bus():
        yield
        return
    hold = _Hold(open_bus(), chat.conversation_id, job_id)
    await hold.acquire()
    bound = bind_write_fence(hold.fence)
    keeper = asyncio.create_task(hold.keep())
    try:
        yield
    finally:
        unbind_write_fence(bound)
        keeper.cancel()
        await hold.release()


class _Hold:
    def __init__(self, bus: ConversationBus, conversation_id: str, job_id: str) -> None:
        self._bus = bus
        self._conversation_id = conversation_id
        self._job_id = job_id
        self.fence: TurnFence | None = None

    async def acquire(self) -> None:
        deadline = time.monotonic() + CHAT_FREE_WITHIN_SECONDS
        while not await self._taken():
            if time.monotonic() >= deadline:
                await self._bus.close()
                raise ChatBusyError
            await asyncio.sleep(CHAT_POLL_SECONDS)

    async def _taken(self) -> bool:
        asked_at = time.monotonic()
        try:
            taken = await self._bus.acquire_running(self._conversation_id, self._job_id)
        except BusUnavailable:
            logger.warning("Job %s cannot hold %s: the bus is down", self._job_id, self._conversation_id)
            return chat_affinity_enabled()
        if taken and not chat_affinity_enabled():
            self.fence = TurnFence(
                acquired_at=asked_at, ttl=running_ttl(), label=f"job {self._job_id} in {self._conversation_id}"
            )
        return taken

    async def keep(self) -> None:
        while self.fence is None or not self.fence.fenced():
            await self._renew()
            await asyncio.sleep(self._wait())

    def _wait(self) -> float:
        interval = running_renew_interval()
        return interval if self.fence is None else min(interval, self.fence.remaining())

    async def _renew(self) -> None:
        sent_at = time.monotonic()
        try:
            held = await self._bus.renew_running(self._conversation_id, self._job_id)
            held = held or await self._bus.acquire_running(self._conversation_id, self._job_id)
        except BusUnavailable:
            return
        if not held:
            logger.warning("Job %s lost the chat %s to another turn", self._job_id, self._conversation_id)
        if self.fence is not None:
            self._settle(self.fence, held, sent_at)

    @staticmethod
    def _settle(fence: TurnFence, held: bool, sent_at: float) -> None:
        if held:
            fence.renewed(sent_at)
        else:
            fence.trip("another turn holds the chat")

    async def release(self) -> None:
        with contextlib.suppress(BusUnavailable):
            await self._bus.release_running(self._conversation_id, self._job_id)
        await self._bus.close()
