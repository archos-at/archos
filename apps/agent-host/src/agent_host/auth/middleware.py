import logging
from typing import Any

from starlette.types import ASGIApp
from starlette.types import Receive
from starlette.types import Scope
from starlette.types import Send

from agent.auth.request_identity import user_context

from .request_trace import get_request_trace_tags
from .request_trace import install_request_trace_span_injection
from .request_trace import request_trace_tag_context
from .utils import _load_trace_client_id_mode
from .utils import _load_trace_client_id_secret
from .utils import _load_trace_client_ip_headers
from .utils import _load_trace_user_identity_mode
from .utils import _load_trace_user_identity_secret
from .utils import attach_request_to_active_trace
from .utils import build_request_trace_tags as _build_request_trace_tags
from .utils import is_headless_request

logger = logging.getLogger(__name__)


def get_current_trace_tags() -> dict[str, str]:
    return get_request_trace_tags()


def build_request_trace_tags(
    headers: dict[bytes, bytes],
    scope: Scope,
    user: dict[str, Any],
) -> dict[str, str]:
    return _build_request_trace_tags(
        headers,
        scope,
        user,
        user_identity_mode=_load_trace_user_identity_mode(),
        user_identity_secret=_load_trace_user_identity_secret(),
        client_id_mode=_load_trace_client_id_mode(),
        client_id_secret=_load_trace_client_id_secret(),
        client_ip_headers=_load_trace_client_ip_headers(),
    )


def extract_auth_token(headers: dict[bytes, bytes]) -> str | None:
    auth = headers.get(b"authorization", b"").decode()
    if auth.startswith("Bearer "):
        return auth[7:]

    cookie = headers.get(b"cookie", b"").decode()
    for part in cookie.split(";"):
        part = part.strip()
        if part.startswith("idToken="):
            return part[8:]
    return None


async def _validated_user(token: str, validators: list) -> dict[str, Any] | None:
    for validator in validators:
        if not validator.can_handle(token):
            continue
        user, error_code = await validator.validate(token)
        if user is not None:
            return user
        logger.debug("%s refused the token: %s", type(validator).__name__, error_code)
    return None


def detect_internal_caller(headers: dict[bytes, bytes]) -> dict[str, Any]:
    token = extract_auth_token(headers)
    headless = is_headless_request(headers)
    marks = {"headless": True} if headless else {}
    if token:
        return {"type": "unverified_jwt", "token": token, **marks}
    return {"type": "internal", **marks}


async def resolve_request_user(headers: dict[bytes, bytes], *, validators: list) -> dict[str, Any]:
    token = extract_auth_token(headers)
    user = await _validated_user(token, validators) if token else None
    if user is None:
        return detect_internal_caller(headers)
    if is_headless_request(headers):
        user["headless"] = True
    return user


class AuthMiddleware:
    def __init__(self, app: ASGIApp, validators: list | None = None) -> None:
        self.app = app
        self._validators: list = validators or []
        self._trace_user_identity_mode: str = _load_trace_user_identity_mode()
        self._trace_user_identity_secret: str | None = _load_trace_user_identity_secret()
        self._trace_client_id_mode: str = _load_trace_client_id_mode()
        self._trace_client_id_secret: str | None = _load_trace_client_id_secret()
        self._trace_client_ip_headers: list[str] = _load_trace_client_ip_headers()
        install_request_trace_span_injection()

        logger.info("AuthMiddleware: validators=%s", [type(v).__name__ for v in self._validators])
        logger.info(
            "AuthMiddleware trace user identity mode=%s secret_configured=%s",
            self._trace_user_identity_mode,
            bool(self._trace_user_identity_secret),
        )
        logger.info(
            "AuthMiddleware trace client id mode=%s secret_configured=%s ip_headers=%s",
            self._trace_client_id_mode,
            bool(self._trace_client_id_secret),
            self._trace_client_ip_headers,
        )

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return

        headers = dict(scope.get("headers", []))
        user = await resolve_request_user(headers, validators=self._validators)
        if "state" not in scope:
            scope["state"] = {}
        scope["state"]["user"] = user
        request_trace_tags = attach_request_to_active_trace(
            headers,
            scope,
            user,
            user_identity_mode=self._trace_user_identity_mode,
            user_identity_secret=self._trace_user_identity_secret,
            client_id_mode=self._trace_client_id_mode,
            client_id_secret=self._trace_client_id_secret,
            client_ip_headers=self._trace_client_ip_headers,
        )

        with user_context(user), request_trace_tag_context(request_trace_tags):
            await self.app(scope, receive, send)
