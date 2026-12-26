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
    bus = open_bus()
    fence = await _acquire(bus, chat.conversation_id, job_id)
    bound = bind_write_fence(fence)
    keeper = asyncio.create_task(_keep(bus, chat.conversation_id, job_id, fence))
    try:
        yield
    finally:
        unbind_write_fence(bound)
        keeper.cancel()
        with contextlib.suppress(asyncio.CancelledError):
            await keeper
        with contextlib.suppress(BusUnavailable):
            await bus.release_running(chat.conversation_id, job_id)
        await bus.close()


async def _acquire(bus: ConversationBus, conversation_id: str, job_id: str) -> TurnFence | None:
    deadline = time.monotonic() + CHAT_FREE_WITHIN_SECONDS
    while time.monotonic() < deadline:
        asked_at = time.monotonic()
        try:
            if await bus.acquire_running(conversation_id, job_id):
                if chat_affinity_enabled():
                    return None
                return TurnFence(acquired_at=asked_at, ttl=running_ttl(), label=f"job {job_id} in {conversation_id}")
        except BusUnavailable:
            if chat_affinity_enabled():
                logger.warning("Job %s runs in %s without holding it: the bus is down", job_id, conversation_id)
                return None
        await asyncio.sleep(CHAT_POLL_SECONDS)
    raise ChatBusyError


async def _keep(bus: ConversationBus, conversation_id: str, job_id: str, fence: TurnFence | None) -> None:
    while True:
        wait = running_renew_interval() if fence is None else min(running_renew_interval(), fence.remaining())
        await asyncio.sleep(wait)
        if fence is not None and fence.fenced():
            return
        sent_at = time.monotonic()
        try:
            held = await bus.renew_running(conversation_id, job_id)
            held = held or await bus.acquire_running(conversation_id, job_id)
        except BusUnavailable:
            continue
        if held and fence is not None:
            fence.renewed(sent_at)
        if not held:
            logger.warning("Job %s lost the chat %s to another turn", job_id, conversation_id)
            if fence is not None:
                fence.trip("another turn holds the chat")
                return
