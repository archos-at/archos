from __future__ import annotations

import asyncio
import logging
from dataclasses import dataclass

from agent.common import file_service
from agent.common.stored_file import AMBIGUOUS_NAME
from agent.common.stored_file import AmbiguousDocumentName
from agent.common.stored_file import StoredFile
from agent.common.stored_file import StoredFileUnavailable

from . import view_image as _view
from . import view_rendering as _rendering

logger = logging.getLogger(__name__)


class PageImageUnavailable(Exception):
    def __init__(self, reason: str) -> None:
        super().__init__(reason)
        self.reason = reason


@dataclass(frozen=True)
class PageImage:
    jpeg: bytes
    width: int
    height: int


async def _located(collection: str, file_name: str, organization_id: str | None, document_id: str | None) -> StoredFile:
    try:
        stored = await _view.locate(collection, file_name, organization_id, document_id=document_id)
    except AmbiguousDocumentName:
        raise PageImageUnavailable(AMBIGUOUS_NAME) from None
    except StoredFileUnavailable:
        raise PageImageUnavailable("not_stored") from None
    if stored is None:
        raise PageImageUnavailable("not_stored")
    return stored


async def _bytes(stored: StoredFile, file_name: str, timeout: float) -> bytes:
    data = await _view._read(stored, timeout, file_name)
    if data is None:
        raise PageImageUnavailable("fetch_failed")
    return data


async def load_stored_bytes(
    collection: str,
    file_name: str,
    *,
    organization_id: str | None = None,
    document_id: str | None = None,
    timeout: float = 30.0,
) -> bytes:
    """The stored file itself, as `load_page_jpeg` finds it, for a reader that needs more than a picture."""
    return await _bytes(await _located(collection, file_name, organization_id, document_id), file_name, timeout)


async def _uploaded_image(stored: StoredFile, file_name: str, limit: int, timeout: float) -> PageImage:
    data = await _bytes(stored, file_name, timeout)
    try:
        jpeg, width, height = await asyncio.wait_for(
            asyncio.to_thread(_rendering._normalize_image_to_jpeg, data, limit), timeout=timeout
        )
    except Exception:  # noqa: BLE001 - a damaged image and one no reader knows alike
        logger.warning("page_image: the image %s could not be decoded", file_name, exc_info=True)
        raise PageImageUnavailable("page_not_found") from None
    return PageImage(jpeg=jpeg, width=width, height=height)


async def load_page_jpeg(
    collection: str,
    file_name: str,
    page: int,
    *,
    organization_id: str | None = None,
    document_id: str | None = None,
    max_dim: int | None = None,
    timeout: float = 30.0,
) -> PageImage:
    if page < 1:
        raise PageImageUnavailable("invalid_page")
    limit = max_dim or _view.default_max_dim()
    stored = await _located(collection, file_name, organization_id, document_id)
    if _view._is_standalone_image(file_name):
        if page != 1:
            raise PageImageUnavailable("page_not_found")
        return await _uploaded_image(stored, file_name, limit, timeout)
    try:
        jpeg, width, height = await _view._page_picture(stored, page, _view.ViewLimits(max_dim=limit, timeout=timeout))
    except file_service.FileServiceRefusedError as refused:
        if refused.no_such_file:
            raise PageImageUnavailable("page_not_found") from None
        logger.warning("page_image: the picture of %s/%s page %d was refused", collection, file_name, page)
        raise PageImageUnavailable("fetch_failed") from None
    except Exception:  # noqa: BLE001 - every other failure is the same answer to the caller
        logger.warning("page_image: no picture of %s/%s page %d", collection, file_name, page, exc_info=True)
        raise PageImageUnavailable("fetch_failed") from None
    return PageImage(jpeg=jpeg, width=width, height=height)
