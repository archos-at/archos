from __future__ import annotations

from .score_definition import ScoreDefinition

ONBOARDING_SCORE_DEFINITIONS: tuple[ScoreDefinition, ...] = (
    ScoreDefinition(
        name="freshness-lag-days",
        data_type="NUMERIC",
        description=(
            "Per watched public source, on the source monitor's run (ADR-0174): days since the source was last "
            "checked successfully. Zero is a measurement; a source the monitor cannot reach grows by a day a day."
        ),
        writer="bff",
        min_value=0,
    ),
)
