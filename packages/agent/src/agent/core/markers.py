from __future__ import annotations

from collections.abc import Sequence
from typing import Literal

ConfidenceLevel = Literal["low", "medium", "high"]

CONFIDENCE_RULE_VERSION = 2


CappedReason = Literal[
    "ungrounded",
    "quote_unverified",
    "law_unsettled",
    "open_point",
    "normative_claim_uncited",
    "measurement_only",
    "citation_fallback",
]

MEASUREMENT_CONFIDENCE_CEILING: ConfidenceLevel = "medium"

_CONFIDENCE_ORDER: tuple[ConfidenceLevel, ...] = ("low", "medium", "high")


def _at_most(level: ConfidenceLevel, ceiling: ConfidenceLevel) -> ConfidenceLevel:
    return level if _CONFIDENCE_ORDER.index(level) <= _CONFIDENCE_ORDER.index(ceiling) else ceiling


Gate = tuple[ConfidenceLevel, CappedReason]

OPEN_POINT_GATE: Gate = (MEASUREMENT_CONFIDENCE_CEILING, "open_point")


def inline_gates(*, quotes_verified: bool, citation_grounded: bool, law_unsettled: bool) -> tuple[Gate, ...]:
    gates: list[Gate] = []
    if not quotes_verified:
        gates.append((MEASUREMENT_CONFIDENCE_CEILING if citation_grounded else "low", "quote_unverified"))
    if law_unsettled:
        gates.append((MEASUREMENT_CONFIDENCE_CEILING, "law_unsettled"))
    return tuple(gates)


def held_to(level: ConfidenceLevel, gates: Sequence[Gate]) -> tuple[ConfidenceLevel, CappedReason | None]:
    reason: CappedReason | None = None
    for ceiling, why in gates:
        lowered = _at_most(level, ceiling)
        if lowered != level and reason is None:
            reason = why
        level = lowered
    return level, reason
