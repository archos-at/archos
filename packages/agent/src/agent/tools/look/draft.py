from __future__ import annotations

from typing import Any

from agent import project_context
from agent.common.merged_routes import merged_call

from ..documents.draft_store import DRAFT_ROOT
from ..documents.draft_store import draft_path
from ..documents.draft_store import get_draft_backend
from ..workspace.client import WorkspaceError
from ..workspace.register import read_operation_result

RENDITION = "conversation-draft-rendition-get"

RUN_FILE_RENDITION = "run-file-rendition-get"

PICTURE_MIMES = ("image/png", "image/jpeg")

PDF_MIME = "application/pdf"

OFFICE_SUFFIXES = (".docx", ".xlsx", ".pptx")

PICTURE_SUFFIXES = (".png", ".jpg", ".jpeg")

BROWSER_SUFFIXES = (".html", ".htm", ".svg")

UNSEEN = "You have not seen this file: if you hand it over, say so."

NOT_A_DRAFT = "`{path}` is not a file of the working directory. Name a draft as `" + DRAFT_ROOT + "<name>.<ext>`."

NO_CONVERSATION = (
    "This run belongs to no conversation, so it has no working directory and no draft to look at. To look at a "
    "file a script-run returned, pass its `stagedFileId` as `run_file`. " + UNSEEN
)

NOT_A_RUN_FILE = "`{run_file}` is not a stagedFileId. Pass the `stagedFileId` script-run answered for the file."

RUN_FILE_GONE = (
    "No file a script-run returned is waiting under `{run_file}`: it lives as long as its link (an hour). Run the "
    "script again, and look at the file it returns."
)

RUN_FILE_NOT_DRAWN = (
    "The file under `{run_file}` is not one a look can draw: a look shows PDF, Word, Excel, PowerPoint, PNG and "
    "JPEG files."
)

NO_FILE = "There is no file at `{path}`. Use `ls` to see what it is really called."

NOT_DRAWN = (
    "`{path}` is not a file a look can draw. A look shows PDF, Word, Excel, PowerPoint, PNG and JPEG drafts; "
    "read any other with `read_file`."
)

NO_BROWSER = (
    "`{path}` is drawn by a browser, and none is reachable from here, so no look can show it. Take a PNG "
    "screenshot of it in a run (`cloudflare-puppeteer`), save it under /workspace/, and look at that PNG."
)

NOT_NOW = "The page of `{path}` cannot be shown right now: no PDF of it can be made at the moment. " + UNSEEN

NOT_CONVERTIBLE = (
    "`{path}` cannot be made into a PDF, so no page of it can be shown. The file may be damaged; check it in a "
    "run before you hand it over. " + UNSEEN
)

TOO_LARGE = "`{path}` is too large to be made into a PDF for a look. " + UNSEEN

NO_ENVELOPE = "This run carries no signed request context, so `{path}` cannot be made into a PDF to look at. " + UNSEEN

SERVER_FILE_TOO_LARGE = (
    "`{path}` is too large to be looked at where it lies. Say so and offer to copy it into the project "
    "(document-upload `as: server`), where it can be looked at."
)

REFUSED = "`{path}` could not be made into a PDF to look at (HTTP {status}). " + UNSEEN


async def draft_view(
    document: str, page: int, region: Any, *, limits: Any, tool: str, contact_sheet: bool = False
) -> Any:
    from knowledge_layer.view_image import render_loaded_view

    path = draft_path(document)
    lowered = path.lower()
    if not path.startswith(DRAFT_ROOT) or path == DRAFT_ROOT or ".." in path:
        return NOT_A_DRAFT.format(path=path)
    if lowered.endswith(BROWSER_SUFFIXES):
        return NO_BROWSER.format(path=path)
    if not lowered.endswith((".pdf", *OFFICE_SUFFIXES, *PICTURE_SUFFIXES)):
        return NOT_DRAWN.format(path=path)
    conversation_id = project_context.get_conversation_id_from_context()
    if not conversation_id:
        return NO_CONVERSATION
    data = await (await get_draft_backend(conversation_id)).aread_file(path)
    if data is None:
        return NO_FILE.format(path=path)

    async def load() -> bytes | str:
        if lowered.endswith(OFFICE_SUFFIXES):
            return await _rendition(conversation_id, path)
        return data

    return await render_loaded_view(
        f"your draft '{path}'",
        page,
        region,
        load=load,
        picture=lowered.endswith(PICTURE_SUFFIXES),
        limits=limits,
        tool=tool,
        contact_sheet=contact_sheet,
    )


async def _rendition(conversation_id: str, path: str) -> bytes | str:
    try:
        asked = {"id": conversation_id, "path": path}
        result = await read_operation_result(*merged_call(RENDITION, asked))
    except WorkspaceError:
        return NOT_NOW.format(path=path)
    if result is None:
        return NO_ENVELOPE.format(path=path)
    if result.is_error:
        return _refusal(result.problem or {}, path)
    pdf = next((file.data for file in result.attached if file.mime_type == PDF_MIME), None)
    return pdf if pdf is not None else TOO_LARGE.format(path=path)


async def run_file_view(
    run_file: str,
    page: int,
    region: Any,
    *,
    limits: Any,
    tool: str,
    contact_sheet: bool = False,
    name: str = "",
) -> Any:
    from knowledge_layer.view_image import render_loaded_view

    staged = run_file.strip()
    if not _is_uuid(staged):
        return NOT_A_RUN_FILE.format(run_file=staged)
    loaded = await _run_file_pages(staged, name)
    if isinstance(loaded, str):
        return loaded
    data, mime = loaded

    async def load() -> bytes | str:
        return data

    return await render_loaded_view(
        name or "the file a script-run returned",
        page,
        region,
        load=load,
        picture=mime in PICTURE_MIMES,
        limits=limits,
        tool=tool,
        contact_sheet=contact_sheet,
    )


def _is_uuid(value: str) -> bool:
    from uuid import UUID

    try:
        UUID(value)
    except ValueError:
        return False
    return True


async def _run_file_pages(run_file: str, name: str) -> tuple[bytes, str] | str:
    shown_as = name or run_file
    too_large = SERVER_FILE_TOO_LARGE if name else TOO_LARGE
    try:
        result = await read_operation_result(*merged_call(RUN_FILE_RENDITION, {"id": run_file}))
    except WorkspaceError:
        return NOT_NOW.format(path=shown_as)
    if result is None:
        return NO_ENVELOPE.format(path=shown_as)
    if result.is_error:
        status = (result.problem or {}).get("status")
        if status == 404:
            return RUN_FILE_GONE.format(run_file=run_file)
        if status == 422:
            return RUN_FILE_NOT_DRAWN.format(run_file=shown_as)
        if status == 413:
            return too_large.format(path=shown_as)
        return _refusal(result.problem or {}, shown_as)
    shown = next((file for file in result.attached if file.mime_type in (PDF_MIME, *PICTURE_MIMES)), None)
    return (shown.data, shown.mime_type) if shown is not None else too_large.format(path=shown_as)


def _refusal(problem: dict[str, Any], path: str) -> str:
    status = problem.get("status")
    details = problem.get("details")
    reason = details.get("reason") if isinstance(details, dict) else None
    if status == 404:
        return NO_FILE.format(path=path)
    if status == 413:
        return TOO_LARGE.format(path=path)
    if status == 502 and reason == "rendition-failed":
        return NOT_CONVERTIBLE.format(path=path)
    if status in (502, 503, 429):
        return NOT_NOW.format(path=path)
    return REFUSED.format(path=path, status=status if isinstance(status, int) else "?")
