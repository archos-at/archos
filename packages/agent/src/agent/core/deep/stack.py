from __future__ import annotations

from collections.abc import Awaitable
from collections.abc import Callable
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
    evict: Callable[[Any], Awaitable[Any]] | None = None


def our_middleware(build: BuildContext) -> list[Any]:
    from .middleware import approval
    from .middleware import cite
    from .middleware import empty_reply
    from .middleware import grounding
    from .middleware import guards
    from .middleware import open_model
    from .middleware import prompt
    from .middleware import resume
    from .middleware import rounds
    from .middleware import settle
    from .middleware import steering
    from .middleware import turn

    return [
        *turn.middleware(build),
        *resume.middleware(build),
        *approval.middleware(build),
        *prompt.middleware(build),
        *rounds.middleware(build),
        *cite.middleware(build),
        *empty_reply.middleware(build),
        *open_model.middleware(build),
        *steering.middleware(build),
        *guards.middleware(build),
        *grounding.middleware(build),
        *settle.middleware(build),
    ]
