from __future__ import annotations

from collections.abc import Mapping
from dataclasses import dataclass
from dataclasses import field
from typing import Any


@dataclass(frozen=True)
class BuildContext:
    config: Any
    builder: Any
    tools: tuple[Any, ...]
    backend: Any
    models: Mapping[str, Any] = field(default_factory=dict)


def our_middleware(build: BuildContext) -> list[Any]:
    from .middleware import grounding
    from .middleware import guards
    from .middleware import handoff
    from .middleware import prompt
    from .middleware import resume
    from .middleware import rounds
    from .middleware import settle
    from .middleware import steering
    from .middleware import turn

    return [
        *turn.middleware(build),
        *resume.middleware(build),
        *prompt.middleware(build),
        *rounds.middleware(build),
        *steering.middleware(build),
        *handoff.middleware(build),
        *guards.middleware(build),
        *grounding.middleware(build),
        *settle.middleware(build),
    ]


def slot_middleware(build: BuildContext) -> list[Any]:
    from .middleware import memory
    from .middleware import skills

    return [*skills.middleware(build), *memory.middleware(build)]
