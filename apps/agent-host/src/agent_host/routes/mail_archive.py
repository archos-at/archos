from __future__ import annotations

import asyncio
import logging
from typing import Self
from urllib.parse import quote
from uuid import UUID

from fastapi import APIRouter
from fastapi import Depends
from fastapi import HTTPException
from fastapi import Response
from pydantic import BaseModel
from pydantic import ConfigDict
from pydantic import Field
from pydantic import model_validator

from ..file_reference import OrganizationId
from ..mail_archive.archives import use_archive
from ..mail_archive.reader import ArchiveError
from ..mail_archive.reader import ArchiveMessage
from ..mail_archive.reader import AttachmentInfo
from ..mail_archive.reader import AttachmentTooLargeError
from ..mail_archive.reader import UnreadableItemError
from ..mail_archive.remote_file import ArchiveParts
from ..mail_archive.remote_file import MissingPartError
from ..mail_archive.remote_file import RemoteFileError
from .internal_auth import _require_internal_token

logger = logging.getLogger(__name__)

MAX_ATTACHMENT_BYTES = 512 * 1024 * 1024

MAX_PARTS = 4096


class ArchiveRef(BaseModel):
    model_config = ConfigDict(extra="forbid")

    organization_id: OrganizationId
    parts: list[UUID] = Field(min_length=1, max_length=MAX_PARTS)
    part_size: int = Field(gt=0)
    size: int = Field(gt=0)

    @model_validator(mode="after")
    def _the_parts_hold_the_size(self) -> Self:
        if len(self.parts) != -(-self.size // self.part_size):
            raise ValueError("size bytes in parts of part_size do not fill exactly the named parts")
        return self

    def stored(self) -> ArchiveParts:
        return ArchiveParts(self.organization_id, tuple(str(part) for part in self.parts), self.part_size, self.size)


class MessagesRequest(BaseModel):
    archive: ArchiveRef
    start: int = Field(ge=0)
    limit: int = Field(default=25, ge=1, le=200)


class AttachmentRequest(BaseModel):
    archive: ArchiveRef
    position: int = Field(ge=0)
    index: int = Field(ge=0)


def add_mail_archive_routes(router: APIRouter) -> None:
    internal_only = [Depends(_require_internal_token)]

    @router.post(
        "/v1/mail-archive/messages",
        tags=["platform"],
        summary="A page of messages from an Outlook archive",
        dependencies=internal_only,
    )
    async def messages(request: MessagesRequest) -> dict:
        page = await _read(lambda archive: archive.page(request.start, request.limit), request.archive)
        return {
            "total": page.total,
            "next_position": page.next_position,
            "messages": [_message_json(message) for message in page.messages],
        }

    @router.post(
        "/v1/mail-archive/attachment",
        tags=["platform"],
        summary="One attachment of an archived message",
        dependencies=internal_only,
    )
    async def attachment(request: AttachmentRequest) -> Response:
        info, data = await _read(
            lambda archive: archive.attachment(request.position, request.index, MAX_ATTACHMENT_BYTES), request.archive
        )
        return Response(
            content=data,
            media_type="application/octet-stream",
            headers={"x-attachment-filename": quote(info.filename, safe="")},
        )


async def _read(operation, ref: ArchiveRef):  # noqa: ANN001, ANN202 - a closure over the open archive

    def run():  # noqa: ANN202
        with use_archive(ref.stored()) as archive:
            return operation(archive)

    try:
        return await asyncio.to_thread(run)
    except AttachmentTooLargeError as error:
        raise HTTPException(status_code=413, detail="The attachment is too large to import.") from error
    except UnreadableItemError as error:
        raise HTTPException(status_code=409, detail=str(error)) from error
    except ArchiveError as error:
        raise HTTPException(status_code=422, detail=str(error)) from error
    except MissingPartError as error:
        logger.warning("mail archive of %s: a part is gone from the file service: %s", ref.organization_id, error)
        raise HTTPException(status_code=410, detail="A part of the archive is missing from storage.") from error
    except RemoteFileError as error:
        logger.warning("mail archive of %s: the file service gave no bytes: %s", ref.organization_id, error)
        raise HTTPException(status_code=502, detail="The archive could not be read from storage.") from error


def _message_json(message: ArchiveMessage) -> dict:
    base = {
        "position": message.position,
        "kind": message.kind,
        "message_class": message.message_class,
        "folder_path": list(message.folder_path),
    }
    if message.kind == "unreadable":
        return {**base, "message_class": "", "detail": message.message_class}
    if message.kind != "mail":
        return base
    return {
        **base,
        "subject": message.subject,
        "sender": _address(message.sender),
        "to": [_address(item) for item in message.to],
        "cc": [_address(item) for item in message.cc],
        "bcc": [_address(item) for item in message.bcc],
        "sent_at": message.sent_at.isoformat() if message.sent_at else None,
        "received_at": message.received_at.isoformat() if message.received_at else None,
        "message_id": message.message_id,
        "in_reply_to": message.in_reply_to,
        "references": message.references,
        "conversation_index": message.conversation_index,
        "body": {
            "text": message.body.text if message.body else "",
            "source": message.body.source if message.body else "none",
            "truncated": bool(message.body and message.body.truncated),
        },
        "attachments": [_attachment_json(item) for item in message.attachments],
    }


def _address(address) -> dict | None:  # noqa: ANN001 - Address | None
    if address is None:
        return None
    return {"name": address.name, "address": address.address}


def _attachment_json(info: AttachmentInfo) -> dict:
    return {
        "index": info.index,
        "filename": info.filename,
        "content_type": info.content_type,
        "size": info.size,
        "inline": info.inline,
        "embedded_message": info.embedded_message,
    }
