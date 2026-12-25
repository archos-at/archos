from agent.auth import get_current_principal
from agent.auth.request_identity import user_context


def test_get_current_principal_uses_verified_middleware_context():
    with user_context({"type": "jwt", "sub": "user-1"}):
        principal = get_current_principal()

    assert principal is not None
    assert principal.type == "jwt"
    assert principal.sub == "user-1"


def test_get_current_principal_rejects_unverified_token_context():
    with user_context({"type": "unverified_jwt", "token": "x.y.z"}):
        assert get_current_principal() is None
