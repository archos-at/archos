from __future__ import annotations

import base64
import binascii
import logging
from collections.abc import Mapping
from dataclasses import dataclass
from typing import Any

from agent.common import bff_http
from agent.common import cache as shared_cache

from .runner_client import WORKSPACE

logger = logging.getLogger(__name__)

DESIGN_ROUTE = "/api/internal/design-system"

DESIGN_DIR = f"{WORKSPACE}design/"

FOLDER_TTL_SECONDS = 24 * 60 * 60

NOT_MODIFIED = 304

_REQUEST_TIMEOUT_SECONDS = 10.0


class DesignSystemUnavailable(Exception): ...


@dataclass(frozen=True)
class DesignSystem:
    name: str
    scope: str
    revision: str
    files: Mapping[str, bytes]

    @property
    def size(self) -> int:
        return sum(len(body) for body in self.files.values())

    def mounted(self) -> dict[str, bytes]:
        return {f"{DESIGN_DIR}{path}": body for path, body in self.files.items()}

    def trace(self) -> dict[str, str]:
        return {"scope": self.scope, "name": self.name, "revision": self.revision}

    def to_cache(self) -> dict[str, Any]:
        files = [{"path": path, "base64": base64.b64encode(body).decode("ascii")} for path, body in self.files.items()]
        return {"name": self.name, "scope": self.scope, "revision": self.revision, "files": files}


def _folder_key(revision: str) -> str:
    return f"designsystem:{revision}"


def _revision_key(conversation_id: str) -> str:
    return f"designsystem:conversation:{conversation_id}"


def design_from_payload(payload: Any) -> DesignSystem:
    if not isinstance(payload, dict):
        raise DesignSystemUnavailable("the design system came back malformed")
    name, scope, revision, listed = (payload.get(key) for key in ("name", "scope", "revision", "files"))
    if not (isinstance(name, str) and isinstance(scope, str) and isinstance(revision, str) and revision):
        raise DesignSystemUnavailable("the design system came back malformed")
    try:
        files = {path: base64.b64decode(data, validate=True) for path, data in _listed(listed)}
    except (binascii.Error, ValueError) as exc:
        raise DesignSystemUnavailable("the design system came back malformed") from exc
    return DesignSystem(name=name, scope=scope, revision=revision, files=files)


def _listed(listed: Any) -> list[tuple[str, str]]:
    if not isinstance(listed, list):
        raise DesignSystemUnavailable("the design system came back malformed")
    return [
        (entry["path"], entry["base64"])
        for entry in listed
        if isinstance(entry, dict) and isinstance(entry.get("path"), str) and isinstance(entry.get("base64"), str)
    ]


def _cached(revision: Any) -> DesignSystem | None:
    if not isinstance(revision, str):
        return None
    held = shared_cache.get_json(_folder_key(revision))
    try:
        return design_from_payload(held) if held is not None else None
    except DesignSystemUnavailable:
        return None


def fetch_design_system(conversation_id: str, headers: Mapping[str, str]) -> DesignSystem:
    held = _cached(shared_cache.get_json(_revision_key(conversation_id)))
    sent = dict(headers)
    if held is not None:
        sent["If-None-Match"] = f'"{held.revision}"'
    try:
        payload = bff_http.get_json(
            DESIGN_ROUTE, query={"conversation_id": conversation_id}, headers=sent, timeout=_REQUEST_TIMEOUT_SECONDS
        )
    except bff_http.BffRefusedError as exc:
        if exc.status == NOT_MODIFIED and held is not None:
            return held
        logger.warning("The design system was refused (%s)", exc.status)
        raise DesignSystemUnavailable(f"the design system was refused ({exc.status})") from exc
    except bff_http.BffError as exc:
        logger.warning("The design system could not be fetched: %s", type(exc).__name__)
        raise DesignSystemUnavailable("the design system could not be fetched") from exc
    design = design_from_payload(payload)
    shared_cache.set_json(_folder_key(design.revision), design.to_cache(), FOLDER_TTL_SECONDS)
    shared_cache.set_json(_revision_key(conversation_id), design.revision, FOLDER_TTL_SECONDS)
    return design
