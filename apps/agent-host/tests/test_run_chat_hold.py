from __future__ import annotations

import asyncio

import pytest

from agent.common.write_fence import TurnFenced
from agent.common.write_fence import check_write
from agent.common.write_fence import current_write_fence
from agent.core.deep.job import RunChat
from agent_host import conversation_bus
from agent_host.conversation_bus import ConversationBus
from agent_host.conversation_bus import InMemoryTransport
from agent_host.conversation_bus import force_multi_replica_for_tests
from agent_host.conversation_bus import reset_bus_for_tests
from agent_host.jobs import run_chat_hold
from agent_host.jobs.run_chat_hold import ChatBusyError
from agent_host.jobs.run_chat_hold import holding_run_chat

CHAT = RunChat(conversation_id="s_run", checkpoint_db="postgres://checkpoints")


@pytest.fixture
def chat_turns(monkeypatch):
    monkeypatch.setattr(run_chat_hold, "CHAT_POLL_SECONDS", 0.01)
    transport = InMemoryTransport()
    force_multi_replica_for_tests(transport)
    yield ConversationBus(transport, replica_id="chat")
    reset_bus_for_tests()


async def test_no_chat_turn_starts_while_the_run_works_and_one_may_afterwards(chat_turns):
    async with holding_run_chat(CHAT, "job-1"):
        assert not await chat_turns.acquire_running("s_run", "turn-1")
    assert await chat_turns.acquire_running("s_run", "turn-1")


async def test_the_run_keeps_its_chat_beyond_the_life_of_one_marker(chat_turns, monkeypatch):
    monkeypatch.setattr(conversation_bus, "RUNNING_TTL_SECONDS", 0.2)
    async with holding_run_chat(CHAT, "job-1"):
        await asyncio.sleep(0.5)
        assert not await chat_turns.acquire_running("s_run", "turn-1")


async def test_the_run_waits_for_an_answer_under_way_and_gives_up_at_last(chat_turns, monkeypatch):
    await chat_turns.acquire_running("s_run", "turn-1")
    asyncio.get_running_loop().call_later(0.05, asyncio.create_task, chat_turns.release_running("s_run", "turn-1"))
    async with holding_run_chat(CHAT, "job-1"):
        monkeypatch.setattr(run_chat_hold, "CHAT_FREE_WITHIN_SECONDS", 0.03)
        with pytest.raises(ChatBusyError):
            async with holding_run_chat(CHAT, "job-2"):
                pass


async def test_a_run_that_lost_its_chat_may_not_write_it(chat_turns, monkeypatch):
    monkeypatch.setenv("CHAT_AFFINITY", "0")
    monkeypatch.setattr(run_chat_hold, "running_renew_interval", lambda: 0.01)
    async with holding_run_chat(CHAT, "job-1"):
        check_write(current_write_fence())
        chat_turns._t._keys.clear()
        await chat_turns.acquire_running("s_run", "turn-1")
        await asyncio.sleep(0.05)
        with pytest.raises(TurnFenced):
            check_write(current_write_fence())
