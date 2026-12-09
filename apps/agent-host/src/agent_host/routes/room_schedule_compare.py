from __future__ import annotations

import asyncio
import logging
from typing import Any
from uuid import UUID

from fastapi import APIRouter
from fastapi import HTTPException
from fastapi import Request
from pydantic import BaseModel
from pydantic import ConfigDict
from pydantic import Field

from agent.knowledge import room_schedule_files as files

logger = logging.getLogger(__name__)

_COMPARE_TIMEOUT_SECONDS = 90.0
MAX_PLANS = 8
MAX_PAGE = 2000


class NamedDocument(BaseModel):
    model_config = ConfigDict(extra="forbid")

    document_id: UUID = Field(..., description="The document id; names it in every place of the answer.")
    file_name: str = Field(..., min_length=1, max_length=512)


class PlanSource(NamedDocument):
    pages: list[int] | None = Field(None, max_length=200, description="1-based pages to read; all pages when left out.")


class RoomScheduleCompareRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    plans: list[PlanSource] = Field(..., min_length=1, max_length=MAX_PLANS)
    schedule: NamedDocument


async def _load(collection: str, stored: NamedDocument, organization_id: str | None) -> bytes | None:
    from knowledge_layer.page_image import PageImageUnavailable
    from knowledge_layer.page_image import load_stored_bytes

    try:
        return await load_stored_bytes(
            collection, stored.file_name, organization_id=organization_id, document_id=str(stored.document_id)
        )
    except PageImageUnavailable:
        return None


def _pages(plan: PlanSource) -> tuple[int, ...] | None:
    if not plan.pages:
        return None
    return tuple(page for page in plan.pages if 1 <= page <= MAX_PAGE) or None


async def compare(collection: str, request: RoomScheduleCompareRequest, office: str | None) -> dict[str, Any]:
    loaded = await asyncio.gather(
        _load(collection, request.schedule, office), *(_load(collection, plan, office) for plan in request.plans)
    )
    schedule_bytes, plan_bytes = loaded[0], loaded[1:]
    if schedule_bytes is None:
        raise HTTPException(status_code=404, detail="The room schedule is not stored")
    plans = [
        files.PlanFile(str(plan.document_id), data, _pages(plan))
        for plan, data in zip(request.plans, plan_bytes, strict=True)
        if data is not None
    ]
    missing = [
        {"source": str(plan.document_id), "page": None, "reason": "unreadable"}
        for plan, data in zip(request.plans, plan_bytes, strict=True)
        if data is None
    ]
    schedule = files.ScheduleFile(str(request.schedule.document_id), request.schedule.file_name, schedule_bytes)
    try:
        found = await asyncio.wait_for(
            asyncio.to_thread(files.compare_files, plans, schedule), _COMPARE_TIMEOUT_SECONDS
        )
    except TimeoutError:
        raise HTTPException(status_code=504, detail="The plans took too long to read") from None
    found["unread"] = missing + found["unread"]
    return found


def add_room_schedule_compare_routes(router: APIRouter) -> None:

    @router.post(
        "/v1/collections/{collection_name}/room-schedule-compare",
        tags=["documents"],
        summary="Compare the room stamps of PDF plans with the rows of a room schedule, read from the files",
    )
    async def post_room_schedule_compare(
        collection_name: str,
        request: RoomScheduleCompareRequest,
        http_request: Request,
    ) -> dict[str, Any]:
        from .internal_auth import internal_office

        return await compare(collection_name, request, internal_office(http_request))
