from __future__ import annotations

import asyncio
import json
import logging

import pytest
import redis
from redis.exceptions import AuthenticationError
from redis.exceptions import BusyLoadingError
from redis.exceptions import ClusterDownError
from redis.exceptions import ConnectionError as RedisConnectionError
from redis.exceptions import DataError
from redis.exceptions import ExecAbortError
from redis.exceptions import InvalidResponse
from redis.exceptions import MasterDownError
from redis.exceptions import MaxConnectionsError
from redis.exceptions import NoPermissionError
from redis.exceptions import NoScriptError
from redis.exceptions import OutOfMemoryError
from redis.exceptions import ReadOnlyError
from redis.exceptions import ResponseError
from redis.exceptions import TimeoutError as RedisTimeoutError

from agent.common import cache


def _store_down_cases() -> list[tuple[BaseException, str]]:
    return [
        (RedisConnectionError("refused"), "connection"),
        (RedisTimeoutError("slow"), "timeout"),
        (AuthenticationError("bad auth"), "auth"),
        (BusyLoadingError("loading"), "busy"),
        (NoPermissionError("NOPERM no perms"), "noperm"),
        (OutOfMemoryError("OOM full"), "oom"),
        (ReadOnlyError("READONLY replica"), "readonly"),
        (ClusterDownError("CLUSTERDOWN down"), "clusterdown"),
        (MasterDownError("MASTERDOWN down"), "masterdown"),
        (InvalidResponse("wedged"), "invalidresp"),
    ]


def _per_key_cases() -> list[tuple[BaseException, str]]:
    return [
        (ResponseError("WRONGTYPE Operation against a key"), "wrongtype"),
        (NoScriptError("NOSCRIPT missing"), "noscript"),
        (ExecAbortError("EXECABORT client bug"), "execabort"),
        (DataError("bad data"), "dataerror"),
        (MaxConnectionsError("pool exhausted"), "maxconn"),
        (ValueError("bad json"), "valueerror"),
    ]


_STORE_DOWN_IDS = [name for _, name in _store_down_cases()]
_PER_KEY_IDS = [name for _, name in _per_key_cases()]


class _FailingClient:
    def __init__(self, exc: BaseException) -> None:
        self.exc = exc

    def _raise(self, *_args, **_kwargs):
        raise self.exc

    get = set = delete = eval = _raise


class _DictClient:
    def __init__(self) -> None:
        self.store: dict[str, str] = {}

    def get(self, key: str):
        return self.store.get(key)

    def set(self, key: str, value: str, px=None, **_kw):
        self.store[key] = value
        return True

    def delete(self, key: str):
        return self.store.pop(key, None) is not None

    def eval(self, *args, **kwargs):
        return 1


class _DeleteFailGetOkClient:
    def __init__(self, exc: BaseException, value: str) -> None:
        self._exc = exc
        self._value = value
        self.get_calls = 0

    def get(self, _key: str):
        self.get_calls += 1
        return self._value

    def set(self, *_a, **_k):
        return True

    def delete(self, _key: str):
        raise self._exc

    def eval(self, *_a, **_k):
        raise self._exc

    def pipeline(self):
        raise self._exc


@pytest.fixture
def _shared_store(monkeypatch):
    monkeypatch.setenv("REDIS_URL", "redis://test:6379/0")
    from_url_calls: list = []
    orig_from_url = redis.Redis.from_url

    def _guarded_from_url(*args, **kwargs):
        from_url_calls.append((args, kwargs))
        raise AssertionError("test must not build a real client; install a mock first")

    monkeypatch.setattr(redis.Redis, "from_url", _guarded_from_url)
    cache.reset_local_store()
    cache._client = None
    cache._client_failed_at = None
    yield from_url_calls
    cache._client = None
    cache._client_failed_at = None
    cache.reset_local_store()
    assert orig_from_url is not None  # keep linters honest about the capture


def _install(client) -> None:
    cache._client = client


