import logging
import os

from .jwt_validator import JWTValidator

logger = logging.getLogger(__name__)

_DEV_APP_ENVS = {"development", "dev", "local"}


def _jwks_uri(client_id: str) -> str:
    standard = f"https://api.workos.com/sso/jwks/{client_id}"
    override = (os.environ.get("WORKOS_JWKS_URL") or "").strip()
    if not override:
        return standard
    app_env = os.environ.get("APP_ENV", "production").lower()
    if app_env not in _DEV_APP_ENVS:
        raise RuntimeError(
            f"WORKOS_JWKS_URL is set but APP_ENV={app_env} is not a dev environment: "
            "only the local stack's WorkOS test double may sign the tokens this backend accepts"
        )
    logger.warning("Session signatures are checked against %s, not WorkOS (APP_ENV=%s)", override, app_env)
    return override


def create_workos_validator() -> JWTValidator:
    client_id = os.environ["WORKOS_CLIENT_ID"]
    return JWTValidator(
        issuer_url=f"https://api.workos.com/user_management/{client_id}",
        jwks_uri=_jwks_uri(client_id),
        audience=None,
        algorithms=["RS256"],
        verify_iss=True,
    )


def get_validators() -> list:
    client_id = os.environ.get("WORKOS_CLIENT_ID")
    if not client_id:
        return []
    return [create_workos_validator()]
