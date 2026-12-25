from __future__ import annotations

import asyncio
from collections.abc import Sequence
from dataclasses import dataclass
from itertools import batched
from typing import Any

from agent.common import decisions

SLOT_FOLDER = "decision_log:folder"
SLOT_CONFLICT = "decision_log:conflict"
TIMEOUT_S = 4.0
BATCH = 16
SURE_OF_FOLDER = 0.8
SURE_OF_CONFLICT = 0.6
NO_FOLDER = "none of these"


@dataclass(frozen=True)
class Folder:
    name: str
    examples: tuple[str, ...]


@dataclass(frozen=True)
class Held:
    id: str
    statement: str


@dataclass(frozen=True)
class Suggestion:
    folder: str | None = None
    conflicts: tuple[str, ...] = ()


FOLDER_QUESTION = "In which folder of the project does the decision in `new` belong?"
CONFLICT_QUESTION = (
    "Both cannot be carried out in the same building: if the decision in `new` is followed, the decision "
    "`holds`.{key} has to be given up or changed."
)


def _conflict(key: str) -> dict[str, Any]:
    return decisions.noul(
        CONFLICT_QUESTION.format(key=key),
        true="They settle the same matter of the same part of the building differently.",
        false="Both can be carried out: another matter, another part of the building, or the same thing said again.",
    )


async def _folder(statement: str, folders: Sequence[Folder], organization_id: str | None) -> str | None:
    if not folders:
        return None
    names = {str(place): folder.name for place, folder in enumerate(folders, start=1)}
    options = {
        key: f"{folder.name}, with for example: {' / '.join(folder.examples)}"
        for key, folder in zip(names, folders, strict=True)
    }
    decided = await decisions.decide(
        {"new": statement},
        {"folder": decisions.choice(FOLDER_QUESTION, {**options, NO_FOLDER: "No folder is about this matter."})},
        slot=SLOT_FOLDER,
        timeout=TIMEOUT_S,
        organization_id=organization_id,
        may_open_breaker=False,
    )
    if decided is None:
        return None
    chosen, distribution = decided.choice("folder")
    return names.get(chosen or "") if distribution.get(chosen or "", 0.0) >= SURE_OF_FOLDER else None


async def _conflicts(statement: str, held: Sequence[Held], organization_id: str | None) -> list[tuple[float, str]]:
    keyed = {str(place): one for place, one in enumerate(held, start=1)}
    decided = await decisions.decide(
        {"new": statement, "holds": {key: one.statement for key, one in keyed.items()}},
        {key: _conflict(key) for key in keyed},
        slot=SLOT_CONFLICT,
        timeout=TIMEOUT_S,
        organization_id=organization_id,
        may_open_breaker=False,
    )
    if decided is None:
        return []
    judged = ((decided.noul(key) or 0.0, one.id) for key, one in keyed.items())
    return [found for found in judged if found[0] >= SURE_OF_CONFLICT]


async def suggest(
    statement: str, folders: Sequence[Folder], held: Sequence[Held], *, organization_id: str | None
) -> Suggestion:
    folder, *found = await asyncio.gather(
        _folder(statement, folders, organization_id),
        *(_conflicts(statement, some, organization_id) for some in batched(held, BATCH, strict=False)),
    )
    likeliest = sorted((one for some in found for one in some), key=lambda one: -one[0])
    return Suggestion(folder=folder, conflicts=tuple(held_id for _, held_id in likeliest))
