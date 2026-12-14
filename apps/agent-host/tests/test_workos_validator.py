import os
from unittest.mock import patch

import pytest

from agent_host.auth.workos_validator import create_workos_validator


@patch.dict(os.environ, {"WORKOS_CLIENT_ID": "client_123"}, clear=True)
def test_create_workos_validator_configures_workos_jwks():
    validator = create_workos_validator()

    assert validator.issuer_url == "https://api.workos.com/user_management/client_123"
    assert validator._jwks_uri == "https://api.workos.com/sso/jwks/client_123"
    assert validator.audience is None
    assert validator.algorithms == ["RS256"]


def test_create_workos_validator_requires_workos_client_id():
    with patch.dict(os.environ, {}, clear=True):
        with pytest.raises(KeyError, match="WORKOS_CLIENT_ID"):
            create_workos_validator()


@patch.dict(
    os.environ,
    {
        "WORKOS_CLIENT_ID": "client_123",
        "WORKOS_JWKS_URL": "http://127.0.0.1:4010/sso/jwks/client_123",
        "APP_ENV": "development",
    },
    clear=True,
)
def test_a_dev_environment_verifies_against_the_local_test_double():
    validator = create_workos_validator()

    assert validator._jwks_uri == "http://127.0.0.1:4010/sso/jwks/client_123"
    assert validator.issuer_url == "https://api.workos.com/user_management/client_123"


@pytest.mark.parametrize("app_env", [None, "production", "staging"])
def test_outside_a_dev_environment_the_jwks_override_stops_the_boot(app_env):
    env = {"WORKOS_CLIENT_ID": "client_123", "WORKOS_JWKS_URL": "http://127.0.0.1:4010/sso/jwks/client_123"}
    if app_env:
        env["APP_ENV"] = app_env
    with patch.dict(os.environ, env, clear=True):
        with pytest.raises(RuntimeError, match="WORKOS_JWKS_URL"):
            create_workos_validator()
