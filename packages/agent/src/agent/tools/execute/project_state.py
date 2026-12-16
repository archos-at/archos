from __future__ import annotations

import asyncio
import logging
from typing import Any

from ..documents.draft_store import FILED_DOCUMENT_KEY
from ..documents.draft_store import FILED_HASH_KEY
from ..documents.draft_store import DraftBackend

logger = logging.getLogger(__name__)

MAX_CHECKED = 4

CHECK_TIMEOUT_S = 3.0

VERSION_LIST = "document-version-list"

OPEN_STATES = frozenset({"draft", "in_review", "changes_requested"})


def current_version(listing: dict[str, Any]) -> dict[str, Any]:
    versions = [version for version in listing.get("versions") or [] if isinstance(version, dict)]
    open_versions = [version for version in versions if version.get("state") in OPEN_STATES]
    if open_versions:
        return max(open_versions, key=lambda version: version.get("versionNumber") or 0)
    published = listing.get("publishedVersionId")
    return next((version for version in versions if published and version.get("id") == published), {})


async def read_listing(document_id: str) -> dict[str, Any] | None:
    from agent.common.merged_routes import merged_call
    from agent.tools.workspace.register import read_operation

    return await read_operation(*merged_call(VERSION_LIST, {"params": {"id": document_id}}))


async def _current(document_id: str) -> dict[str, Any]:
    try:
        listing = await asyncio.wait_for(read_listing(document_id), CHECK_TIMEOUT_S)
    except TimeoutError:
        listing = None
    if listing is None:
        logger.info("execute: the project state of a filed draft could not be read")
        return {}
    return current_version(listing)


def _note(path: str, version: dict) -> str:
    number = version.get("versionNumber")
    which = f" (now Fassung {number})" if isinstance(number, int) else ""
    return (
        f"note: {path} was changed in the project by a person since it was filed{which}; this run worked on the "
        "conversation's copy, which lacks their changes. To build on their version, name the project document in "
        "`documents` and write the result to this path. Tell the user which version you used."
    )


async def changed_in_project(backend: DraftBackend, draft_paths: list[str]) -> list[str]:
    filings = await backend.afilings(draft_paths)
    checked = [
        (path, filing)
        for path, filing in filings.items()
        if filing.get(FILED_DOCUMENT_KEY) and filing.get(FILED_HASH_KEY)
    ][:MAX_CHECKED]
    versions = await asyncio.gather(*(_current(filing[FILED_DOCUMENT_KEY]) for _, filing in checked))
    return [
        _note(path, version)
        for (path, filing), version in zip(checked, versions, strict=True)
        if isinstance(version.get("contentHash"), str)
        and version["contentHash"]
        and version["contentHash"] != filing[FILED_HASH_KEY]
    ]