@pytest.mark.usefixtures("_shared_store")
class TestFailOpen:
    @pytest.mark.parametrize("exc", [c[0] for c in _store_down_cases()], ids=_STORE_DOWN_IDS)
    def test_transport_write_and_read_fall_back_to_local(self, exc):
        _install(_FailingClient(exc))
        cache.set_json("k", {"a": 1}, ttl_seconds=60)
        cache._client = _FailingClient(exc)
        assert cache.get_json("k") == {"a": 1}

    @pytest.mark.parametrize("exc", [c[0] for c in _per_key_cases()], ids=_PER_KEY_IDS)
    def test_per_key_read_returns_none_not_stale_local(self, exc):
        cache._local_set("k", json.dumps({"stale": True}), 60)
        _install(_FailingClient(exc))
        assert cache.get_json("k") is None

    @pytest.mark.parametrize("exc", [c[0] for c in _per_key_cases()], ids=_PER_KEY_IDS)
    def test_per_key_write_skips_local(self, exc):
        _install(_FailingClient(exc))
        cache.set_json("k", {"a": 1}, ttl_seconds=60)
        assert cache._local_store == {}
        assert isinstance(cache._client, _FailingClient), "per-key must not trip the breaker"

    def test_delete_reports_failure_and_tombstones(self, monkeypatch):
        now = [1000.0]
        monkeypatch.setattr(cache.time, "monotonic", lambda: now[0])
        client = _DeleteFailGetOkClient(ResponseError("nope"), json.dumps({"v": 1}))
        _install(client)
        assert cache.delete("k") is False
        assert cache.get_json("k") is None
        assert client.get_calls == 0, "tombstone must hide the server copy without a read"
        now[0] += cache._TOMBSTONE_TTL_SECONDS + 1.0
        assert cache.get_json("k") == {"v": 1}

    def test_delete_success_returns_true(self):
        _install(_DictClient())
        cache.set_json("k", 1, ttl_seconds=60)
        assert cache.delete("k") is True
        assert cache.get_json("k") is None

    def test_a_non_json_value_is_refused_not_raised(self, monkeypatch):
        monkeypatch.setattr(cache, "_get_client", lambda: None)
        cache.set_json("k", object(), ttl_seconds=60)
        assert cache.get_json("k") is None

    def test_corrupt_local_value_never_raises(self, monkeypatch):
        monkeypatch.setattr(cache, "_get_client", lambda: None)
        with cache._local_lock:
            cache._local_store["k"] = (9999999999.0, "not-json{{{")
        assert cache.get_json("k") is None


@pytest.mark.usefixtures("_shared_store")
class TestCooldownIsAboutTheStore:
    @pytest.mark.parametrize("exc", [c[0] for c in _store_down_cases()], ids=_STORE_DOWN_IDS)
    @pytest.mark.parametrize("op", ["get", "set", "delete", "eval"])
    def test_store_down_engages_the_cooldown(self, exc, op):
        _install(_FailingClient(exc))
        _run_op(op)
        assert cache._client is None, f"{op} with store-down error must trip the breaker"

    @pytest.mark.parametrize("exc", [c[0] for c in _per_key_cases()], ids=_PER_KEY_IDS)
    @pytest.mark.parametrize("op", ["get", "set", "delete", "eval"])
    def test_per_key_never_engages_the_cooldown(self, exc, op):
        client = _FailingClient(exc)
        _install(client)
        _run_op(op)
        assert cache._client is client, f"{op} with per-key error must not cost the shared tier"

    def test_transport_logs_warning_per_key_logs_debug(self, caplog):
        _install(_FailingClient(RedisConnectionError("refused")))
        with caplog.at_level(logging.DEBUG, logger="agent.common.cache"):
            caplog.clear()
            cache.get_json("k")
        assert any(r.levelno == logging.WARNING and r.exc_info for r in caplog.records)
        _install(_FailingClient(ResponseError("WRONGTYPE")))
        with caplog.at_level(logging.DEBUG, logger="agent.common.cache"):
            caplog.clear()
            cache.get_json("k")
        assert not any(r.levelno == logging.WARNING for r in caplog.records)

    def test_breaker_suppresses_reconnect(self, _shared_store):
        from_url_calls = _shared_store
        _install(_FailingClient(RedisConnectionError("refused")))
        cache.get_json("k")
        assert cache._client is None
        n_after_trip = len(from_url_calls)
        cache.get_json("k")
        cache.set_json("k2", 1, ttl_seconds=60)
        assert len(from_url_calls) == n_after_trip, "cooldown must skip the store without rebuilding"


def _run_op(op: str) -> None:
    if op == "get":
        cache.get_json("k")
    elif op == "set":
        cache.set_json("k", 1, ttl_seconds=60)
    elif op == "delete":
        cache.delete("k")
    elif op == "eval":
        cache.eval_script("return 1", [], [])
    else:  # pragma: no cover - test helper
        raise AssertionError(op)


def test_no_shared_url_uses_local_only(monkeypatch):
    monkeypatch.delenv("REDIS_URL", raising=False)
    monkeypatch.setattr(redis.Redis, "from_url", _no_client_allowed)
    cache.reset_local_store()
    cache._client = None
    cache._client_failed_at = None
    try:
        assert cache._get_client() is None
        cache.set_json("k", {"a": 1}, ttl_seconds=60)
        assert cache.get_json("k") == {"a": 1}
        assert cache.delete("k") is True
        assert cache.get_json("k") is None
    finally:
        cache._client = None
        cache._client_failed_at = None
        cache.reset_local_store()


def _no_client_allowed(*_args, **_kwargs):
    raise AssertionError("must not build a real client without REDIS_URL")


