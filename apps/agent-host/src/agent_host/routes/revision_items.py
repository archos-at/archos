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

from agent.knowledge import revision_items
from agent.knowledge import revision_recheck

from .internal_auth import _require_internal_token

logger = logging.getLogger(__name__)

REVISION_ITEMS_PATH = "/v1/revision-items"
MAX_PDF_BYTES = 150 * 1024 * 1024
MAX_MARKS = 500
ITEMS_TIMEOUT_S = 110.0

Share = float


class PointModel(BaseModel):
    model_config = ConfigDict(extra="forbid")
    x: float = Field(..., ge=0, le=1)
    y: float = Field(..., ge=0, le=1)


class PickedModel(BaseModel):
    model_config = ConfigDict(extra="forbid")
    page: int = Field(..., ge=1, le=revision_items.MAX_PAGES)
    older: list[PointModel] = Field(..., min_length=2, max_length=2)
    newer: list[PointModel] = Field(..., min_length=2, max_length=2)


class MarkModel(BaseModel):
    model_config = ConfigDict(extra="forbid")
    id: str = Field(..., min_length=1, max_length=64)
    page: int = Field(..., ge=1, le=100_000)
    x: float = Field(..., ge=0, le=1)
    y: float = Field(..., ge=0, le=1)
    w: float = Field(0, ge=0, le=1)
    h: float = Field(0, ge=0, le=1)
    text: str = Field("", max_length=4000)


class ItemsRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    marks: list[MarkModel] = Field(default_factory=list, max_length=MAX_MARKS)
    picked: list[PickedModel] = Field(default_factory=list, max_length=revision_items.MAX_PAGES)


class FailureModel(BaseModel):
    reason: revision_items.Reason
    side: Literal["older", "newer"] | None
    count: int | None


class BoxModel(BaseModel):
    x: float
    y: float
    w: float
    h: float


class AlignmentModel(BaseModel):
    by: Literal["texts", "same_page", "points"]
    matrix: list[float] = Field(
        ..., description="[a, b, c, d, e, f]: an older share (x, y) lies at (a·x + c·y + e, b·x + d·y + f)."
    )
    anchors: int = Field(..., description="Texts printed once on both that agree on the placement.")
    grid: list[str] = Field(..., description="Grid labels among them: numbers first, then letters.")
    max_deviation_mm: float = Field(..., description="The largest deviation of an agreeing text, in mm on paper.")
    detects_from_mm: float = Field(..., description="Linework within this many mm on paper counts as unchanged.")
    scale: int | None = Field(None, description="The sheet's scale where it holds, e.g. 100 for 1:100.")
    title_block_excluded: bool
    not_compared: list[str]


class ChangeItemModel(BoxModel):
    page: int
    label: str
    before_box: BoxModel = Field(..., description="The same place on the older page, in its own shares.")
    change: dict[str, Any]
    area: str | None
    guard: Literal["level", "dimension", "fire_rating"] | None
    move: dict[str, Any] | None


class AnswerModel(BaseModel):
    id: str
    state: revision_items.Answer
    placed: dict[str, Any] | None


class PageItemsModel(BaseModel):
    page: int
    state: Literal["aligned", "failed"]
    reasons: list[FailureModel]
    alignment: AlignmentModel | None
    differences: int
    more: int
    changes: list[ChangeItemModel]
    answers: list[AnswerModel]


class ItemsResponse(BaseModel):
    pages: list[PageItemsModel]


async def _pdf(file: UploadFile) -> bytes:
    data = await file.read(MAX_PDF_BYTES + 1)
    if len(data) > MAX_PDF_BYTES:
        raise HTTPException(status_code=413, detail="A revision is too large to compare")
    return data


def _picked(rows: list[PickedModel]) -> dict[int, revision_items.Picked]:
    return {
        row.page: revision_items.Picked(
            older=((row.older[0].x, row.older[0].y), (row.older[1].x, row.older[1].y)),
            newer=((row.newer[0].x, row.newer[0].y), (row.newer[1].x, row.newer[1].y)),
        )
        for row in rows
    }


def add_revision_items_routes(router: APIRouter) -> None:

    @router.post(
        REVISION_ITEMS_PATH,
        response_model=ItemsResponse,
        tags=["internal"],
        summary="A new revision's unasked differences and what it did at each open mark, from the two PDFs (internal)",
    )
    async def post_revision_items(
        request: Request,
        older: UploadFile = File(..., description="The earlier revision's PDF."),
        newer: UploadFile = File(..., description="The new revision's PDF."),
        body: str = Form("{}", description="ItemsRequest as JSON: the open marks and the points a person picked."),
    ) -> ItemsResponse:
        _require_internal_token(request)
        try:
            asked = ItemsRequest.model_validate_json(body)
        except ValidationError as error:
            raise HTTPException(status_code=422, detail=error.errors(include_url=False)) from None
        older_pdf, newer_pdf = await _pdf(older), await _pdf(newer)
        marks = [revision_recheck.mark(m.id, m.page, m.x, m.y, m.w, m.h, m.text) for m in asked.marks]
        try:
            pages = await asyncio.wait_for(
                asyncio.to_thread(revision_items.revision_items, older_pdf, newer_pdf, marks, _picked(asked.picked)),
                ITEMS_TIMEOUT_S,
            )
        except TimeoutError:
            raise HTTPException(status_code=504, detail="The comparison took too long") from None
        return ItemsResponse(pages=[PageItemsModel.model_validate(page) for page in pages])
