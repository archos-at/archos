from __future__ import annotations

from functools import partial

from agent.common.drawn_document import DrawDocument
from agent.common.drawn_document import DrawnDocument
from agent.common.merged_routes import merged_call
from agent.common.source_records import SourceVersion
from agent.common.stored_file import StoredFile
from agent.common.version_ref import VersionSelector

from ..workspace.client import WorkspaceError
from ..workspace.register import read_operation_result
from .draft import PDF_MIME

PAGE_RENDITION = "wiki-rendition-get"

PAGE_TYPES = ("text/markdown", "text/x-markdown")

PAGE_SUFFIXES = (".md", ".markdown")

READ_INSTEAD = "Read its text instead."

NOT_A_PAGE = (
    "'{name}' is a text file, not a page people write in the workspace (a mail, for one, or a text an agent made), "
    "so there is nothing to look at. " + READ_INSTEAD
)

TOO_LARGE = "'{name}' is too large to be drawn for a look. " + READ_INSTEAD

NOT_NOW = "'{name}' cannot be drawn right now, so you have not seen it. " + READ_INSTEAD

NOT_DRAWN = "'{name}' could not be drawn (HTTP {status}), so you have not seen it. " + READ_INSTEAD


def _is_written_text(stored: StoredFile, name: str) -> bool:
    written = (stored.content_type or "").split(";")[0].strip().lower()
    return written in PAGE_TYPES or name.lower().endswith(PAGE_SUFFIXES)


def _shown(stored: StoredFile, version: VersionSelector | None) -> SourceVersion | None:
    """Without a version a page is drawn as it stands now, which is its open draft where it has one."""
    served = stored.served
    if version is None and served is not None and served.newer_draft is not None:
        return SourceVersion(id=served.newer_draft.version_id, number=served.newer_draft.number)
    return SourceVersion.of(served)


async def _page_drawn(name: str, version: VersionSelector | None, stored: StoredFile) -> DrawnDocument | str | None:
    if stored.document_id is None or not _is_written_text(stored, name):
        return None
    asked = {"id": stored.document_id}
    if version is not None and stored.version_id is not None:
        asked["versionId"] = stored.version_id
    try:
        result = await read_operation_result(*merged_call(PAGE_RENDITION, asked))
    except WorkspaceError:
        result = None
    if result is None:
        return NOT_NOW.format(name=name)
    if result.is_error:
        return _refusal(result.problem or {}, name)
    pdf = next((file.data for file in result.attached if file.mime_type == PDF_MIME), None)
    if pdf is None:
        return TOO_LARGE.format(name=name)
    stands = "as it stands now" if version is None else f"in {version.shown()}"
    return DrawnDocument(pdf, f"the page '{name}' {stands}", _shown(stored, version))


def _refusal(problem: dict, name: str) -> str:
    status = problem.get("status")
    if status == 404:
        return NOT_A_PAGE.format(name=name)
    if status == 413:
        return TOO_LARGE.format(name=name)
    if status in (429, 502, 503):
        return NOT_NOW.format(name=name)
    return NOT_DRAWN.format(name=name, status=status if isinstance(status, int) else "?")


def draw_page(name: str, version: VersionSelector | None) -> DrawDocument:
    return partial(_page_drawn, name, version)
