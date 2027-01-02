from __future__ import annotations

import contextvars
import dataclasses
import logging
import os
import threading
from collections import OrderedDict
from collections.abc import Sequence
from typing import Any

from agent.citations.entries import SourceEntry
from agent.citations.entries import normalize_url
from agent.citations.registry import SourceRegistry
from agent.common.grounding_block import SourceRegion

logger = logging.getLogger(__name__)


_session_source_registry: contextvars.ContextVar[SourceRegistry | None] = contextvars.ContextVar(
    "_session_source_registry", default=None
)


_MAX_SESSION_REGISTRIES = 1000


_session_registries: OrderedDict[str, SourceRegistry] = OrderedDict()


_session_registries_lock = threading.Lock()


_REGISTRY_CACHE_PREFIX = "citations:"


_REGISTRY_CACHE_TTL_SECONDS = int(os.environ.get("CITATION_REGISTRY_TTL_SECONDS", "86400"))


_PASSAGES_KEY = "passages"
_OPENABLE_KEY = "openable_links"


def _entry_from_cached(item: dict[str, Any]) -> SourceEntry:
    known = {field.name: item[field.name] for field in dataclasses.fields(SourceEntry) if field.name in item}
    regions = map(SourceRegion.from_cached, item.get("regions") or [])
    return SourceEntry(**{**known, "regions": [region for region in regions if region is not None]})


def _registry_from_cached_entries(entries: Any) -> SourceRegistry:
    registry = SourceRegistry()
    if not isinstance(entries, list):
        return registry
    passages: list[Any] = []
    for item in entries:
        if not isinstance(item, dict):
            continue
        if _PASSAGES_KEY in item:
            passages = item[_PASSAGES_KEY] if isinstance(item[_PASSAGES_KEY], list) else []
            registry.openable_links.add(url for url in item.get(_OPENABLE_KEY) or [] if isinstance(url, str))
            continue
        try:
            registry.add(_entry_from_cached(item))
        except Exception:
            logger.debug("Skipping malformed cached source entry", exc_info=True)
    for item in passages:
        if isinstance(item, dict) and isinstance(item.get("id"), str) and isinstance(item.get("entry"), dict):
            try:
                registry.restore_passage(item["id"], _entry_from_cached(item["entry"]))
            except Exception:
                logger.debug("Skipping malformed cached passage", exc_info=True)
    return registry


def persist_session_registry(session_id: str | None) -> list[dict[str, Any]] | None:
    if not session_id:
        return None
    with _session_registries_lock:
        registry = _session_registries.get(session_id)
    if registry is None or not (registry._all or registry.openable_links.all()):
        return None
    from agent.common import cache

    passages = [{"id": passage.id, "entry": dataclasses.asdict(passage.entry)} for passage in registry.passages()]
    openable = registry.openable_links.all()
    entries = [
        *(dataclasses.asdict(entry) for entry in registry._all),
        {_PASSAGES_KEY: passages, _OPENABLE_KEY: openable},
    ]
    cache.set_json(f"{_REGISTRY_CACHE_PREFIX}{session_id}", entries, _REGISTRY_CACHE_TTL_SECONDS)
    return entries


def forget_session_registry(session_id: str) -> None:
    from agent.common import cache

    with _session_registries_lock:
        _session_registries.pop(session_id, None)
    cache.delete(f"{_REGISTRY_CACHE_PREFIX}{session_id}")


def held_session_registry(session_id: str) -> SourceRegistry | None:
    from agent.common.profiler import annotate_current_span

    with _session_registries_lock:
        if session_id in _session_registries:
            _session_registries.move_to_end(session_id)
            annotate_current_span(cache_citation_registry="hit")
            return _session_registries[session_id]

    from agent.common import cache

    hydrated: SourceRegistry | None = None
    try:
        entries = cache.get_json(f"{_REGISTRY_CACHE_PREFIX}{session_id}")
        if entries:
            hydrated = _registry_from_cached_entries(entries)
    except Exception:
        logger.debug("Citation registry hydration failed for %s", session_id, exc_info=True)
    annotate_current_span(cache_citation_registry="hit-shared" if hydrated is not None else "miss")
    return _adopt(session_id, hydrated) if hydrated is not None else None


def _adopt(session_id: str, registry: SourceRegistry) -> SourceRegistry:
    with _session_registries_lock:
        if session_id in _session_registries:
            _session_registries.move_to_end(session_id)
            return _session_registries[session_id]
        _session_registries[session_id] = registry
        while len(_session_registries) > _MAX_SESSION_REGISTRIES:
            _session_registries.popitem(last=False)
        return registry


def adopt_session_registry(session_id: str, entries: list[dict[str, Any]] | None) -> SourceRegistry:
    return _adopt(session_id, _registry_from_cached_entries(entries))


_turn_captured_sources: contextvars.ContextVar[list[SourceEntry] | None] = contextvars.ContextVar(
    "_turn_captured_sources", default=None
)


def begin_turn_capture() -> contextvars.Token:
    return _turn_captured_sources.set([])


def end_turn_capture(token: contextvars.Token) -> None:
    _turn_captured_sources.reset(token)


def record_turn_capture(entries: Sequence[SourceEntry]) -> None:
    log = _turn_captured_sources.get()
    if log is not None:
        log.extend(entries)


def get_turn_captures() -> list[SourceEntry]:
    log = _turn_captured_sources.get()
    if not log:
        return []
    seen: set[str] = set()
    unique: list[SourceEntry] = []
    for entry in log:
        identity = normalize_url(entry.url) if entry.url else (entry.citation_key or "").lower()
        if not identity or identity in seen:
            continue
        seen.add(identity)
        unique.append(entry)
    return unique


def set_session_registry(registry: SourceRegistry | None) -> contextvars.Token:
    return _session_source_registry.set(registry)


def reset_session_registry(token: contextvars.Token) -> None:
    _session_source_registry.reset(token)


def get_session_registry() -> SourceRegistry | None:
    return _session_source_registry.get()
