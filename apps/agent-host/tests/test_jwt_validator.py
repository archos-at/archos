from __future__ import annotations

import json
from datetime import UTC
from datetime import datetime
from datetime import timedelta
from unittest.mock import MagicMock
from unittest.mock import patch

import jwt
import pytest
from cryptography.hazmat.primitives.asymmetric import rsa
from jwt import PyJWK
from jwt.algorithms import RSAAlgorithm

from agent_host.auth import JWTValidator
from agent_host.auth import jwt_validator

ISSUER = "https://issuer.example"
SIX_HOURS = 6 * 3600


def _validator() -> JWTValidator:
    return JWTValidator(ISSUER, jwks_uri="https://unused/jwks")


def _rsa_private_key():
    return rsa.generate_private_key(public_exponent=65537, key_size=2048)


def _signing_jwk(private_key):
    return PyJWK.from_dict(json.loads(RSAAlgorithm.to_jwk(private_key.public_key())))


def _token(private_key, **claims) -> str:
    now = datetime.now(UTC)
    payload = {"sub": "user-1", "iss": ISSUER, "exp": now + timedelta(hours=1), "iat": now, **claims}
    return jwt.encode(payload, private_key, algorithm="RS256", headers={"kid": "k1"})


@pytest.mark.parametrize(
    ("token", "handled"), [("eyJ.a.b", True), ("opaque-api-key", False), ("a.b", False), ("", False)]
)
def test_only_a_compact_jwt_is_handled(token, handled):
    assert _validator().can_handle(token) is handled


class TestValidate:
    async def test_a_signed_token_becomes_the_user_whatever_audience_it_names(self):
        key = _rsa_private_key()
        token = _token(key, aud="another-api")

        validator = _validator()
        with patch.object(validator, "_get_signing_key", return_value=_signing_jwk(key)):
            user, error = await validator.validate(token)

        assert error is None
        assert user is not None
        assert (user["sub"], user["type"], user["token"], user["iss"]) == ("user-1", "jwt", token, ISSUER)

    async def test_without_a_signing_key_the_token_is_invalid(self):
        validator = _validator()
        with patch.object(validator, "_get_signing_key", return_value=None):
            assert await validator.validate("any.token.here") == (None, "token_invalid")

    @pytest.mark.parametrize(
        ("claims", "refusal"),
        [
            ({"exp": datetime.now(UTC) - timedelta(hours=1)}, "token_expired"),
            ({"iss": "https://another-issuer.example"}, "token_invalid"),
        ],
    )
    async def test_an_expired_token_and_another_issuer_s_token_are_refused(self, claims, refusal):
        key = _rsa_private_key()
        validator = _validator()
        with patch.object(validator, "_get_signing_key", return_value=_signing_jwk(key)):
            assert await validator.validate(_token(key, **claims)) == (None, refusal)

    async def test_a_token_signed_with_another_key_is_refused(self):
        validator = _validator()
        with patch.object(validator, "_get_signing_key", return_value=_signing_jwk(_rsa_private_key())):
            assert await validator.validate(_token(_rsa_private_key())) == (None, "token_invalid")


class _KeyEndpoint:
    def __init__(self, monkeypatch, validator: JWTValidator) -> None:
        self.now = 1_000.0
        self.keys: dict[str, MagicMock] = {}
        self.down = False
        self.asked = 0
        monkeypatch.setattr(jwt_validator.time, "monotonic", lambda: self.now)
        monkeypatch.setattr(jwt_validator.jwt, "get_unverified_header", lambda token: {"kid": token} if token else {})
        monkeypatch.setattr(validator, "_fetch_jwks_keys", self._fetch)

    def _fetch(self) -> list[tuple[str, MagicMock]]:
        self.asked += 1
        if self.down:
            raise TimeoutError("the key endpoint did not answer")
        return list(self.keys.items())


class TestSigningKeys:
    @pytest.fixture
    def validator(self) -> JWTValidator:
        return _validator()

    @pytest.fixture
    def endpoint(self, monkeypatch, validator) -> _KeyEndpoint:
        endpoint = _KeyEndpoint(monkeypatch, validator)
        endpoint.keys = {"kid-1": MagicMock(), "kid-2": MagicMock()}
        return endpoint

    def test_the_token_s_key_id_picks_the_key(self, validator, endpoint):
        assert validator._get_signing_key("kid-2") is endpoint.keys["kid-2"]
        assert validator._get_signing_key("") is endpoint.keys["kid-1"]
        assert endpoint.asked == 1

    def test_expired_keys_stay_in_use_while_the_endpoint_is_down(self, validator, endpoint):
        validator._get_signing_key("kid-1")
        endpoint.down = True
        endpoint.now += SIX_HOURS + 1

        assert [validator._get_signing_key("kid-1") for _ in range(5)] == [endpoint.keys["kid-1"]] * 5
        assert endpoint.asked == 2

        endpoint.down = False
        endpoint.now += 61
        assert validator._get_signing_key("kid-1") is endpoint.keys["kid-1"]
        assert endpoint.asked == 3

    def test_an_unknown_key_id_does_not_cost_the_known_keys(self, validator, endpoint):
        validator._get_signing_key("kid-1")
        endpoint.down = True
        endpoint.now += 120

        assert validator._get_signing_key("kid-forged") is None
        assert validator._get_signing_key("kid-1") is endpoint.keys["kid-1"]
        assert endpoint.asked == 2

    def test_a_rotated_key_is_fetched_when_a_token_names_it(self, validator, endpoint):
        validator._get_signing_key("kid-1")
        endpoint.keys["kid-3"] = MagicMock()
        endpoint.now += 120

        assert validator._get_signing_key("kid-3") is endpoint.keys["kid-3"]

    def test_with_no_key_known_yet_every_token_asks_again(self, validator, endpoint):
        endpoint.down = True
        assert validator._get_signing_key("kid-1") is None
        endpoint.down = False
        assert validator._get_signing_key("kid-1") is endpoint.keys["kid-1"]

    def test_an_answer_without_a_usable_key_replaces_nothing(self, validator, endpoint):
        known = endpoint.keys["kid-1"]
        validator._get_signing_key("kid-1")
        endpoint.keys = {}
        endpoint.now += SIX_HOURS + 1

        assert validator._get_signing_key("kid-1") is known
