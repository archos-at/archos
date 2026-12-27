from __future__ import annotations

import asyncio
import logging
from typing import Any
from typing import Literal

from fastapi import APIRouter
from fastapi import File
from fastapi import Form
from fastapi import HTTPException
from fastapi import Request
from fastapi import UploadFile
from pydantic import BaseModel
from pydantic import ConfigDict
from pydantic import Field
from pydantic import ValidationError

from agent.knowledge import revision_changes
from agent.knowledge import revision_items
from agent.knowledge import revision_recheck

from .internal_auth import _require_internal_token

logger = logging.getLogger(__name__)

REVISION_CHANGES_PATH = "/v1/revision-changes"
MAX_PDF_BYTES = 150 * 1024 * 1024
MAX_MARKS = 500
MAX_PAGES = 2_000
SLACK_S = 30.0


class PointModel(BaseModel):
    model_config = ConfigDict(extra="forbid")
    x: float = Field(..., ge=0, le=1)
    y: float = Field(..., ge=0, le=1)


class PickedModel(BaseModel):
    model_config = ConfigDict(extra="forbid")
    page: int = Field(..., ge=1, le=MAX_PAGES, description="The newer page the points were picked for.")
    older: list[PointModel] = Field(..., min_length=2, max_length=2)
    newer: list[PointModel] = Field(..., min_length=2, max_length=2)


class MarkModel(BaseModel):
    model_config = ConfigDict(extra="forbid")
    id: str = Field(..., min_length=1, max_length=64)
    page: int = Field(..., ge=1, le=100_000, description="The older page the Anmerkung sits on.")
    x: float = Field(..., ge=0, le=1)
    y: float = Field(..., ge=0, le=1)
    w: float = Field(0, ge=0, le=1)
    h: float = Field(0, ge=0, le=1)
    text: str = Field("", max_length=4000)


class ChangesRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    marks: list[MarkModel] = Field(default_factory=list, max_length=MAX_MARKS)
    picked: list[PickedModel] = Field(default_factory=list, max_length=MAX_PAGES)
    start: int = Field(0, ge=0, le=MAX_PAGES, description="The first pair of the slice, counted from 0.")
    count: int = Field(revision_changes.SLICE_PAGES, ge=1, le=revision_changes.SLICE_PAGES)


class BoxModel(BaseModel):
    x: float
    y: float
    w: float
    h: float


class FailureModel(BaseModel):
    reason: str
    side: Literal["older", "newer"] | None
    count: int | None


class AlignmentModel(BaseModel):
    by: Literal["texts", "same_page", "points"]
    matrix: list[float] = Field(
        ...,
        description="[a, b, c, d, e, f]: an older share (x, y) lies at (a·x + c·y + e, b·x + d·y + f) "
        "on the newer page.",
    )
    anchors: int
    grid: list[str]
    max_deviation_mm: float
    detects_from_mm: float
    scale: int | None
    title_block_excluded: bool
    not_compared: list[str]


class FigureModel(BaseModel):
    kind: Literal["changed", "added", "removed"]
    before: str | None
    after: str | None


class ChangeModel(BaseModel):
    found_at: int = Field(..., description="Its place in reading order on the page: the same on every run.")
    kind: revision_changes.Kind
    newer_box: BoxModel
    older_box: BoxModel | None = Field(None, description="The same place on the older page, in its own shares.")
    figures: list[FigureModel]
    lines: Literal["added", "removed", "changed"] | None
    guard: Literal["fire_rating", "level", "dimension"] | None
    area: str | None
    move: dict[str, Any] | None
    markup: str | None
    ink_before: list[list[int]] = Field(
        ...,
        description="The older ink the change replaced, as strokes [x0, y0, x1, y1] on the newer page in "
        "ten-thousandths of its width and height.",
    )


class DeclaredModel(BaseModel):
    box: BoxModel
    index: dict[str, str | None] | None
    lines: list[str]


class AnswerModel(BaseModel):
    id: str
    state: revision_items.Answer
    placed: dict[str, Any] | None


class PageModel(BaseModel):
    older_page: int
    newer_page: int
    paired_by: revision_changes.PairedBy
    state: revision_changes.State
    reasons: list[FailureModel]
    alignment: AlignmentModel | None
    changes: list[ChangeModel]
    declared: DeclaredModel | None
    answers: list[AnswerModel]
    more: int


class SheetModel(BaseModel):
    page: int
    number: str | None


class ChangesResponse(BaseModel):
    engine: int
    pairs: int = Field(..., description="How many sheet pairs the two Fassungen make; slice through them by start.")
    came: list[SheetModel]
    went: list[SheetModel]
    pages: list[PageModel]
    unreadable: bool


async def _pdf(file: UploadFile) -> bytes:
    data = await file.read(MAX_PDF_BYTES + 1)
    if len(data) > MAX_PDF_BYTES:
        raise HTTPException(status_code=413, detail="A Fassung is too large to compare")
    return data


def _picked(rows: list[PickedModel]) -> dict[int, revision_items.Picked]:
    return {
        row.page: revision_items.Picked(
            older=((row.older[0].x, row.older[0].y), (row.older[1].x, row.older[1].y)),
            newer=((row.newer[0].x, row.newer[0].y), (row.newer[1].x, row.newer[1].y)),
        )
        for row in rows
    }


def add_revision_changes_routes(router: APIRouter) -> None:

    @router.post(
        REVISION_CHANGES_PATH,
        response_model=ChangesResponse,
        tags=["internal"],
        summary="What a newer Fassung changed against the one before, one slice of sheet pairs (internal)",
    )
    async def post_revision_changes(
        request: Request,
        older: UploadFile = File(..., description="The older Fassung's PDF."),
        newer: UploadFile = File(..., description="The newer Fassung's PDF."),
        body: str = Form("{}", description="ChangesRequest as JSON: the open Anmerkungen, picked points, the slice."),
    ) -> ChangesResponse:
        _require_internal_token(request)
        try:
            asked = ChangesRequest.model_validate_json(body)
        except ValidationError as error:
            raise HTTPException(status_code=422, detail=error.errors(include_url=False)) from None
        older_pdf, newer_pdf = await _pdf(older), await _pdf(newer)
        marks = [revision_recheck.mark(m.id, m.page, m.x, m.y, m.w, m.h, m.text) for m in asked.marks]
        limit = asked.count * revision_changes.TOO_HEAVY_S + SLACK_S
        try:
            found = await asyncio.wait_for(
                asyncio.to_thread(
                    revision_changes.compare,
                    older_pdf,
                    newer_pdf,
                    marks,
                    _picked(asked.picked),
                    asked.start,
                    asked.count,
                ),
                limit,
            )
        except TimeoutError:
            raise HTTPException(status_code=504, detail="The comparison took too long") from None
        return ChangesResponse.model_validate(found)
