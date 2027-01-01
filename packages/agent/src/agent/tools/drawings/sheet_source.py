from __future__ import annotations

import asyncio
import io
import threading
from collections import OrderedDict
from collections.abc import Callable
from dataclasses import dataclass
from typing import Any

from agent import project_context
from agent.common.file_access import note_opened
from agent.common.file_access import note_unopened
from agent.common.file_access import noting_unopened
from agent.common.stored_file import MISSING_FILE_MESSAGE
from agent.common.stored_file import UNCHECKED_REASONS
from agent.common.stored_file import StoredFile
from agent.common.stored_file import StoredFileUnavailable
from agent.common.stored_file import ambiguous_name_message
from agent.common.stored_file import locate_stored_file
from agent.common.stored_file import read_stored_file
from agent.common.stored_file import unchecked_message
from agent.common.version_ref import VersionSelector
from agent.drawings import kept_sorting
from agent.drawings import sheet_kinds
from agent.drawings import sheet_reading
from agent.drawings.sheet_calibration import from_records
from agent.drawings.sheet_scale import Calibration
from agent.drawings.sheet_types import Sheet
from agent.drawings.sheet_types import sheet_from_plain
from agent.knowledge.restricted_use import note_collections_read

from ..canvas.calls import Refused
from ..look.register import licence_of
from ..look.resolve import NOT_FOUND
from ..look.resolve import Resolved
from ..look.resolve import resolve_document

TOOL = "drawing_measure"

MAX_PDF_BYTES = 150 * 1024 * 1024
CACHE_SEGMENTS = 3_000_000
CACHE_SHEETS = 12
FIGURE_WEIGHT = 8
BYTES_FILES = 2
READ_TIMEOUT_S = 90
MAX_RENDERED_PDF_BYTES = 40 * 1024 * 1024
PICTURE_SUFFIXES = (".png", ".jpg", ".jpeg", ".webp")
PICTURE_TYPES = frozenset({"image/png", "image/jpeg", "image/jpg", "image/webp"})

_SheetKey = tuple[str, str, int]
_SHEETS: OrderedDict[_SheetKey, Sheet] = OrderedDict()
_BYTES: OrderedDict[tuple[str, str], bytes] = OrderedDict()
_LOCK = threading.Lock()
_READING: dict[_SheetKey, threading.Lock] = {}

NO_ENVELOPE = (
    f"{TOOL} acts for the person in this conversation, and this run carries no signed request context to act "
    "with, so no project file can be read."
)


@dataclass(frozen=True)
class LoadedSheet:
    file_name: str
    page: int
    sheet: Sheet
    collection: str
    document_id: str | None
    version_id: str | None
    calibrations: tuple[Calibration, ...] = ()
    calibrations_unread: int = 0


class SheetUnavailableError(Exception): ...


async def load_sheet(document: str, page: int) -> LoadedSheet | str:
    try:
        resolved = await resolve_document(document)
    except Refused as refused:
        return str(refused)
    if isinstance(resolved, str):
        return resolved
    return await load_resolved_sheet(resolved, page)


async def load_resolved_sheet(resolved: Resolved, page: int) -> LoadedSheet | str:
    if resolved.base_corpus:
        return f"'{resolved.file_name}' is a base-corpus document, not a drawing the office has filed."
    if not resolved.collection:
        return NOT_FOUND.format(name=resolved.file_name)
    licence = await licence_of(resolved)
    if licence is not None and licence.licensed:
        return f"'{resolved.file_name}' is a licensed copy: {TOOL} does not read it. Look at the page instead."
    signed = project_context.get_signed_envelope_from_context()
    if signed is None:
        return NO_ENVELOPE
    headers = signed.headers()
    try:
        located, sheet = await asyncio.wait_for(
            asyncio.to_thread(
                _sheet, resolved.collection, resolved.file_name, page, headers, resolved.document_id, resolved.version
            ),
            READ_TIMEOUT_S,
        )
    except SheetUnavailableError as exc:
        return str(exc)
    except TimeoutError:
        note_unopened(resolved.file_name, "read_failed")
        return f"Page {page} of '{resolved.file_name}' takes too long to read; try again shortly."
    note_collections_read([resolved.collection])
    note_opened(resolved.file_name)
    stored = located.answer.get("calibrations")
    calibrations, unread = from_records(sheet, tuple(stored) if isinstance(stored, list) else ())
    kept_sorting.restore(sheet, located.answer.get("symbolSorting"), sheet_kinds.kept_kinds)
    return LoadedSheet(
        resolved.file_name,
        page,
        sheet,
        resolved.collection,
        located.document_id,
        located.version_id,
        calibrations,
        unread,
    )


def _sheet(
    collection: str,
    file_name: str,
    page: int,
    headers: dict[str, str],
    document_id: str | None = None,
    version: VersionSelector | None = None,
) -> tuple[StoredFile, Sheet]:
    located = _locate(collection, file_name, headers, page, document_id, version)
    key = (located.organization_id, located.file_id, page)
    with _LOCK:
        reading = _READING.setdefault(key, threading.Lock())
    try:
        sheet = _read_once(reading, key, located, file_name)
    finally:
        with _LOCK:
            _READING.pop(key, None)
    return located, sheet


def _read_once(reading: threading.Lock, key: _SheetKey, located: StoredFile, file_name: str) -> Sheet:
    with reading:
        sheet = _cached(key)
        if sheet is None:
            data = _bytes(located, file_name)
            sheet = _read_sheet(data, key[2], file_name)
            _keep_page_render(sheet, data, key[2])
            _remember(key, sheet)
        return sheet


def _keep_page_render(sheet: Sheet, data: bytes, page: int) -> None:
    if len(data) <= MAX_RENDERED_PDF_BYTES:
        sheet.memo[sheet_reading.PAGE_RENDER] = page_render(data, page)