@pytest.mark.parametrize("uptime", [1.0, 10_000.0], ids=["fresh-boot", "long-running"])
def test_cold_start_builds_the_client_whatever_the_uptime(monkeypatch, uptime):
    built = []

    def _from_url(*args, **kwargs):
        built.append((args, kwargs))
        return object()

    monkeypatch.setenv("REDIS_URL", "redis://cache.test:6379/0")
    monkeypatch.setattr(redis.Redis, "from_url", _from_url)
    monkeypatch.setattr(cache.time, "monotonic", lambda: uptime)
    cache.reset_local_store()
    cache._client = None
    cache._client_failed_at = None
    try:
        assert cache._get_client() is not None
        assert len(built) == 1
    finally:
        cache._client = None
        cache._client_failed_at = None
        cache.reset_local_store()


_PUBLIC_OPS: tuple[tuple[str, ...], ...] = (
    ("get_json", "read"),
    ("set_json", "write"),
    ("delete", "delete"),
    ("eval_script", "eval"),
)


def _call_public(name: str):
    if name == "get_json":
        return cache.get_json("k")
    if name == "set_json":
        return cache.set_json("k", {"a": 1}, ttl_seconds=60)
    if name == "delete":
        return cache.delete("k")
    if name == "eval_script":
        return cache.eval_script("return 1", [], [])
    raise AssertionError(name)  # pragma: no cover - test helper


@pytest.mark.usefixtures("_shared_store")
class TestAClientThatRefusesEverything:
    def test_each_function_returns_its_documented_fallback(self):
        refuse = RedisConnectionError("refused")
        _install(_FailingClient(refuse))
        assert cache.set_json("k", {"a": 1}, ttl_seconds=60) is None
        cache._client = _FailingClient(refuse)
        assert cache.get_json("k") == {"a": 1}, "the local tier did not answer the read"
        cache._client = _FailingClient(refuse)
        assert cache.delete("k") is False, "a failed shared delete must not report success"
        cache._client = _FailingClient(refuse)
        assert cache.get_json("k") is None, "the tombstone must hide the not-deleted server copy"
        cache._client = _FailingClient(refuse)
        assert cache.eval_script("return 1", [], []) is None

    def test_the_outage_is_logged_once_per_process_not_once_per_call(self, caplog):
        with caplog.at_level(logging.DEBUG, logger="agent.common.cache"):
            caplog.clear()
            for _ in range(4):
                for name, _label in _PUBLIC_OPS:
                    cache._client = _FailingClient(RedisConnectionError("refused"))
                    _call_public(name)

        warnings = [record for record in caplog.records if record.levelno == logging.WARNING]
        assert len(warnings) == 1, f"expected one warning, got {[r.message for r in warnings]}"
        assert warnings[0].exc_info, "the one warning is the one that carries the traceback"
        assert any(record.levelno == logging.DEBUG for record in caplog.records), "the rest must still be recorded"


class TestCounters:
    def test_the_local_tier_counts_hits_and_misses(self, monkeypatch):
        monkeypatch.delenv("REDIS_URL", raising=False)
        cache.reset_local_store()
        with cache.count_cache_operations():
            assert cache.get_json("cold") is None
            cache.set_json("warm", {"a": 1}, ttl_seconds=60)
            assert cache.get_json("warm") == {"a": 1}
            counters = cache.cache_counters()
        assert (counters.local_hits, counters.local_misses, counters.errors) == (1, 1, 0)

    def test_the_shared_tier_counts_separately(self, _shared_store):
        _install(_DictClient())
        with cache.count_cache_operations():
            assert cache.get_json("cold") is None
            cache.set_json("warm", {"a": 1}, ttl_seconds=60)
            assert cache.get_json("warm") == {"a": 1}
            counters = cache.cache_counters()
        assert (counters.shared_hits, counters.shared_misses) == (1, 1)
        assert (counters.local_hits, counters.local_misses) == (0, 0)

    def test_an_error_is_an_error_and_not_a_miss(self, _shared_store):
        _install(_FailingClient(RedisConnectionError("refused")))
        with cache.count_cache_operations():
            cache.get_json("k")
            counters = cache.cache_counters()
        assert counters.errors >= 1
        assert counters.shared_misses == 0

    async def test_reads_in_a_thread_and_in_a_child_task_count_for_the_turn(self, monkeypatch):
        monkeypatch.delenv("REDIS_URL", raising=False)
        cache.reset_local_store()

        async def read(key: str) -> None:
            cache.get_json(key)

        with cache.count_cache_operations():
            cache.get_json("direct")
            await asyncio.to_thread(cache.get_json, "in a thread")
            await asyncio.create_task(read("in a task"))
            counters = cache.cache_counters()
        assert counters.local_misses == 3

    def test_a_scope_does_not_leak_into_the_next_turn(self, monkeypatch):
        monkeypatch.delenv("REDIS_URL", raising=False)
        cache.reset_local_store()
        with cache.count_cache_operations():
            cache.get_json("a")
        with cache.count_cache_operations():
            assert cache.cache_counters().local_misses == 0
