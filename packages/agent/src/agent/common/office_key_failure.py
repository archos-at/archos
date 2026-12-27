from __future__ import annotations

from typing import Final
from typing import Literal

from agent.common.canned_replies import OFFICE_KEY_LIMIT_MESSAGE
from agent.common.canned_replies import OFFICE_KEY_LIMIT_MESSAGE_EN
from agent.common.canned_replies import OFFICE_KEY_UNAVAILABLE_MESSAGE
from agent.common.canned_replies import OFFICE_KEY_UNAVAILABLE_MESSAGE_EN
from agent.common.llm_credentials import OrgCredentialUnavailable
from agent.common.rate_limit_errors import exception_chain

OfficeKeyFailure = Literal["office_key_limit", "office_key_unavailable"]

LIMIT: Final = "office_key_limit"
UNAVAILABLE: Final = "office_key_unavailable"

_KEY_LIMIT_SOURCE: Final = "openrouter_key_limit"

_MESSAGES: Final[dict[str, tuple[str, str]]] = {
    LIMIT: (OFFICE_KEY_LIMIT_MESSAGE, OFFICE_KEY_LIMIT_MESSAGE_EN),
    UNAVAILABLE: (OFFICE_KEY_UNAVAILABLE_MESSAGE, OFFICE_KEY_UNAVAILABLE_MESSAGE_EN),
}


def office_key_failure_in(text: str) -> OfficeKeyFailure | None:
    if _KEY_LIMIT_SOURCE in text:
        return LIMIT
    return UNAVAILABLE if OrgCredentialUnavailable.__name__ in text else None


def office_key_failure(exc: BaseException) -> OfficeKeyFailure | None:
    for error in exception_chain(exc):
        if isinstance(error, OrgCredentialUnavailable):
            return UNAVAILABLE
        if type(error).__module__.startswith("openai") and getattr(error, "status_code", None) == 401:
            return UNAVAILABLE
        if found := office_key_failure_in(f"{error} {getattr(error, 'body', '')}"):
            return found
    return None


def office_key_message(failure: OfficeKeyFailure, *, english: bool) -> str:
    return _MESSAGES[failure][english]
