from __future__ import annotations

import json
import logging
import os
import threading
import time
from collections.abc import Iterator
from contextlib import contextmanager
from contextvars import ContextVar
from dataclasses import dataclass
from dataclasses import replace
from typing import Any

import redis
from redis import exceptions as redis_exceptions

logger = logging.getLogger(__name__)

_REDIS_URL_ENV = "REDIS_URL"

_MAX_LOCAL_ENTRIES = 2048

_local_store: dict[str, tuple[float, str]] = {}
_local_lock = threading.Lock()

_client: Any | None = None
_client_failed_at: float | None = None
_client_lock = threading.Lock()

_CLIENT_RETRY_SECONDS = 30.0


_STORE_DOWN_WARN_INTERVAL_SECONDS = 300.0

_store_down_warned_at: float | None = None
_warn_lock = threading.Lock()


@dataclass(frozen=True)
class CacheCounters:
    shared_hits: int = 0
    shared_misses: int = 0
    local_hits: int = 0
    local_misses: int = 0
    errors: int = 0

    def __bool__(self) -> bool:
        return any(vars(self).values())

    def as_facts(self, prefix: str = "cache") -> dict[str, int]:
        return {f"{prefix}_{name}": value for name, value in vars(self).items()}


@dataclass
class _Tally:
    counters: CacheCounters = CacheCounters()

    def add(self, deltas: dict[str, int]) -> None:
        self.counters = replace(
            self.counters, **{name: getattr(self.counters, name) + value for name, value in deltas.items()}
        )


_process_tally = _Tally()
_counters_lock = threading.Lock()

_turn_tally: ContextVar[_Tally | None] = ContextVar("turn_cache_tally", default=None)


def _count(**deltas: int) -> None:
    turn = _turn_tally.get()
    with _counters_lock:
        _process_tally.add(deltas)
        if turn is not None:
            turn.add(deltas)


def cache_counters() -> CacheCounters:
    return (_turn_tally.get() or _process_tally).counters


@contextmanager
def count_cache_operations() -> Iterator[None]:
    token = _turn_tally.set(_Tally())
    try:
        yield
    finally:
        _turn_tally.reset(token)


def _warn_store_down(message: str, *args: Any) -> None:
    global _store_down_warned_at
    now = time.monotonic()
    with _warn_lock:
        first = _store_down_warned_at is None or now - _store_down_warned_at >= _STORE_DOWN_WARN_INTERVAL_SECONDS
        if first:
            _store_down_warned_at = now
    if first:
        logger.warning(message, *args, exc_info=True)
    else:
        logger.debug(message, *args)


def _get_client() -> Any | None:
    global _client, _client_failed_at
    url = os.environ.get(_REDIS_URL_ENV)
    if not url:
        return None
    with _client_lock:
        if _client is not None:
            return _client
        if _client_failed_at is not None and time.monotonic() - _client_failed_at < _CLIENT_RETRY_SECONDS:
            return None
        try:
            _client = redis.Redis.from_url(
                url,
                decode_responses=True,
                socket_timeout=0.5,
                socket_connect_timeout=0.5,
            )
            return _client
        except Exception:
            _warn_store_down("Shared cache unavailable; using in-process fallback")
            _count(errors=1)
            _client_failed_at = time.monotonic()
            return None


def _mark_client_failed() -> None:
    global _client, _client_failed_at
    with _client_lock:
        _client = None
        _client_failed_at = time.monotonic()


_STORE_DOWN_ERRORS = (
    redis_exceptions.ConnectionError,
    redis_exceptions.TimeoutError,
    redis_exceptions.AuthenticationError,  # subclass of ConnectionError; persistent misconfig
    redis_exceptions.BusyLoadingError,  # subclass of ConnectionError; server starting
    redis_exceptions.NoPermissionError,  # ACL rejection is per-deployment, not per-key
    redis_exceptions.OutOfMemoryError,  # store full: every write fails, not this key
    redis_exceptions.ReadOnlyError,  # replica/failover: every write fails
    redis_exceptions.ClusterDownError,
    redis_exceptions.MasterDownError,
    redis_exceptions.InvalidResponse,
)


def _is_transport_error(exc: BaseException) -> bool:
    return isinstance(exc, _STORE_DOWN_ERRORS) and not isinstance(exc, redis_exceptions.MaxConnectionsError)


def _on_store_error(operation: str, key: str, exc: BaseException) -> None:
    _count(errors=1)
    if _is_transport_error(exc):
        _warn_store_down("Shared cache %s failed for %s; falling back", operation, key)
        _mark_client_failed()
    else:
        logger.debug("Shared cache %s rejected for %s: %s", operation, key, exc)


def _local_get(key: str) -> str | None:
    with _local_lock:
        entry = _local_store.get(key)
        if entry is None:
            return None
        expires_at, value = entry
        if time.monotonic() >= expires_at:
            _local_store.pop(key, None)
            return None
        return value


def _local_set(key: str, value: str, ttl_seconds: float) -> None:
    with _local_lock:
        if len(_local_store) >= _MAX_LOCAL_ENTRIES:
            for stale in sorted(_local_store, key=lambda k: _local_store[k][0])[: len(_local_store) // 4]:
                _local_store.pop(stale, None)
        _local_store[key] = (time.monotonic() + ttl_seconds, value)


def reset_local_store() -> None:
    global _store_down_warned_at
    with _local_lock:
        _local_store.clear()
    with _warn_lock:
        _store_down_warned_at = None
    with _counters_lock:
        _process_tally.counters = CacheCounters()
        if (turn := _turn_tally.get()) is not None:
            turn.counters = CacheCounters()


def get_json(key: str) -> Any | None:
    client = _get_client()
    if client is not None:
        try:
            raw = client.get(key)
            if raw is None:
                _count(shared_misses=1)
                return None
            value = json.loads(raw)
            _count(shared_hits=1)
            return value
        except Exception as exc:
            _on_store_error("read", key, exc)
            if not _is_transport_error(exc):
                return None
    raw = _local_get(key)
    if raw is None:
        _count(local_misses=1)
        return None
    try:
        value = json.loads(raw)
    except TypeError, ValueError:
        _count(errors=1)
        return None
    _count(local_hits=1)
    return value


def set_json(key: str, value: Any, ttl_seconds: float) -> None:
    try:
        raw = json.dumps(value)
    except TypeError, ValueError:
        logger.warning("Refusing to cache non-JSON-serializable value for %s", key)
        return
    client = _get_client()
    if client is not None:
        try:
            client.set(key, raw, px=int(ttl_seconds * 1000))
            return
        except Exception as exc:
            _on_store_error("write", key, exc)
            if not _is_transport_error(exc):
                return
    _local_set(key, raw, ttl_seconds)


def delete(key: str) -> None:
    client = _get_client()
    if client is not None:
        try:
            client.delete(key)
        except Exception as exc:
            _on_store_error("delete", key, exc)
    with _local_lock:
        _local_store.pop(key, None)


def eval_script(script: str, keys: list[str], args: list[Any]) -> Any | None:
    client = _get_client()
    if client is None:
        return None
    try:
        return client.eval(script, len(keys), *keys, *args)
    except Exception as exc:
        _count(errors=1)
        if _is_transport_error(exc):
            _warn_store_down("Shared cache eval failed")
            _mark_client_failed()
        else:
            logger.debug("Shared cache eval rejected by server: %s", exc)
        return None
