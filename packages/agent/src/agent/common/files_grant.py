from __future__ import annotations

import logging
import os
import threading
import time
from collections.abc import Iterator
from contextlib import contextmanager
from contextvars import ContextVar
from dataclasses import dataclass

from agent.common import bff_http

ACTOR_ENV = "FILES_ACTOR"
GRANT_PATH = "/api/internal/files/grant"
GRANT_TIMEOUT_SECONDS = 5.0
GRANT_RENEWED_BEFORE_SECONDS = 30
GRANT_REFUSED_FOR_SECONDS = 30.0
GRANTS_HELD_AT_MOST = 512

logger = logging.getLogger(__name__)

_run_until: ContextVar[int | None] = ContextVar("files_run_until", default=None)


@contextmanager
def run_until(deadline: float | None) -> Iterator[None]:
    bound = _run_until.set(int(deadline) if deadline else None)
    try:
        yield
    finally:
        _run_until.reset(bound)


@dataclass(frozen=True)
class _Grant:
    token: str | None
    usable_until: float


_grants: dict[tuple[str, str, int | None], _Grant] = {}
_grants_lock = threading.Lock()


def forget_grants() -> None:
    with _grants_lock:
        _grants.clear()


def _asked(organization_id: str, actor: str, until: int | None, now: float) -> _Grant:
    query = {"organizationId": organization_id, "actor": actor}
    if until is not None and until > now + GRANT_RENEWED_BEFORE_SECONDS:
        query["until"] = str(until)
    answer = bff_http.get_json(GRANT_PATH, timeout=GRANT_TIMEOUT_SECONDS, query=query)
    token = answer.get("token") if isinstance(answer, dict) else None
    expires_at = answer.get("expiresAt") if isinstance(answer, dict) else None
    if not isinstance(token, str) or not token or not isinstance(expires_at, int | float):
        raise bff_http.BffMalformedResponseError(f"{GRANT_PATH} answered no grant")
    return _Grant(token, float(expires_at) - GRANT_RENEWED_BEFORE_SECONDS)


def granted(organization_id: str) -> str | None:
    key = (organization_id, os.environ.get(ACTOR_ENV) or "agent", _run_until.get())
    now = time.time()
    with _grants_lock:
        held = _grants.get(key)
    if held is not None and held.usable_until > now:
        return held.token
    try:
        grant = _asked(*key, now)
    except bff_http.BffError as exc:
        logger.warning(
            "the BFF granted no file service grant for %s (%s); the call falls back to the retiring way",
            organization_id,
            type(exc).__name__,
        )
        grant = _Grant(None, now + GRANT_REFUSED_FOR_SECONDS)
    with _grants_lock:
        if len(_grants) >= GRANTS_HELD_AT_MOST:
            _forget_ended(now)
        _grants[key] = grant
    return grant.token


def _forget_ended(now: float) -> None:
    for ended in [key for key, held in _grants.items() if held.usable_until <= now]:
        del _grants[ended]
