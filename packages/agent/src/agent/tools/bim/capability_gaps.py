from __future__ import annotations

import logging
import re
import threading
from typing import Any

logger = logging.getLogger(__name__)

MAX_VALUE_CHARS = 120

_NAME_SHAPED = re.compile(r"^[\w .\-]{1,60}$", re.UNICODE)

UNEXPORTABLE = "<nicht exportierbar>"

MAX_ESCALATIONS = 50


def _one_line(value: Any) -> str:
    text = str(value or "").strip()
    text = "".join(character for character in text if character.isprintable())
    return text[:MAX_VALUE_CHARS]


class _Escalations:
    def __init__(self) -> None:
        self._seen: set[tuple[str, str, str]] = set()
        self._lock = threading.Lock()

    def first_time(self, key: tuple[str, str, str]) -> bool:
        with self._lock:
            if key in self._seen or len(self._seen) >= MAX_ESCALATIONS:
                return False
            self._seen.add(key)
            return True

    def reset(self) -> None:
        with self._lock:
            self._seen.clear()


_escalations = _Escalations()


def reset_escalations_for_tests() -> None:
    _escalations.reset()


def record_gap(*, surface: str, field: str, asked_for: Any, known: Any = ()) -> None:
    value = _one_line(asked_for)
    if not value or not _escalations.first_time((surface, field, value)):
        return
    exportable = value if _NAME_SHAPED.match(value) else UNEXPORTABLE
    try:
        logger.error(
            "ifc spatial surface: no %s named %r — a caller wanted a capability this surface does not have",
            field,
            exportable,
            extra={
                "ifc_capability_gap": True,
                "ifc_gap_surface": surface,
                "ifc_gap_field": field,
                "ifc_gap_asked_for": exportable,
                "ifc_gap_known": ", ".join(sorted(str(name) for name in known)),
            },
        )
    except Exception:  # noqa: BLE001 — a logging handler that raises is not ours to re-raise into an answer
        logger.debug("the capability gap could not be escalated", exc_info=True)
