from __future__ import annotations

import base64
import hashlib
import hmac
import json
import os
from unittest.mock import AsyncMock

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from agent_host.auth import AuthMiddleware
from agent_host.context_envelope import ENVELOPE_EXEMPT_HTTP_PATH_PREFIXES
from agent_host.context_envelope import ENVELOPE_EXEMPT_WEBSOCKET_PATH_PREFIXES
from agent_host.context_envelope import RequestContextEnvelopeMiddleware
from agent_host.context_envelope import _path_matches

SECRET = "envelope-test-secret"  # noqa: S105 - test fixture value, not a real credential


def _sign(raw_json: str, secret: str) -> str:
    return hmac.new(secret.encode("utf-8"), raw_json.encode("utf-8"), hashlib.sha256).hexdigest()


def _envelope_headers(payload: dict, secret: str | None = SECRET) -> list[tuple[bytes, bytes]]:
    raw = json.dumps(payload)
    header = base64.urlsafe_b64encode(raw.encode("utf-8")).decode("ascii").rstrip("=")
    headers = [(b"x-request-context", header.encode())]
    if secret:
        headers.append((b"x-request-context-sig", _sign(raw, secret).encode()))
    return headers


def _http_scope(
    path: str,
    *,
    user: dict | None = None,
    extra_headers: list[tuple[bytes, bytes]] | None = None,
) -> dict:
    headers: list[tuple[bytes, bytes]] = [(b"host", b"internal.local")]
    if extra_headers:
        headers.extend(extra_headers)
    return {
        "type": "http",
        "path": path,
        "headers": headers,
        "state": {"user": user or {}},
    }


def _ws_scope(path: str, *, extra_headers: list[tuple[bytes, bytes]] | None = None) -> dict:
    headers: list[tuple[bytes, bytes]] = [(b"host", b"internal.local")]
    if extra_headers:
        headers.extend(extra_headers)
    return {"type": "websocket", "path": path, "headers": headers}


@pytest.fixture
def capture_asgi():
    calls: list[str] = []

    async def app(scope, receive, send):
        calls.append(scope["path"])

    return app, calls


@pytest.fixture(autouse=True)
def _clear_internal_token(monkeypatch):
    monkeypatch.delenv("INTERNAL_API_TOKEN", raising=False)


class TestDisabledWhenAuthNotRequired:
    @pytest.mark.asyncio
    async def test_passes_through_when_require_auth_false(self, capture_asgi):
        app, calls = capture_asgi
        mw = RequestContextEnvelopeMiddleware(app, require_auth=False)
        scope = _http_scope("/v1/jobs/async/submit", user={"type": "jwt"})

        await mw(scope, AsyncMock(), AsyncMock())

        assert calls == ["/v1/jobs/async/submit"]


VERIFIED = {"type": "jwt", "sub": "user-1"}


class _OneToken:
    def can_handle(self, token: str) -> bool:
        return True

    async def validate(self, token: str) -> tuple[dict | None, str | None]:
        return (dict(VERIFIED), None) if token == "good" else (None, "invalid_token")


def _client(*, require_auth: bool) -> TestClient:
    app = FastAPI()

    @app.api_route("/{path:path}", methods=["GET", "POST"])
    async def anything(path: str) -> dict[str, str]:
        return {"path": path}

    app.add_middleware(RequestContextEnvelopeMiddleware, require_auth=require_auth)
    app.add_middleware(AuthMiddleware, validators=[_OneToken()])
    return TestClient(app)


def _envelope_as_text() -> dict[str, str]:
    payload = {"projectCollectionName": "proj_alpha"}
    return {name.decode(): value.decode() for name, value in _envelope_headers(payload)}


UNPROVEN = [
    {},
    {"authorization": "Bearer forged"},
    {"cookie": "idToken=forged"},
    {"x-internal-token": "guess"},
    {"x-request-context": "e30", "x-request-context-sig": "0" * 64},
    {"x-admin-token": "anything"},
]


class TestProof:
    @pytest.fixture(autouse=True)
    def tokens(self, monkeypatch):
        monkeypatch.setenv("INTERNAL_API_TOKEN", SECRET)
        monkeypatch.setenv("FILES_CALLBACK_TOKEN", "files-callback")

    @pytest.mark.parametrize("headers", UNPROVEN)
    @pytest.mark.parametrize(
        "path", ["/v1/documents/job-1/status", "/v1/collections", "/v1/admin/oib/reingest", "/healthz", "/docs"]
    )
    def test_no_proof_is_refused(self, path, headers):
        response = _client(require_auth=True).get(path, headers=headers)

        assert response.status_code == 401
        assert response.json()["error"] == "authentication_required"

    @pytest.mark.parametrize(
        "headers",
        [
            {"authorization": "Bearer good"},
            {"cookie": "idToken=good"},
            _envelope_as_text(),
            {"x-internal-token": SECRET},
        ],
    )
    def test_each_proof_passes(self, headers):
        assert _client(require_auth=True).get("/v1/documents/job-1/status", headers=headers).status_code == 200

    @pytest.mark.parametrize("path", ["/v1/documents/learned", "/v1/renditions/dxf"])
    def test_the_file_service_token_passes_on_its_own_routes(self, path):
        headers = {"x-internal-token": "files-callback"}

        assert _client(require_auth=True).post(path, headers=headers).status_code == 200

    def test_the_file_service_token_opens_nothing_else(self):
        headers = {"x-internal-token": "files-callback"}

        assert _client(require_auth=True).get("/v1/collections", headers=headers).status_code == 401

    def test_health_stays_open(self):
        assert _client(require_auth=True).get("/health").status_code == 200

    @pytest.mark.parametrize("headers", UNPROVEN)
    def test_nothing_is_refused_when_auth_is_not_required(self, headers):
        assert _client(require_auth=False).get("/v1/collections", headers=headers).status_code == 200


