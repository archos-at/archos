from __future__ import annotations

from typing import Annotated
from typing import Literal

from pydantic import Field

from agent.common.wire_model import WireModel

ActionFailure = Literal[
    "unavailable", "unreachable", "busy", "unclear", "misfit", "not_open", "other_model", "not_answering"
]
OPEN_MODEL_NAME_MAX_CHARS = 200
OPERATION_MAX_CHARS = 100
ActionVerb = Literal["search", "list", "read", "look", "lookup", "law", "web", "model", "workspace", "measure"]


class OpenModelSeen(WireModel):
    name: str = Field(
        min_length=1, max_length=OPEN_MODEL_NAME_MAX_CHARS, description="The model's name, as the program shows it."
    )
    link: Literal["other_project", "no_project"] = Field(description="It is linked to another project, or to none.")


class ActionCounts(WireModel):
    hits: int | None = Field(default=None, ge=0, description="Passages or matches returned.")
    documents: int | None = Field(default=None, ge=0, description="Distinct documents the hits are in.")
    searched: int | None = Field(default=None, ge=0, description="Documents searched, the denominator.")
    files: int | None = Field(default=None, ge=0, description="Files a listing showed.")
    folders: int | None = Field(default=None, ge=0, description="Folders a listing showed.")
    items: int | None = Field(default=None, ge=0, description="Entries a workspace read answered, all of them.")


PageShare = Annotated[float, Field(ge=0, le=1)]


class MeasuredShape(WireModel):
    quantity: Literal["clearance", "distance", "path", "area"]
    points: list[Annotated[list[PageShare], Field(min_length=2, max_length=2)]] = Field(
        min_length=2, max_length=60, description="[[x, y], ...] in shares of the page, the ends as snapped."
    )
    value: float = Field(ge=0, allow_inf_nan=False)
    unit: Literal["m", "m2"]
    basis: Literal["confirmed", "estimated", "printed"] = Field(
        description="A scale a person confirmed, a scale the sheet's own figures corroborate, or a printed figure."
    )
    ratio: float | None = Field(default=None, gt=0, description="The scale's N in 1:N, when the value is measured.")
