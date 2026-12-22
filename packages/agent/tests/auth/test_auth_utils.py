import pytest

from agent.auth import clear_token_fetchers
from agent.auth import get_auth_token
from agent.auth import get_current_principal
from agent.auth import register_token_fetcher
from agent.auth.request_identity import user_context


@pytest.fixture(autouse=True)
def _isolate_fetchers():
    clear_token_fetchers()
    yield
    clear_token_fetchers()


def test_register_token_fetcher_priority():
    register_token_fetcher(lambda: "low", priority=1)
    register_token_fetcher(lambda: "high", priority=10)
    assert get_auth_token() == "high"


def test_register_token_fetcher_skips_exceptions():

    def bad_fetcher():
        raise RuntimeError("boom")

    register_token_fetcher(bad_fetcher, priority=10)
    register_token_fetcher(lambda: "ok", priority=5)
    assert get_auth_token() == "ok"


def test_get_current_principal_uses_verified_middleware_context():
    with user_context({"type": "jwt", "sub": "user-1"}):
        principal = get_current_principal()

    assert principal is not None
    assert principal.type == "jwt"
    assert principal.sub == "user-1"


def test_get_current_principal_rejects_unverified_token_context():
    with user_context({"type": "unverified_jwt", "token": "x.y.z"}):
        assert get_current_principal() is None
