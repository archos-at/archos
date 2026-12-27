from __future__ import annotations

import sys
import types
from unittest.mock import AsyncMock
from unittest.mock import MagicMock

import pytest

from agent_host.auth import AuthMiddleware
from agent_host.auth import get_current_user
from agent_host.auth.utils import _build_pseudonymous_trace_client_id
from agent_host.auth.utils import _build_pseudonymous_trace_user_id
from agent_host.auth.utils import is_headless_request


def _with_legacy_tags(tags: dict[str, str]) -> dict[str, str]:
    own = {k: v for k, v in tags.items() if k != "enduser.id"}
    return {
        **{k: v for k, v in tags.items() if k == "enduser.id"},
        **{p + k: v for p in ("app.", "aiq.") for k, v in own.items()},
    }


def _http_scope(path: str = "/v1/internal/skills/submit", *, headers: list[tuple[bytes, bytes]] | None = None) -> dict:
    return {
        "type": "http",
        "asgi": {"spec_version": "2.0", "version": "3.0"},
        "http_version": "1.1",
        "method": "GET",
        "path": path,
        "raw_path": path.encode(),
        "root_path": "",
        "scheme": "http",
        "query_string": b"",
        "headers": [(b"host", b"internal.local"), *(headers or [])],
        "client": ("127.0.0.1", 12345),
        "server": ("127.0.0.1", 80),
    }


BEARER = [(b"authorization", b"Bearer eyJhbGciOiJIUzI1NiJ9.x.y")]


def _validator(user: dict | None, error: str | None = None) -> MagicMock:
    validator = MagicMock()
    validator.can_handle.return_value = True
    validator.validate = AsyncMock(return_value=(user, error))
    return validator


@pytest.fixture
def capture_asgi():
    state: dict = {}

    async def app(scope, receive, send):
        state["user"] = scope.get("state", {}).get("user")

    return app, state


class TestTheCaller:
    async def test_a_valid_token_names_the_user_and_the_mode_header_marks_it_headless(self, capture_asgi):
        app, state = capture_asgi
        mw = AuthMiddleware(app, validators=[_validator({"type": "jwt", "sub": "u1", "token": "t"})])

        await mw(_http_scope(headers=[*BEARER, (b"x-chat-mode", b"headless")]), AsyncMock(), AsyncMock())

        assert state["user"] == {"type": "jwt", "sub": "u1", "token": "t", "headless": True}

    async def test_the_validator_that_can_handle_the_token_decides(self, capture_asgi):
        app, state = capture_asgi
        other = _validator({"type": "other"})
        other.can_handle.return_value = False
        mw = AuthMiddleware(app, validators=[other, _validator({"type": "x", "token": "z"})])

        await mw(_http_scope(headers=BEARER), AsyncMock(), AsyncMock())

        other.validate.assert_not_awaited()
        assert state["user"]["type"] == "x"

    async def test_a_refused_id_token_cookie_stays_unverified(self, capture_asgi):
        app, state = capture_asgi
        mw = AuthMiddleware(app, validators=[_validator(None, "token_expired")])

        await mw(_http_scope(headers=[(b"cookie", b"idToken=cookieval; other=1")]), AsyncMock(), AsyncMock())

        assert state["user"] == {"type": "unverified_jwt", "token": "cookieval"}

    async def test_the_caller_is_unbound_after_the_request(self, capture_asgi):
        app, state = capture_asgi
        mw = AuthMiddleware(app, validators=[_validator({"type": "jwt", "sub": "u1"})])

        await mw(_http_scope(headers=BEARER), AsyncMock(), AsyncMock())

        assert state["user"]["sub"] == "u1"
        assert get_current_user()["type"] == "internal"

    async def test_a_socket_is_passed_through(self):
        reached: list[str] = []

        async def app(scope, receive, send):
            reached.append(scope["type"])

        await AuthMiddleware(app)({"type": "websocket", "headers": []}, AsyncMock(), AsyncMock())

        assert reached == ["websocket"]


@pytest.fixture
def span_attributes(monkeypatch) -> dict[str, str]:
    attributes: dict[str, str] = {}

    class FakeSpan:
        def set_attribute(self, key: str, value: str) -> None:
            attributes[key] = value

    trace_module = types.ModuleType("opentelemetry.trace")
    trace_module.get_current_span = FakeSpan
    monkeypatch.setitem(sys.modules, "opentelemetry", types.ModuleType("opentelemetry"))
    monkeypatch.setitem(sys.modules, "opentelemetry.trace", trace_module)
    monkeypatch.setenv("TRACE_USER_IDENTITY_MODE", "none")
    monkeypatch.setenv("TRACE_CLIENT_ID_MODE", "none")
    return attributes


