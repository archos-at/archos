from __future__ import annotations

import asyncio
from typing import Any
from typing import Literal

from fastapi import APIRouter
from fastapi import HTTPException
from fastapi import Request
from pydantic import BaseModel
from pydantic import ConfigDict
from pydantic import Field
from pydantic import model_validator

from agent.common.licensed_text import licensed_document_scope
from agent.knowledge import revision_recheck
from agent.observability.direct_trace import observed_surface

from . import revision_compare as compared

MAX_MARKS = 500


class RecheckMarkModel(BaseModel):
    model_config = ConfigDict(extra="forbid")

    id: str = Field(..., min_length=1, max_length=64, description="The mark's id; answered under the same id.")
    page: int = Field(..., ge=1, le=compared.MAX_PAGE, description="Page of the older Fassung the mark sits on.")
    x: float = Field(..., ge=0, le=1)
    y: float = Field(..., ge=0, le=1)
    w: float = Field(0, ge=0, le=1, description="0 for a pin: a small place around it is rechecked.")
    h: float = Field(0, ge=0, le=1)
    text: str = Field("", max_length=2000, description="What the mark says; shown to the decision model.")


class RevisionRecheckRequest(compared.RevisionPair):
    marks: list[RecheckMarkModel] = Field(..., max_length=MAX_MARKS)

    @model_validator(mode="after")
    def _ids_once(self) -> RevisionRecheckRequest:
        if len({found.id for found in self.marks}) != len(self.marks):
            raise ValueError("each mark is named once")
        return self


class RecheckPlaceModel(BaseModel):
    page: int
    x: float
    y: float
    w: float
    h: float


class RecheckAnswerModel(BaseModel):
    id: str
    placed: RecheckPlaceModel | None = Field(
        ..., description="Where the mark's place lies on the newer Fassung; null when it is off the sheet or unread."
    )
    changed: bool = Field(..., description="Linework or printed text changed at the place.")
    verdict: revision_recheck.Verdict | None = Field(
        ..., description="fixed, still, changed (check it) or gone; null when the place could not be read."
    )
    sure: float | None = Field(None, ge=0, le=1, description="The decision model's probability of the verdict.")
    method: Literal["geometry", "decision"]
    reason: revision_recheck.Reason | None = Field(None, description="Why the verdict is null.")


class RevisionRecheckResponse(BaseModel):
    marks: list[RecheckAnswerModel]
    withheld: bool = Field(
        ...,
        description="True when no crop was shown to the decision model: a licensed copy not confirmed for AI "
        "processing. Changed places then stay 'changed'.",
    )


async def _pdfs(collection: str, pair: compared.Revisions, office: str | None) -> tuple[bytes, bytes] | None:
    from knowledge_layer.page_image import PageImageUnavailable

    if not all(row.file_name.lower().endswith(".pdf") for row in (pair.older, pair.newer)):
        return None
    try:
        older, newer = await asyncio.gather(
            *(
                compared._load_pdf(collection, row.file_name, office, row.document_id)
                for row in (pair.older, pair.newer)
            )
        )
    except PageImageUnavailable:
        return None
    return older, newer


def _looking(collection: str, pair: compared.Revisions) -> tuple[bool, Any]:
    try:
        return True, compared._licence_of(collection, pair.older, pair.newer)
    except HTTPException:
        return False, None


def add_revision_recheck_routes(router: APIRouter) -> None:

    @router.post(
        "/v1/collections/{collection_name}/revision-recheck",
        response_model=RevisionRecheckResponse,
        tags=["documents"],
        summary="Say what became of each open mark of the older Fassung on the newer one",
    )
    async def post_revision_recheck(
        collection_name: str,
        request: RevisionRecheckRequest,
        http_request: Request,
    ) -> RevisionRecheckResponse:
        from .internal_auth import internal_office

        pair = await compared._ingested_or_409(collection_name, request)
        marks = [
            revision_recheck.mark(found.id, found.page, found.x, found.y, found.w, found.h, found.text)
            for found in request.marks
        ]
        pdfs = await _pdfs(collection_name, pair, internal_office(http_request))
        if pdfs is None:
            unread = [revision_recheck.answer(found, reason="not_a_drawing") for found in marks]
            return RevisionRecheckResponse(marks=[RecheckAnswerModel(**found) for found in unread], withheld=False)
        look, licence = await asyncio.to_thread(_looking, collection_name, pair)
        with (
            licensed_document_scope(licence),
            observed_surface(
                "revision-recheck", organization_id=internal_office(http_request), metadata={"marks": len(marks)}
            ),
        ):
            answers = await revision_recheck.recheck(*pdfs, marks, look=look)
        return RevisionRecheckResponse(marks=[RecheckAnswerModel(**found) for found in answers], withheld=not look)
