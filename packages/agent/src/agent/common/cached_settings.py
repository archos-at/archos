import logging
import threading
import time
from collections.abc import Callable

logger = logging.getLogger(__name__)

_POSITIVE_TTL_SECONDS = 60.0
_NEGATIVE_TTL_SECONDS = 30.0


class CachedSettings[ValueT]:
    def __init__(self, name: str, fetch: Callable[[], dict[str, ValueT]]) -> None:
        self._name = name
        self._fetch = fetch
        self._held: tuple[dict[str, ValueT], float] | None = None
        self._lock = threading.Lock()

    def reset(self) -> None:
        with self._lock:
            self._held = None

    def resolve(self) -> dict[str, ValueT]:
        from agent.common.profiler import annotate_current_span

        with self._lock:
            held = self._held
        if held is not None and held[1] > time.monotonic():
            annotate_current_span(**{f"cache_{self._name}": "hit"})
            return held[0]

        annotate_current_span(**{f"cache_{self._name}": "miss"})
        try:
            settings = self._fetch()
        except Exception as exc:  # noqa: BLE001 - fail open by design
            logger.warning("Reading %s failed: %s", self._name, type(exc).__name__)
            settings = {}
        ttl = _POSITIVE_TTL_SECONDS if settings else _NEGATIVE_TTL_SECONDS
        with self._lock:
            self._held = (settings, time.monotonic() + ttl)
        return settings
