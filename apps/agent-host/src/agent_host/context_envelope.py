from __future__ import annotations

import hmac
import json
import logging
import os
from typing import Any

from starlette.types import ASGIApp
from starlette.types import Receive
from starlette.types import Scope
from starlette.types import Send

from agent.project_context import REQUEST_CONTEXT_ENVELOPE_HEADER
from agent.project_context import REQUEST_CONTEXT_ENVELOPE_SIG_HEADER
from agent.project_context import RequestContext
from agent_host.health import HEALTH_PATH
from agent_host.routes.documents_learned import LEARNED_PATH
from agent_host.routes.drawing_renditions import DXF_RENDITION_PATH

logger = logging.getLogger(__name__)

ENVELOPE_EXEMPT_HTTP_PATH_PREFIXES: tuple[str, ...] = (
    "/health",
    "/v1/collections",
    "/v1/documents",
    "/v1/data_sources",
    "/v1/jobs/async/job",
    "/v1/drafts",
)
ENVELOPE_EXEMPT_WEBSOCKET_PATH_PREFIXES: tuple[str, ...] = ()

_WS_POLICY_VIOLATION = 1008

_INTERNAL_TOKEN_HEADER_NAMES: tuple[bytes, ...] = (b"x-internal-token",)

OPEN_HTTP_PATH_PREFIXES: tuple[str, ...] = (HEALTH_PATH,)
FILES_CALLBACK_HTTP_PATHS: tuple[str, ...] = (LEARNED_PATH, DXF_RENDITION_PATH)


def _path_matches(path: str, prefixes: tuple[str, ...]) -> bool:
    for prefix in prefixes:
        if path == prefix or path.startswith(f"{prefix}/"):
            return True
    return False


def _header(headers: dict[bytes, bytes], name: str) -> str | None:
    raw = headers.get(name.encode("ascii"))
    if raw is None:
        return None
    return raw.decode("utf-8", errors="replace")


def _is_internal_token_call(headers: dict[bytes, bytes], token_env: str = "INTERNAL_API_TOKEN") -> bool:
    secret = os.environ.get(token_env)
    if not secret:
        return False
    for name in _INTERNAL_TOKEN_HEADER_NAMES:
        provided = headers.get(name)
        if provided is not None and hmac.compare_digest(provided.decode("utf-8", errors="replace"), secret):
            return True
    return False


def _user_type(scope: Scope) -> str | None:
    user: dict[str, Any] = (scope.get("state") or {}).get("user") or {}
    return user.get("type")


def _carries_proof(scope: Scope, path: str, headers: dict[bytes, bytes]) -> bool:
    return (
        _user_type(scope) == "jwt"
        or _is_internal_token_call(headers)
        or _has_valid_envelope(headers)
        or (path in FILES_CALLBACK_HTTP_PATHS and _is_internal_token_call(headers, "FILES_CALLBACK_TOKEN"))
    )


def _has_valid_envelope(headers: dict[bytes, bytes]) -> bool:
    envelope = _header(headers, REQUEST_CONTEXT_ENVELOPE_HEADER)
    sig = _header(headers, REQUEST_CONTEXT_ENVELOPE_SIG_HEADER)
    secret = os.environ.get("INTERNAL_API_TOKEN")
    return RequestContext.from_envelope(envelope, sig, secret) is not None


async def _send_json(send: Send, status: int, body: dict[str, str]) -> None:
    payload = json.dumps(body).encode()
    headers = [[b"content-type", b"application/json"], [b"content-length", str(len(payload)).encode()]]
    await send({"type": "http.response.start", "status": status, "headers": headers})
    await send({"type": "http.response.body", "body": payload})


class RequestContextEnvelopeMiddleware:
    def __init__(
        self,
        app: ASGIApp,
        *,
        require_auth: bool = False,
        exempt_http_path_prefixes: tuple[str, ...] = ENVELOPE_EXEMPT_HTTP_PATH_PREFIXES,
        exempt_websocket_path_prefixes: tuple[str, ...] = ENVELOPE_EXEMPT_WEBSOCKET_PATH_PREFIXES,
    ) -> None:
        self.app = app
        self._require_auth = require_auth
        self._exempt_http = tuple(exempt_http_path_prefixes)
        self._exempt_websocket = tuple(exempt_websocket_path_prefixes)
        logger.info(
            "RequestContextEnvelopeMiddleware: require_auth=%s exempt_http=%s exempt_websocket=%s",
            require_auth,
            self._exempt_http,
            self._exempt_websocket,
        )

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        scope_type = scope.get("type")
        if scope_type not in ("http", "websocket"):
            await self.app(scope, receive, send)
            return

        if not self._require_auth:
            await self.app(scope, receive, send)
            return

        path: str = scope.get("path", "")
        headers: dict[bytes, bytes] = dict(scope.get("headers") or [])

        if scope_type == "http" and not _path_matches(path, OPEN_HTTP_PATH_PREFIXES):
            if not _carries_proof(scope, path, headers):
                logger.warning("Rejecting http %s: no valid token, signed envelope or internal token", path)
                await _send_json(send, 401, {"detail": "authentication required", "error": "authentication_required"})
                return

        exempt = self._exempt_http if scope_type == "http" else self._exempt_websocket
        if (
            _path_matches(path, exempt)
            or not self._needs_envelope(scope)
            or _is_internal_token_call(headers)
            or _has_valid_envelope(headers)
        ):
            await self.app(scope, receive, send)
            return

        logger.warning(
            "Rejecting %s %s: neither a valid X-Request-Context envelope nor the internal token",
            scope_type,
            path,
        )
        await self._reject(scope_type, receive, send)

    @staticmethod
    def _needs_envelope(scope: Scope) -> bool:
        return scope["type"] == "websocket" or _user_type(scope) == "jwt"

    @staticmethod
    async def _reject(scope_type: str, receive: Receive, send: Send) -> None:
        if scope_type == "http":
            body = {"detail": "missing or invalid X-Request-Context envelope", "error": "context_envelope_required"}
            await _send_json(send, 403, body)
            return

        message = await receive()
        if message.get("type") == "websocket.connect":
            await send({"type": "websocket.close", "code": _WS_POLICY_VIOLATION})
        else:  # pragma: no cover - defensive; ASGI servers always send connect first
            await send({"type": "websocket.close", "code": _WS_POLICY_VIOLATION})
