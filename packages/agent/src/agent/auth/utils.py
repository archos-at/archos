import logging

from pydantic import BaseModel

logger = logging.getLogger(__name__)


class Principal(BaseModel):
    type: str
    sub: str
    email: str | None = None
    name: str | None = None
    organization_name: str | None = None


def get_current_principal() -> Principal | None:
    from .request_identity import get_current_user

    try:
        current_user = get_current_user()
    except Exception as e:
        logger.debug("Failed to read current user from middleware context: %s", e)
        return None

    if not isinstance(current_user, dict):
        logger.debug("Ignoring non-dict current user context")
        return None

    principal_type = current_user.get("type")
    sub = current_user.get("sub")
    if not principal_type or not sub:
        return None

    return Principal(
        type=str(principal_type),
        sub=str(sub),
        email=current_user.get("email"),
        name=current_user.get("name"),
        organization_name=current_user.get("organization_name"),
    )
