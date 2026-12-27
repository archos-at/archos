from __future__ import annotations

import asyncio
import logging
from collections.abc import Sequence
from typing import Any
from uuid import UUID

from fastapi import APIRouter
from fastapi import Request
from pydantic import BaseModel
from pydantic import ConfigDict
from pydantic import Field
from pydantic import model_validator

from agent.common.licensed_text import licensed_document_scope
from agent.knowledge import revision_crops as crops
from agent.knowledge import revision_recheck
from agent.knowledge import site_photo_check as photos
from agent.observability.direct_trace import observed_surface

from . import revision_compare as compared

logger = logging.getLogger(__name__)

PAGES_AT_ONCE = 4


class StoredFileModel(BaseModel):
    model_config = ConfigDict(extra="forbid")

    collection: str = Field(..., min_length=1, max_length=512)
    file_name: str = Field(..., min_length=1, max_length=512)
    document_id: UUID


class PhotoMarkModel(StoredFileModel):
    id: str = Field(..., min_length=1, max_length=64, description="The mark's id; answered under the same id.")
    page: int = Field(..., ge=1, le=compared.MAX_PAGE)
    x: float = Field(..., ge=0, le=1)
    y: float = Field(..., ge=0, le=1)
    w: float = Field(0, ge=0, le=1, description="0 for a pin: a small place around it is shown.")
    h: float = Field(0, ge=0, le=1)
    text: str = Field("", max_length=2000, description="What the mark says; shown to the decision model.")


class SitePhotoCheckRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    photo: StoredFileModel
    marks: list[PhotoMarkModel] = Field(..., max_length=photos.MAX_MARKS)

    @model_validator(mode="after")
    def _ids_once(self) -> SitePhotoCheckRequest:
        if len({found.id for found in self.marks}) != len(self.marks):
            raise ValueError("each mark is named once")
        return self


class PhotoMarkAnswerModel(BaseModel):
    id: str
    concerns: float = Field(..., ge=0, le=1, description="The decision model's probability that the photo shows it.")
    verdict: photos.Verdict
    sure: float | None = Field(None, ge=0, le=1, description="The probability of the verdict; null when none ran.")


class SitePhotoCheckResponse(BaseModel):
    marks: list[PhotoMarkAnswerModel] = Field(..., description="Only the marks the photo shows.")
    asked: int = Field(..., description="How many marks were shown to the decision model.")
    decided: bool = Field(..., description="False when a decision did not run: the marks not listed are not known.")
    withheld: list[str] = Field(
        ..., description="Marks on a licensed copy whose office has not confirmed AI processing; never shown."
    )
    unread: list[str] = Field(..., description="Marks whose plan page could not be read.")
    photo_unread: bool = Field(False, description="True when the photo could not be read or may not be shown.")


def _licence(stored: StoredFileModel) -> Any:
    from agent.tools.look.place import document_licence

    return document_licence(stored.collection, stored.file_name, document_id=str(stored.document_id))


def _allowed(licence: Any) -> bool:
    return licence is None or not licence.licensed or bool(licence.ai_processing)


async def _photo(stored: StoredFileModel, office: str | None) -> bytes | None:
    from knowledge_layer.page_image import PageImageUnavailable
    from knowledge_layer.page_image import load_stored_bytes

    try:
        raw = await load_stored_bytes(
            stored.collection, stored.file_name, organization_id=office, document_id=str(stored.document_id)
        )
    except PageImageUnavailable:
        return None
    return await asyncio.to_thread(photos.photo, raw)


async def _plan_page(stored: StoredFileModel, page: int, office: str | None) -> bytes | None:
    from knowledge_layer.page_image import PageImageUnavailable
    from knowledge_layer.page_image import load_page_jpeg

    try:
        rendered = await load_page_jpeg(
            stored.collection,
            stored.file_name,
            page,
            organization_id=office,
            document_id=str(stored.document_id),
            max_dim=crops.RENDER_LONG_SIDE_PX,
        )
    except PageImageUnavailable:
        return None
    return rendered.jpeg


def _cropped(jpeg: bytes, marks: Sequence[revision_recheck.Mark]) -> list[photos.Shown]:
    page = photos.plan_page(jpeg)
    return [photos.shown(page, found) for found in marks]


async def _shown(
    requested: Sequence[PhotoMarkModel], office: str | None
) -> tuple[list[photos.Shown], list[str], list[str], Any]:
    licences: dict[UUID, Any] = {}
    for found in requested:
        if found.document_id not in licences:
            licences[found.document_id] = await asyncio.to_thread(_licence, found)
    withheld = [found.id for found in requested if not _allowed(licences[found.document_id])]
    pages: dict[tuple[UUID, int], list[PhotoMarkModel]] = {}
    for found in requested:
        if found.id not in withheld:
            pages.setdefault((found.document_id, found.page), []).append(found)
    gate = asyncio.Semaphore(PAGES_AT_ONCE)

    async def one(group: list[PhotoMarkModel]) -> list[photos.Shown] | None:
        async with gate:
            jpeg = await _plan_page(group[0], group[0].page, office)
            if jpeg is None:
                return None
            marks = [revision_recheck.mark(m.id, m.page, m.x, m.y, m.w, m.h, m.text) for m in group]
            try:
                return await asyncio.to_thread(_cropped, jpeg, marks)
            except Exception:  # noqa: BLE001 - a page that cannot be cropped is said as unread
                logger.info("A plan page could not be cropped for a site photo check", exc_info=True)
                return None

    groups = list(pages.values())
    built = await asyncio.gather(*(one(group) for group in groups))
    order = {found.id: index for index, found in enumerate(requested)}
    shown = sorted((item for items in built if items for item in items), key=lambda item: order[item.mark.id])
    unread = [found.id for group, items in zip(groups, built, strict=True) if items is None for found in group]
    licensed = next((terms for terms in licences.values() if terms is not None and terms.licensed), None)
    return shown, withheld, unread, licensed


def add_site_photo_check_routes(router: APIRouter) -> None:

    @router.post(
        "/v1/site-photo-check",
        response_model=SitePhotoCheckResponse,
        tags=["documents"],
        summary="Say which open marks a site photo shows, and whether each looks fixed",
    )
    async def post_site_photo_check(request: SitePhotoCheckRequest, http_request: Request) -> SitePhotoCheckResponse:
        from .internal_auth import internal_office

        office = internal_office(http_request)
        unread = SitePhotoCheckResponse(marks=[], asked=0, decided=False, withheld=[], unread=[], photo_unread=True)
        if not _allowed(await asyncio.to_thread(_licence, request.photo)):
            return unread
        picture = await _photo(request.photo, office)
        if picture is None:
            return unread
        shown, withheld, unread_marks, licence = await _shown(request.marks, office)
        if not shown:
            return SitePhotoCheckResponse(
                marks=[], asked=0, decided=True, withheld=withheld, unread=unread_marks, photo_unread=False
            )
        with (
            licensed_document_scope(licence),
            observed_surface("site-photo-check", organization_id=office, metadata={"marks": len(shown)}),
        ):
            said = await photos.check(picture, shown, organization_id=office)
        return SitePhotoCheckResponse(
            marks=[PhotoMarkAnswerModel(**found) for found in said["marks"]],
            asked=said["asked"],
            decided=said["decided"],
            withheld=withheld,
            unread=unread_marks,
        )
