from __future__ import annotations

import asyncio
import logging
from uuid import UUID

from fastapi import APIRouter
from fastapi import Depends
from fastapi import HTTPException
from pydantic import BaseModel
from pydantic import ConfigDict

from agent.common import file_service

from ..file_reference import OrganizationId
from ..mail import limits
from ..mail.models import MailRead
from ..mail.models import UnreadableReason
from ..mail.read import read_message_within
from .internal_auth import _require_internal_token

logger = logging.getLogger(__name__)


class MailReadRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    organization_id: OrganizationId
    file_id: UUID


def add_mail_routes(router: APIRouter) -> None:

    @router.post(
        "/v1/mail/read",
        tags=["platform"],
        summary="What one raw mail message says: own text, quoted blocks, calendar",
        dependencies=[Depends(_require_internal_token)],
    )
    async def read_mail(request: MailReadRequest) -> MailRead:
        try:
            raw = await asyncio.to_thread(
                file_service.file_bytes,
                request.organization_id,
                str(request.file_id),
                max_bytes=limits.MAX_MESSAGE_BYTES,
                timeout=limits.FETCH_TIMEOUT_SECONDS,
            )
        except file_service.FileTooLargeError:
            return MailRead.unread(UnreadableReason.MESSAGE_TOO_LARGE)
        except file_service.FileServiceError as error:
            logger.warning("mail read: the file service gave no message: %s", type(error).__name__)
            raise HTTPException(status_code=502, detail="The message could not be read from storage.") from error
        return await read_message_within(raw)
