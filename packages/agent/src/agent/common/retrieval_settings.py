import logging

from agent.common import bff_http
from agent.common.cached_settings import CachedSettings

logger = logging.getLogger(__name__)

_REQUEST_TIMEOUT_SECONDS = 5.0

_BOUNDS: dict[str, tuple[int, int]] = {
    "knowledge.top_k": (1, 50),
    "knowledge.max_chunks_per_document": (0, 10),
    "knowledge.relevance_floor_pct": (0, 90),
    "surface.chunk_top_k": (1, 100),
    "surface.max_files": (1, 4),
    "web.max_results": (1, 10),
    "web.advanced_max_results": (1, 10),
    "ris.max_results": (1, 50),
    "ris.page_size": (10, 100),
    "ris_catalog.max_matches": (1, 20),
    "lessons.holdout_pct": (0, 50),
    "chat.answer_streaming": (0, 1),
}

_ALLOWED_VALUES: dict[str, frozenset[int]] = {
    "ris.page_size": frozenset({10, 20, 50, 100}),
    "chat.answer_streaming": frozenset({0, 1}),
}


def sanitize_retrieval_settings(data: object) -> dict[str, int]:
    if not isinstance(data, dict):
        logger.warning("Ignoring retrieval settings: expected JSON object, got %s", type(data).__name__)
        return {}
    settings: dict[str, int] = {}
    for key, value in data.items():
        bounds = _BOUNDS.get(key)
        if bounds is None:
            logger.debug("Dropping unknown retrieval setting %r", key)
            continue
        if isinstance(value, bool) or not isinstance(value, int):
            logger.warning("Dropping non-integer retrieval setting %r=%r", key, value)
            continue
        if value < bounds[0] or value > bounds[1]:
            logger.warning("Dropping out-of-bounds retrieval setting %r=%d (allowed %d..%d)", key, value, *bounds)
            continue
        allowed = _ALLOWED_VALUES.get(key)
        if allowed is not None and value not in allowed:
            logger.warning("Dropping retrieval setting %r=%d (allowed values %s)", key, value, sorted(allowed))
            continue
        settings[key] = value
    return settings


def _fetch_settings() -> dict[str, int]:
    if not bff_http.internal_token():
        return {}
    payload = bff_http.get_json("/api/internal/retrieval-settings", timeout=_REQUEST_TIMEOUT_SECONDS)
    if not isinstance(payload, dict):
        return {}
    settings = payload.get("settings")
    return sanitize_retrieval_settings(settings) if settings else {}


_settings = CachedSettings[int]("retrieval_settings", lambda: _fetch_settings())


def reset_retrieval_settings_cache() -> None:
    _settings.reset()


def get_retrieval_setting(key: str, fallback: int) -> int:
    if key not in _BOUNDS:
        logger.warning("get_retrieval_setting: unknown key %r, using fallback %d", key, fallback)
        return fallback
    return _settings.resolve().get(key, fallback)
