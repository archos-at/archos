from __future__ import annotations

EVIDENCE_PROVENANCES: frozenset[str] = frozenset({"declared", "computed"})

MEASUREMENT_EVIDENCE_PREFIX = "Messwerte in diesem Ergebnis:"


def measurement_evidence_line(count: int) -> str:
    if count <= 0:
        return f"{MEASUREMENT_EVIDENCE_PREFIX} 0 — no value with provenance declared or measured."
    noun = "value" if count == 1 else "values"
    return f"{MEASUREMENT_EVIDENCE_PREFIX} {count} {noun} with provenance declared or measured."
