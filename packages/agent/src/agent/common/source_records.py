from __future__ import annotations

import math
import re
from collections.abc import Mapping
from dataclasses import dataclass
from typing import TYPE_CHECKING

from pydantic import BaseModel
from pydantic import ConfigDict
from pydantic import Field
from pydantic import model_validator

from agent.common.source_kinds import Shelf
from agent.common.source_kinds import parse_shelf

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


class InForceSaid(BaseModel):
    model_config = ConfigDict(frozen=True)

    on: str
    in_force: bool


class SourceRevision(BaseModel):
    model_config = ConfigDict(frozen=True)

    index: str | None = None
    date: str | None = None
    in_force_said: InForceSaid | None = Field(default=None, exclude_if=lambda said: said is None)


INDEXED_CONTENT_HASH_FIELD = "content_hash"

_CONTENT_HASH = re.compile(r"^sha256:[0-9a-f]{64}$")


class SourceVersion(BaseModel):
    model_config = ConfigDict(frozen=True)

    id: str | None = None
    number: int | None = None
    content_hash: str | None = None

    @model_validator(mode="after")
    def _names_a_version(self) -> SourceVersion:
        if self.id is None and self.content_hash is None:
            raise ValueError("a version is named by its id or its content hash")
        if (self.id is None) != (self.number is None):
            raise ValueError("a version's id and number come together")
        return self

    @classmethod
    def indexed(cls, metadata: Mapping[str, object] | None, shelf: object) -> SourceVersion | None:
        if parse_shelf(shelf) in (None, Shelf.BASE):
            return None
        content_hash = (metadata or {}).get(INDEXED_CONTENT_HASH_FIELD)
        if not isinstance(content_hash, str) or not _CONTENT_HASH.match(content_hash):
            return None
        return cls(content_hash=content_hash)

    @classmethod
    def of(cls, served: ServedVersion | None) -> SourceVersion | None:
        if served is None or served.version_id is None or served.number is None:
            return None
        return cls(id=served.version_id, number=served.number, content_hash=served.content_hash)
