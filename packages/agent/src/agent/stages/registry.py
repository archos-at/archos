from __future__ import annotations

from agent.stages.spec import StageSpec

_STAGES: dict[str, StageSpec] = {}


def register_stage(spec: StageSpec) -> StageSpec:
    existing = _STAGES.get(spec.id)
    if existing is not None and existing is not spec:
        raise ValueError(f"a different stage is already registered under id {spec.id!r}")
    _STAGES[spec.id] = spec
    return spec


def iter_stages() -> tuple[StageSpec, ...]:
    return tuple(_STAGES.values())
