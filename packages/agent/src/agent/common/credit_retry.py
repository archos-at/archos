from __future__ import annotations

import random

MAX_RETRIES = 3
BASE_DELAY_SECONDS = 1.0
IN_FLIGHT_MARKERS = ("in-flight", "in_flight_budget_exhausted")


def is_transient_credit_402(status_code: int, body: bytes) -> bool:
    if status_code != 402:
        return False
    text = body.decode("utf-8", "replace").lower()
    return any(marker in text for marker in IN_FLIGHT_MARKERS)


def delay_seconds(attempt: int) -> float:
    return BASE_DELAY_SECONDS * 2**attempt * (0.9 + 0.2 * random.random())
