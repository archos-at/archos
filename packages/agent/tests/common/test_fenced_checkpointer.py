from __future__ import annotations

import asyncio
import inspect
from types import SimpleNamespace
from typing import Annotated
from typing import TypedDict

import pytest
import pytest_asyncio
from langgraph.checkpoint.base import BaseCheckpointSaver
from langgraph.checkpoint.memory import InMemorySaver
from langgraph.graph import END
from langgraph.graph import START
from langgraph.graph import StateGraph
from langgraph.graph.message import add_messages

from agent.common.fenced_checkpointer import FencedCheckpointer
from agent.common.write_fence import TurnFenced
from agent.common.write_fence import _follow_the_deadline
from agent.common.write_fence import bind_write_fence
from agent.common.write_fence import guarded_write
from agent.common.write_fence import unbind_write_fence

THREAD = {"configurable": {"thread_id": "t", "checkpoint_ns": ""}}


def _now() -> float:
    return asyncio.get_running_loop().time()


@pytest_asyncio.fixture(loop_scope="function", autouse=True)
async def waits_take_no_time(monkeypatch):
    """The loop's clock jumps to the next timer whenever nothing else is ready."""
    loop = asyncio.get_running_loop()
    clock = SimpleNamespace(now=loop.time())
    select = loop._selector.select

    def jump(timeout=None):
        ready = select(0 if timeout else timeout)
        if timeout and not ready:
            clock.now += timeout
        return ready

    monkeypatch.setattr(loop, "time", lambda: clock.now)
    monkeypatch.setattr(loop._selector, "select", jump)


class Fence:
    def __init__(self, write_timeout: float = 0.2, runway: float = 3600.0) -> None:
        self.closed = False
        self.write_timeout = write_timeout
        self.deadline = _now() + runway
        self.released = False

    def remaining(self) -> float:
        return max(0.0, self.deadline - _now())

    def fenced(self) -> bool:
        if self.closed:
            return True
        if self.released or _now() < self.deadline:
            return False
        self.closed = True
        return True


class RecordingSaver(InMemorySaver):
    def __init__(self, delay: float = 0.0) -> None:
        super().__init__()
        self.commits = 0
        self.delay = delay

    async def aput(self, config, checkpoint, metadata, new_versions):
        await asyncio.sleep(self.delay)
        self.commits += 1
        return await super().aput(config, checkpoint, metadata, new_versions)


def _checkpoint(saver: BaseCheckpointSaver, n: int = 1):
    from langgraph.checkpoint.base import empty_checkpoint

    checkpoint = empty_checkpoint()
    checkpoint["id"] = f"1ef4f797-8335-6428-8001-8a1503f9b8{n:02d}"
    return checkpoint


async def test_a_write_without_a_fence_goes_straight_through():
    saver = RecordingSaver()
    await FencedCheckpointer(saver).aput(THREAD, _checkpoint(saver), {}, {})

    assert saver.commits == 1


async def test_a_write_is_refused_once_the_fence_is_closed_and_a_read_is_not():
    saver = RecordingSaver()
    fenced = FencedCheckpointer(saver)
    fence = Fence()
    token = bind_write_fence(fence)
    try:
        await fenced.aput(THREAD, _checkpoint(saver, 1), {}, {})
        fence.closed = True
        with pytest.raises(TurnFenced):
            await fenced.aput(THREAD, _checkpoint(saver, 2), {}, {})
        with pytest.raises(TurnFenced):
            await fenced.aput_writes(THREAD, [("c", 1)], "task")
        with pytest.raises(TurnFenced):
            await fenced.adelete_thread("t")
        with pytest.raises(TurnFenced):
            fenced.put(THREAD, _checkpoint(saver, 3), {}, {})
        assert await fenced.aget_tuple(THREAD) is not None  # reading what is there stays allowed
    finally:
        unbind_write_fence(token)

    assert saver.commits == 1


async def test_a_write_in_flight_is_bounded_by_the_write_timeout():
    saver = RecordingSaver(delay=5.0)
    token = bind_write_fence(Fence(write_timeout=0.05, runway=0.02))
    try:
        with pytest.raises(TurnFenced):  # the fence closed before the write could end
            await FencedCheckpointer(saver).aput(THREAD, _checkpoint(saver), {}, {})
    finally:
        unbind_write_fence(token)

    assert saver.commits == 0


async def test_a_slow_write_that_ends_before_the_deadline_is_not_cut_off():
    saver = RecordingSaver(delay=0.3)
    token = bind_write_fence(Fence(write_timeout=0.1))
    try:
        await FencedCheckpointer(saver).aput(THREAD, _checkpoint(saver), {}, {})
    finally:
        unbind_write_fence(token)

    assert saver.commits == 1