class TestExemptPaths:
    @pytest.mark.asyncio
    @pytest.mark.parametrize(
        "path",
        [
            "/health",
            "/v1/collections/s_abc/documents",
            "/v1/documents/job-1/status",
            "/v1/data_sources",
            "/v1/drafts/s_abc",
            "/v1/jobs/async/job/abc",
            "/v1/jobs/async/job/abc/cancel",
        ],
    )
    async def test_exempt_path_passes_without_envelope(self, capture_asgi, path):
        app, calls = capture_asgi
        mw = RequestContextEnvelopeMiddleware(app, require_auth=True)

        await mw(_http_scope(path, user={"type": "jwt"}), AsyncMock(), AsyncMock())

        assert calls == [path]

    @pytest.mark.asyncio
    async def test_lifespan_scope_reaches_inner_app(self):
        calls: list[str] = []

        async def app(scope, receive, send):
            calls.append(scope["type"])

        mw = RequestContextEnvelopeMiddleware(app, require_auth=True)
        await mw({"type": "lifespan"}, AsyncMock(), AsyncMock())

        assert calls == ["lifespan"]


class TestDenyByDefault:
    @pytest.mark.asyncio
    @pytest.mark.parametrize(
        "path",
        [
            "/chat",
            "/chat/stream",
            "/v1/chat",
            "/v1/chat/stream",
            "/v1/chat/completions",
            "/v1/workflow",
            "/v1/workflow/stream",
            "/generate",
            "/generate/stream",
            "/v1/jobs/async/submit",
            "/v1/internal/skills/submit",
            "/v1/some/new/workflow",
            "/v1/collections-admin",
            "/v1/admin/oib/sync",
        ],
    )
    async def test_jwt_without_envelope_rejected(self, capture_asgi, path):
        app, calls = capture_asgi
        mw = RequestContextEnvelopeMiddleware(app, require_auth=True)
        messages: list[dict] = []

        async def send(msg):
            messages.append(msg)

        await mw(_http_scope(path, user={"type": "jwt", "sub": "user-1"}), AsyncMock(), send)

        assert calls == []
        assert messages[0]["status"] == 403


class TestExemptions:
    @pytest.mark.asyncio
    async def test_valid_internal_token_call_exempt_even_with_jwt_type(self, monkeypatch, capture_asgi):
        monkeypatch.setenv("INTERNAL_API_TOKEN", "internal-secret")
        app, calls = capture_asgi
        mw = RequestContextEnvelopeMiddleware(app, require_auth=True)
        scope = _http_scope(
            "/v1/jobs/async/submit",
            user={"type": "jwt"},
            extra_headers=[(b"x-internal-token", b"internal-secret")],
        )

        await mw(scope, AsyncMock(), AsyncMock())

        assert calls == ["/v1/jobs/async/submit"]

    @pytest.mark.asyncio
    async def test_wrong_internal_token_does_not_exempt(self, monkeypatch, capture_asgi):
        monkeypatch.setenv("INTERNAL_API_TOKEN", "internal-secret")
        app, calls = capture_asgi
        mw = RequestContextEnvelopeMiddleware(app, require_auth=True)
        messages: list[dict] = []

        async def send(msg):
            messages.append(msg)

        scope = _http_scope(
            "/v1/jobs/async/submit",
            user={"type": "jwt"},
            extra_headers=[(b"x-internal-token", b"wrong-token")],
        )

        await mw(scope, AsyncMock(), send)

        assert calls == []
        assert messages[0]["status"] == 403


