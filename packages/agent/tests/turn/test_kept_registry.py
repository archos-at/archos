from __future__ import annotations

import pytest
from langgraph.checkpoint.memory import InMemorySaver
from langgraph.store.memory import InMemoryStore

from agent import common
from agent.citations import session
from agent.citations.entries import SourceEntry
from agent.common import cache
from agent.core.deep.harness import thread_config
from agent.tools.documents import draft_store
from agent.turn import registries
from agent.turn.conversation_erasure import CHECKPOINT_DSN_ENV
from agent.turn.conversation_erasure import erase_conversation
from agent.turn.kept_registry import kept_registry
from agent.turn.registries import load_session_registry
from agent.turn.registries import turn_registries

CONVERSATION = "conv-kept"
URL = "https://example.com/oib-4"


@pytest.fixture(autouse=True)
def store(monkeypatch) -> InMemoryStore:
    memory = InMemoryStore()

    async def get_store(dsn: str | None = None) -> InMemoryStore:
        return memory

    monkeypatch.setattr(draft_store, "get_draft_store", get_store)
    monkeypatch.setattr(registries, "get_conversation_id_from_context", lambda: CONVERSATION)
    session._session_registries.clear()
    yield memory
    session._session_registries.clear()


async def _turn(conversation_id: str = CONVERSATION) -> None:
    registry = await load_session_registry(conversation_id)
    async with turn_registries(conversation_id, registry):
        registry.add(SourceEntry(url=URL, title="OIB\x00 4"))
    for task in list(registries._persist_tasks):
        await task


def _process_and_cache_lost() -> None:
    session._session_registries.clear()
    cache.reset_local_store()


async def test_the_sources_of_a_conversation_outlive_the_process_and_the_cache():
    await _turn()
    _process_and_cache_lost()

    assert (await load_session_registry(CONVERSATION)).has_url(URL)


async def test_a_thread_that_is_no_conversation_leaves_nothing_behind():
    await _turn("generated-thread")

    assert await kept_registry("generated-thread") is None


async def test_a_store_that_is_down_does_not_overwrite_the_kept_sources(monkeypatch):
    await _turn()
    _process_and_cache_lost()

    async def down(_conversation_id):
        raise RuntimeError("store is down")

    with monkeypatch.context() as patched:
        patched.setattr(registries, "kept_registry", down)
        async with turn_registries(CONVERSATION, await load_session_registry(CONVERSATION)):
            pass
        for task in list(registries._persist_tasks):
            await task

    assert (await load_session_registry(CONVERSATION)).has_url(URL)


async def _thread(saver: InMemorySaver, thread_id: str) -> None:
    from langgraph.graph import END
    from langgraph.graph import START
    from langgraph.graph import MessagesState
    from langgraph.graph import StateGraph

    graph = StateGraph(MessagesState)
    graph.add_node("answer", lambda _state: {})
    graph.add_edge(START, "answer")
    graph.add_edge("answer", END)
    config = {"configurable": {"thread_id": thread_id}}
    await graph.compile(checkpointer=saver).ainvoke({"messages": [("user", "Vertraulich")]}, config)


@pytest.fixture
def saver(monkeypatch) -> InMemorySaver:
    saver = InMemorySaver()
    monkeypatch.setenv(CHECKPOINT_DSN_ENV, "checkpoints-under-test")
    monkeypatch.setitem(common._checkpointers, "checkpoints-under-test", saver)
    return saver


async def test_erasing_a_conversation_takes_its_threads_and_sources_and_no_others(saver):
    deep = thread_config(CONVERSATION)["configurable"]["thread_id"]
    other = thread_config("conv-other")["configurable"]["thread_id"]
    for thread_id in (CONVERSATION, deep, other):
        await _thread(saver, thread_id)
    await _turn()

    await erase_conversation(CONVERSATION)

    left = {item.config["configurable"]["thread_id"] async for item in saver.alist(None)}
    assert left == {other}
    assert await kept_registry(CONVERSATION) is None
    assert not (await load_session_registry(CONVERSATION)).all_sources()


async def test_a_turn_that_outlives_its_conversation_leaves_nothing(saver):
    deep = thread_config(CONVERSATION)["configurable"]["thread_id"]
    registry = await load_session_registry(CONVERSATION)
    async with turn_registries(CONVERSATION, registry):
        await erase_conversation(CONVERSATION)
        await _thread(saver, deep)
        registry.add(SourceEntry(url=URL))
    for task in list(registries._persist_tasks):
        await task

    assert [item async for item in saver.alist(None)] == []
    assert await kept_registry(CONVERSATION) is None
