from __future__ import annotations

import re
from typing import Final
from typing import Literal

FailureCategory = Literal["transient", "configuration", "deterministic", "unknown"]

TRANSIENT: Final = "transient"
CONFIGURATION: Final = "configuration"
DETERMINISTIC: Final = "deterministic"
UNKNOWN: Final = "unknown"

_TRANSIENT_EXCEPTIONS: Final = frozenset(
    {
        "TimeoutError",
        "TimeoutException",
        "APITimeoutError",
        "ReadTimeoutError",
        "ConnectionError",
        "TransportError",
        "NetworkError",
        "RemoteProtocolError",
        "APIConnectionError",
        "ProtocolError",
        "InternalServerError",
        "RateLimitError",
    }
)

_IN_FLIGHT_CREDITS = re.compile(r"\bcredits?\b.*\bin[\s-]?flight\b|\bin[\s-]?flight\b.*\bcredits?\b", re.I | re.S)
_NO_ALLOWED_PROVIDER = re.compile(
    r"no allowed providers?|no endpoints? (?:found|available)(?! matching your data policy)", re.I
)
_TRANSIENT_TEXT: Final[tuple[re.Pattern[str], ...]] = (
    re.compile(r"\btimed?[\s_-]?out\b|\btimeout\b", re.I),
    re.compile(r"connection (?:reset|refused|aborted|error)", re.I),
    re.compile(r"rate limit|too many requests", re.I),
    re.compile(
        r"temporarily unavailable|service unavailable|bad gateway|gateway time-?out|"
        r"\b(?:http|status|code|error)\b\D{0,12}\b5\d\d\b|\b5\d\d internal server error\b",
        re.I,
    ),
    _IN_FLIGHT_CREDITS,
    _NO_ALLOWED_PROVIDER,
)
_TRANSIENT_STATUS: Final = frozenset({408, 409, 425, 429})
_REFUSED_STATUS: Final = frozenset({401, 403, 404})


def failure_category(exc: BaseException) -> FailureCategory:
    if {cls.__name__ for cls in type(exc).__mro__} & _TRANSIENT_EXCEPTIONS:
        return TRANSIENT
    status = _status_of(exc)
    if status is not None and status >= 400:
        return _category_of_status(status, str(exc))
    return TRANSIENT if any(pattern.search(str(exc)) for pattern in _TRANSIENT_TEXT) else UNKNOWN


def credits_in_flight(exc: BaseException) -> bool:
    return any(
        candidate is not None and _status_of(candidate) == 402 and _IN_FLIGHT_CREDITS.search(str(candidate)) is not None
        for candidate in (exc, exc.__cause__)
    )


def _status_of(exc: BaseException) -> int | None:
    status = getattr(exc, "status_code", None)
    if not isinstance(status, int):
        status = getattr(getattr(exc, "response", None), "status_code", None)
    return status if isinstance(status, int) else None


def _category_of_status(status: int, message: str) -> FailureCategory:
    if status >= 500 or status in _TRANSIENT_STATUS:
        return TRANSIENT
    if status == 402 and _IN_FLIGHT_CREDITS.search(message):
        return TRANSIENT
    if status == 404 and _NO_ALLOWED_PROVIDER.search(message):
        return TRANSIENT
    return CONFIGURATION if status in _REFUSED_STATUS else DETERMINISTIC
