from __future__ import annotations

import asyncio
import time

import pytest

from agent.knowledge.document_metadata_constants import ENGINE_CACHE_MAX_SIZE
from agent.knowledge.document_metadata_constants import ENGINE_CACHE_TTL_SECONDS
from agent.knowledge.document_metadata_store import DocumentMetadataStore


class _AsyncEngine:
    closed = False

    async def dispose(self) -> None:
        self.closed = True


def _stale() -> tuple[_AsyncEngine, dict]:
    engine = _AsyncEngine()
    return engine, {"postgresql://old": (engine, time.monotonic() - ENGINE_CACHE_TTL_SECONDS - 1)}


def _one_too_many() -> tuple[_AsyncEngine, dict]:
    now = time.monotonic()
    cache = {f"postgresql://{i}": (_AsyncEngine(), now + i) for i in range(ENGINE_CACHE_MAX_SIZE + 1)}
    return cache["postgresql://0"][0], cache


@pytest.mark.parametrize("make", [_stale, _one_too_many])
def test_an_async_engine_that_leaves_the_cache_gives_its_connections_back(make):
    engine, cache = make()

    async def clean_up() -> None:
        DocumentMetadataStore._cleanup_stale_engines(cache)
        await asyncio.sleep(0)

    asyncio.run(clean_up())

    assert engine.closed
    assert engine not in [kept for kept, _ in cache.values()]


@pytest.mark.parametrize("make", [_stale, _one_too_many])
def test_it_does_so_without_a_running_loop_too(make):
    engine, cache = make()

    DocumentMetadataStore._cleanup_stale_engines(cache)

    assert engine.closed
