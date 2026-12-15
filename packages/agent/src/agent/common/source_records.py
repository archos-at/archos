from __future__ import annotations

import math
from dataclasses import dataclass
from typing import TYPE_CHECKING

from pydantic import BaseModel
from pydantic import ConfigDict

if TYPE_CHECKING:
    from agent.common.version_ref import ServedVersion


@dataclass(frozen=True)
class SourceRegion:
    box: tuple[float, float, float, float]
    label: str | None = None

    def to_wire(self) -> dict[str, object]:
        payload: dict[str, object] = {"box": list(self.box)}
        if self.label:
            payload["label"] = self.label
        return payload

    @classmethod
    def from_cached(cls, value: object) -> SourceRegion | None:
        if not isinstance(value, dict):
            return None
        box = value.get("box")
        if not isinstance(box, (list, tuple)) or len(box) != 4:
            return None
        try:
            x0, y0, x1, y1 = (float(part) for part in box)
        except TypeError, ValueError:
            return None
        if not all(math.isfinite(part) for part in (x0, y0, x1, y1)):
            return None
        label = value.get("label")
        return cls(box=(x0, y0, x1, y1), label=label if isinstance(label, str) and label else None)


class SourceRevision(BaseModel):
    model_config = ConfigDict(frozen=True)

    index: str | None = None
    date: str | None = None


class SourceVersion(BaseModel):
    model_config = ConfigDict(frozen=True)

    id: str
    number: int
    content_hash: str | None = None

    @classmethod
    def of(cls, served: ServedVersion | None) -> SourceVersion | None:
        if served is None or served.version_id is None or served.number is None:
            return None
        return cls(id=served.version_id, number=served.number, content_hash=served.content_hash)