VERIFIED = {
    "caller.type": "oidc",
    "auth.transport": "bearer",
    "auth.verified": "true",
    "access.channel": "api",
}


class TestTheActiveSpan:
    @pytest.mark.parametrize(
        ("mode", "person"),
        [("full", {"user.email": "alice@example.com", "user.name": "Alice"}), ("id", {})],
    )
    async def test_a_verified_user_is_tagged_under_a_pseudonym(
        self, capture_asgi, span_attributes, monkeypatch, mode, person
    ):
        app, _ = capture_asgi
        monkeypatch.setenv("TRACE_USER_IDENTITY_MODE", mode)
        monkeypatch.setenv("TRACE_USER_IDENTITY_HMAC_SECRET", "test-secret")
        user = {"type": "oidc", "sub": "user-123", "email": "alice@example.com", "name": "Alice", "token": "good"}

        await AuthMiddleware(app, validators=[_validator(user)])(_http_scope(headers=BEARER), AsyncMock(), AsyncMock())

        pseudonym = _build_pseudonymous_trace_user_id("oidc", "user-123", "test-secret")
        assert span_attributes == _with_legacy_tags(
            {"enduser.id": pseudonym, "user.id": pseudonym, "auth.type": "oidc", **person, **VERIFIED}
        )

    @pytest.mark.parametrize("mode", ["none", "id"])
    async def test_without_a_mode_or_a_secret_no_user_is_tagged(self, capture_asgi, span_attributes, monkeypatch, mode):
        app, _ = capture_asgi
        monkeypatch.setenv("TRACE_USER_IDENTITY_MODE", mode)
        monkeypatch.setenv("TRACE_USER_IDENTITY_HMAC_SECRET", "")
        mw = AuthMiddleware(app, validators=[_validator({"type": "oidc", "sub": "user-123", "token": "good"})])

        await mw(_http_scope(headers=BEARER), AsyncMock(), AsyncMock())

        assert span_attributes == _with_legacy_tags(VERIFIED)

    async def test_an_explicit_access_channel_wins(self, capture_asgi, span_attributes):
        app, _ = capture_asgi
        mw = AuthMiddleware(app, validators=[_validator({"type": "oidc", "sub": "user-123", "token": "good"})])

        await mw(_http_scope(headers=[*BEARER, (b"x-access-channel", b"headless")]), AsyncMock(), AsyncMock())

        assert span_attributes["app.access.channel"] == "headless"

    async def test_client_ip_mode_adds_a_pseudonymous_client_id(self, capture_asgi, span_attributes, monkeypatch):
        app, _ = capture_asgi
        monkeypatch.setenv("TRACE_CLIENT_ID_MODE", "ip")
        monkeypatch.setenv("TRACE_CLIENT_ID_HMAC_SECRET", "client-secret")
        scope = _http_scope("/health", headers=[(b"x-forwarded-for", b"203.0.113.10, 10.0.0.1")])

        await AuthMiddleware(app)(scope, AsyncMock(), AsyncMock())

        assert span_attributes == _with_legacy_tags(
            {
                "caller.type": "internal",
                "auth.transport": "none",
                "auth.verified": "false",
                "access.channel": "internal",
                "client.id": _build_pseudonymous_trace_client_id("203.0.113.10", "client-secret"),
            }
        )

    async def test_an_unverified_token_names_no_user(self, capture_asgi, span_attributes, monkeypatch):
        app, _ = capture_asgi
        monkeypatch.setenv("TRACE_USER_IDENTITY_MODE", "full")
        monkeypatch.setenv("TRACE_USER_IDENTITY_HMAC_SECRET", "test-secret")
        mw = AuthMiddleware(app, validators=[_validator(None, "token_invalid")])

        await mw(_http_scope(headers=[(b"authorization", b"Bearer badtoken")]), AsyncMock(), AsyncMock())

        assert span_attributes == _with_legacy_tags(
            {**VERIFIED, "caller.type": "unverified_jwt", "auth.verified": "false"}
        )


def test_a_headless_caller_is_read_from_the_mode_header():
    assert is_headless_request({b"x-chat-mode": b"headless"}) is True
    assert is_headless_request({b"x-chat-mode": b"ui"}) is False