def page_render(data: bytes, page: int) -> Callable[[int], Any]:
    def render(long_side: int) -> Any:
        from knowledge_layer.sheet.page_images import render_page_grey

        return render_page_grey(data, page, long_side)

    return render


def _read_sheet(data: bytes, page: int, file_name: str) -> Sheet:
    from knowledge_layer.sheet.figures import group_figures
    from knowledge_layer.sheet.figures import overstruck_glyphs
    from knowledge_layer.sheet.reader import SheetTooLarge
    from knowledge_layer.sheet.reader import TextTooLarge
    from knowledge_layer.sheet.reader import read_sheet

    try:
        plain = read_sheet(data, page)
    except SheetTooLarge as exc:
        note_unopened(file_name, "too_large")
        raise SheetUnavailableError(
            f"Page {page} of '{file_name}' holds more than {exc.segments:,} line segments, more than one page may: "
            "it is not measured. Ask for the sheet to be plotted with less detail, or read it with look."
        ) from exc
    except ValueError as exc:
        if isinstance(exc, TextTooLarge):
            note_unopened(file_name, "too_large")
        raise SheetUnavailableError(f"'{file_name}': {exc}.") from exc
    except Exception as exc:  # noqa: BLE001 - any reader fault is one sentence to the model
        note_unopened(file_name, "unread")
        raise SheetUnavailableError(f"Page {page} of '{file_name}' could not be read as a PDF page.") from exc
    return sheet_from_plain(plain, group_figures(plain["characters"]), overstruck_glyphs(plain["characters"]))


def _cached(key: _SheetKey) -> Sheet | None:
    with _LOCK:
        if key not in _SHEETS:
            return None
        _SHEETS.move_to_end(key)
        return _SHEETS[key]


def _remember(key: _SheetKey, sheet: Sheet) -> None:
    with _LOCK:
        _SHEETS[key] = sheet
        while len(_SHEETS) > 1 and (len(_SHEETS) > CACHE_SHEETS or _held() > CACHE_SEGMENTS):
            _SHEETS.popitem(last=False)


def _held() -> int:
    return sum(len(kept.segments) + FIGURE_WEIGHT * len(kept.figures) for kept in _SHEETS.values())


def _bytes(located: StoredFile, file_name: str) -> bytes:
    key = (located.organization_id, located.file_id)
    with _LOCK:
        if key in _BYTES:
            _BYTES.move_to_end(key)
            return _BYTES[key]
    data = _read(located, file_name)
    with _LOCK:
        _BYTES[key] = data
        while len(_BYTES) > BYTES_FILES:
            _BYTES.popitem(last=False)
    return data


_REASONS = {
    "refused": "'{name}' is not a file this conversation may read.",
    "unreachable": "The document service could not be reached; try again shortly.",
    "missing": MISSING_FILE_MESSAGE,
    "no_store": "This deployment cannot read stored files (the file service is not configured).",
    "no_organization": "This run names no office, so no stored file can be read.",
    "too_large": "The PDF is larger than 150 MB; ask for the sheet in question as its own file.",
    "read_failed": "The stored PDF could not be read; try again shortly.",
    "ambiguous": ambiguous_name_message("{name}"),
    "no_such_version": "That version of '{name}' does not exist. `document-version-get` with `view: list` lists them.",
    "version_held": "That version of '{name}' has not passed screening, so no model may read it; tell the person.",
    **{reason: unchecked_message("{name}", reason) for reason in UNCHECKED_REASONS},
    "no_pdf_form": (
        f"'{{name}}' has no pages to read: {TOOL} reads a PDF, a picture, an Office file or a DXF drawing as the "
        "pages it shows, and this file is none of them or could not be drawn as pages. For an IFC model use "
        "ifc_measure."
    ),
}


def _locate(
    collection: str,
    file_name: str,
    headers: dict[str, str],
    page: int,
    document_id: str | None = None,
    version: VersionSelector | None = None,
) -> StoredFile:
    try:
        with noting_unopened(file_name):
            return locate_stored_file(
                collection, file_name, headers, document_id=document_id, calibrations_page=page, version=version
            )
    except StoredFileUnavailable as exc:
        raise SheetUnavailableError(_REASONS[exc.reason].format(name=file_name)) from exc


def _is_picture(located: StoredFile, file_name: str) -> bool:
    media = (located.content_type or "").split(";", 1)[0].strip().lower()
    if media and media != "application/octet-stream":
        return media in PICTURE_TYPES
    return file_name.lower().endswith(PICTURE_SUFFIXES)


def _read(located: StoredFile, file_name: str) -> bytes:
    form = "original" if _is_picture(located, file_name) else "pdf"
    try:
        with noting_unopened(file_name):
            return as_page(read_stored_file(located, MAX_PDF_BYTES, form=form, timeout=READ_TIMEOUT_S))
    except StoredFileUnavailable as exc:
        raise SheetUnavailableError(_REASONS[exc.reason].format(name=file_name)) from exc


def as_page(data: bytes) -> bytes:
    if b"%PDF" in data[:1024]:
        return data
    from PIL import Image
    from PIL import ImageOps

    try:
        with Image.open(io.BytesIO(data)) as opened:
            upright = ImageOps.exif_transpose(opened).convert("RGB")
    except (OSError, ValueError) as exc:
        raise SheetUnavailableError("The stored file is neither a PDF nor a picture.") from exc
    page = io.BytesIO()
    upright.save(page, format="PDF", resolution=72.0)
    return page.getvalue()


def clear_cache() -> None:
    with _LOCK:
        _SHEETS.clear()
        _BYTES.clear()
        _READING.clear()