class TestHttpEnforcement:
    @pytest.mark.asyncio
    async def test_authenticated_jwt_without_envelope_rejected_403(self, capture_asgi):
        app, calls = capture_asgi
        mw = RequestContextEnvelopeMiddleware(app, require_auth=True)
        messages: list[dict] = []

        async def send(msg):
            messages.append(msg)

        scope = _http_scope("/v1/jobs/async/submit", user={"type": "jwt", "sub": "user-1"})

        await mw(scope, AsyncMock(), send)

        assert calls == []
        assert messages[0]["type"] == "http.response.start"
        assert messages[0]["status"] == 403
        body = json.loads(messages[1]["body"].decode())
        assert body["error"] == "context_envelope_required"
        assert body["detail"] == "missing or invalid X-Request-Context envelope"

    @pytest.mark.asyncio
    async def test_authenticated_jwt_with_valid_envelope_allowed(self, monkeypatch, capture_asgi):
        monkeypatch.setenv("INTERNAL_API_TOKEN", SECRET)
        app, calls = capture_asgi
        mw = RequestContextEnvelopeMiddleware(app, require_auth=True)

        scope = _http_scope(
            "/v1/jobs/async/submit",
            user={"type": "jwt", "sub": "user-1"},
            extra_headers=_envelope_headers({"organizationId": "org_1"}),
        )

        await mw(scope, AsyncMock(), AsyncMock())

        assert calls == ["/v1/jobs/async/submit"]

    @pytest.mark.asyncio
    async def test_authenticated_jwt_with_tampered_envelope_rejected(self, monkeypatch, capture_asgi):
        monkeypatch.setenv("INTERNAL_API_TOKEN", SECRET)
        app, calls = capture_asgi
        mw = RequestContextEnvelopeMiddleware(app, require_auth=True)
        messages: list[dict] = []

        async def send(msg):
            messages.append(msg)

        headers = _envelope_headers({"organizationId": "org_1"})
        name, sig = headers[-1]
        tampered = (b"0" if sig[:1] != b"0" else b"1") + sig[1:]
        headers[-1] = (name, tampered)

        scope = _http_scope("/v1/jobs/async/submit", user={"type": "jwt"}, extra_headers=headers)

        await mw(scope, AsyncMock(), send)

        assert calls == []
        assert messages[0]["status"] == 403

    @pytest.mark.asyncio
    async def test_without_a_secret_an_envelope_is_refused(self, capture_asgi):
        assert not os.environ.get("INTERNAL_API_TOKEN")
        app, calls = capture_asgi
        mw = RequestContextEnvelopeMiddleware(app, require_auth=True)
        messages: list[dict] = []

        async def send(msg):
            messages.append(msg)

        scope = _http_scope(
            "/v1/jobs/async/submit",
            user={"type": "jwt"},
            extra_headers=_envelope_headers({"organizationId": "org_1"}, secret=None),
        )
        await mw(scope, AsyncMock(), send)

        assert calls == []
        assert messages[0]["status"] == 403


class TestWebSocketEnforcement:
    @pytest.mark.asyncio
    @pytest.mark.parametrize(
        "headers",
        [
            [],
            [(b"authorization", b"Bearer valid-or-expired-or-forged")],
            [(b"x-internal-token", b"wrong-token")],
            _envelope_headers({"organizationId": "org_1"}, secret="another-secret"),  # noqa: S106 - test value
        ],
        ids=["nothing", "a user token alone", "a wrong internal token", "a forged envelope"],
    )
    async def test_a_socket_without_the_service_s_own_proof_is_closed(self, monkeypatch, capture_asgi, headers):
        monkeypatch.setenv("INTERNAL_API_TOKEN", SECRET)
        app, calls = capture_asgi
        mw = RequestContextEnvelopeMiddleware(app, require_auth=True)
        sent: list[dict] = []

        async def receive():
            return {"type": "websocket.connect"}

        async def send(msg):
            sent.append(msg)

        await mw(_ws_scope("/websocket", extra_headers=headers), receive, send)

        assert calls == []
        assert sent == [{"type": "websocket.close", "code": 1008}]

    @pytest.mark.asyncio
    @pytest.mark.parametrize(
        "headers",
        [_envelope_headers({"organizationId": "org_1"}), [(b"x-internal-token", SECRET.encode())]],
        ids=["a signed envelope", "the internal token"],
    )
    async def test_the_service_s_own_proof_opens_it_even_without_a_user_token(self, monkeypatch, capture_asgi, headers):
        monkeypatch.setenv("INTERNAL_API_TOKEN", SECRET)
        app, calls = capture_asgi

        mw = RequestContextEnvelopeMiddleware(app, require_auth=True)
        await mw(_ws_scope("/websocket", extra_headers=headers), AsyncMock(), AsyncMock())

        assert calls == ["/websocket"]

    @pytest.mark.asyncio
    async def test_where_nobody_signs_in_a_socket_needs_no_proof(self, capture_asgi):
        app, calls = capture_asgi

        await RequestContextEnvelopeMiddleware(app)(_ws_scope("/websocket"), AsyncMock(), AsyncMock())

        assert calls == ["/websocket"]


class TestNatRouteCoverage:
    def test_no_nat_workflow_path_is_exempt(self):
        from nat.front_ends.fastapi.fastapi_front_end_config import FastApiFrontEndConfig

        endpoint = FastApiFrontEndConfig().workflow.model_dump()
        paths = {key: value for key, value in endpoint.items() if key.endswith("path") and value}
        assert paths, "NAT's endpoint config carries no paths any more; re-read the route adders"

        websocket = paths.pop("websocket_path")
        assert not _path_matches(websocket, ENVELOPE_EXEMPT_WEBSOCKET_PATH_PREFIXES)
        for path in [*paths.values(), *(f"{p}/stream" for p in paths.values())]:
            assert not _path_matches(path, ENVELOPE_EXEMPT_HTTP_PATH_PREFIXES), path