async def test_a_write_still_running_one_write_timeout_past_the_deadline_is_cut_off():
    saver = RecordingSaver(delay=5.0)
    started = _now()
    token = bind_write_fence(Fence(write_timeout=0.1, runway=0.1))
    try:
        with pytest.raises(TurnFenced):
            await FencedCheckpointer(saver).aput(THREAD, _checkpoint(saver), {}, {})
    finally:
        unbind_write_fence(token)

    assert _now() - started == pytest.approx(0.2)  # the deadline and one write_timeout
    assert saver.commits == 0


async def test_a_renewal_moves_the_bound_of_a_write_already_in_flight():
    class RenewedMidWrite(RecordingSaver):
        async def aput(self, config, checkpoint, metadata, new_versions):
            await asyncio.sleep(0.1)
            fence.deadline += 3600.0
            return await super().aput(config, checkpoint, metadata, new_versions)

    saver = RenewedMidWrite(delay=0.9)
    fence = Fence(write_timeout=0.1, runway=0.5)
    token = bind_write_fence(fence)
    try:
        await FencedCheckpointer(saver).aput(THREAD, _checkpoint(saver), {}, {})
    finally:
        unbind_write_fence(token)

    assert saver.commits == 1


async def test_a_timeout_the_write_raises_itself_is_not_mistaken_for_the_bound():
    class Failing(RecordingSaver):
        async def aput(self, config, checkpoint, metadata, new_versions):
            raise TimeoutError("pool")

    fence = Fence(write_timeout=0.1, runway=5.0)
    token = bind_write_fence(fence)
    try:
        with pytest.raises(TimeoutError) as raised:
            await FencedCheckpointer(Failing()).aput(THREAD, _checkpoint(RecordingSaver()), {}, {})
    finally:
        unbind_write_fence(token)

    assert not isinstance(raised.value, TurnFenced)


async def test_a_released_fence_past_its_deadline_is_not_followed():
    fence = Fence(write_timeout=60.0, runway=0.0)
    fence.released = True
    scope = asyncio.timeout(10)  # never entered: a reschedule of it would raise

    await asyncio.wait_for(_follow_the_deadline(scope, fence, asyncio.get_running_loop()), timeout=30.0)

    saver = RecordingSaver(delay=0.15)
    token = bind_write_fence(fence)
    try:
        await FencedCheckpointer(saver).aput(THREAD, _checkpoint(saver), {}, {})
    finally:
        unbind_write_fence(token)
    assert saver.commits == 1


async def test_the_fence_reaches_the_tasks_a_graph_spawns():

    class State(TypedDict):
        messages: Annotated[list, add_messages]

    fence = Fence()

    def first(state: State) -> dict:
        return {"messages": [("ai", "one")]}

    def second(state: State) -> dict:
        fence.closed = True  # the marker is lost between two steps of the turn
        return {"messages": [("ai", "two")]}

    def third(state: State) -> dict:
        return {"messages": [("ai", "three")]}

    builder = StateGraph(State)
    for name, node in (("first", first), ("second", second), ("third", third)):
        builder.add_node(name, node)
    builder.add_edge(START, "first")
    builder.add_edge("first", "second")
    builder.add_edge("second", "third")
    builder.add_edge("third", END)
    saver = RecordingSaver()
    graph = builder.compile(checkpointer=FencedCheckpointer(saver))

    token = bind_write_fence(fence)
    try:
        with pytest.raises(TurnFenced):
            await graph.ainvoke({"messages": [("human", "q")]}, THREAD)
    finally:
        unbind_write_fence(token)

    committed = [item async for item in saver.alist(THREAD)]
    assert all("three" not in str(item.checkpoint["channel_values"]) for item in committed)


async def test_a_graph_run_without_a_fence_is_unchanged():
    class State(TypedDict):
        messages: Annotated[list, add_messages]

    builder = StateGraph(State)
    builder.add_node("only", lambda state: {"messages": [("ai", "done")]})
    builder.add_edge(START, "only")
    builder.add_edge("only", END)
    graph = builder.compile(checkpointer=FencedCheckpointer(RecordingSaver()))

    result = await graph.ainvoke({"messages": [("human", "q")]}, THREAD)

    assert [m.content for m in result["messages"]] == ["q", "done"]


async def test_guarded_write_refuses_before_it_starts_anything():
    fence = Fence()
    fence.closed = True
    ran = False
    with pytest.raises(TurnFenced):
        async with guarded_write(fence):
            ran = True

    assert not ran


def test_every_public_method_of_the_saver_is_forwarded():
    base = {name for name, member in inspect.getmembers(BaseCheckpointSaver, inspect.isfunction) if name != "__init__"}
    own = {name for name, member in vars(FencedCheckpointer).items() if inspect.isfunction(member)}

    assert base - own == set()
