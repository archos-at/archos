import asyncio
import base64
import io
import logging
import os
from collections.abc import Awaitable
from collections.abc import Callable
from dataclasses import dataclass
from dataclasses import replace
from functools import partial

from agent.common import bff_http
from agent.common import file_service
from agent.common.files_contract import PageWords
from agent.common.image_view_budget import MAX_CONTACT_SHEETS_PER_TURN
from agent.common.image_view_budget import MAX_IMAGE_VIEWS_PER_TURN
from agent.common.image_view_budget import MAX_OVERVIEW_VIEWS_PER_TURN
from agent.common.image_view_budget import ViewKind
from agent.common.image_view_budget import get_image_view_budget
from agent.common.image_view_budget import note_region_viewed
from agent.common.image_view_budget import remaining_views_text
from agent.common.image_view_budget import try_consume_image_view
from agent.common.source_kinds import office_shelf_organization_id
from agent.common.source_records import SourceVersion
from agent.common.stored_file import VERSION_REFUSALS
from agent.common.stored_file import AmbiguousDocumentName
from agent.common.stored_file import StoredFile
from agent.common.stored_file import StoredFileUnavailable
from agent.common.stored_file import ambiguous_name_message
from agent.common.stored_file import locate_stored_file
from agent.common.stored_file import read_stored_file
from agent.common.stored_file import version_refusal_message
from agent.common.version_ref import VersionSelector
from agent.knowledge.restricted_use import note_collections_read

from .contact_sheet import ContactSheet
from .contact_sheet import render_pdf_contact_sheet
from .sheet.crop_text import CropText
from .sheet.crop_text import printed_text
from .view_regions import Region
from .view_regions import parse_region
from .view_rendering import _crop_image_region
from .view_rendering import _normalize_image_to_jpeg
from .view_rendering import render_pdf_page

logger = logging.getLogger(__name__)

_MAX_DIM_ENV = "PAGE_RENDER_MAX_DIM"
_DEFAULT_MAX_DIM = 2048

_VIEW_IMAGES_ENABLED_ENV = "VIEW_IMAGES_ENABLED"

_IMAGE_EXTENSIONS = {".png", ".jpg", ".jpeg", ".gif", ".webp", ".bmp", ".tif", ".tiff"}

MAX_STORED_BYTES = 150 * 1024 * 1024


def default_max_dim() -> int:
    try:
        value = int(os.environ.get(_MAX_DIM_ENV, str(_DEFAULT_MAX_DIM)).strip())
    except ValueError:
        return _DEFAULT_MAX_DIM
    return value if value > 0 else _DEFAULT_MAX_DIM


def _is_enabled() -> bool:
    flag = os.environ.get(_VIEW_IMAGES_ENABLED_ENV, "true").strip().lower()
    return flag not in {"0", "false", "no", "off"}


def _corpus_file(file_name: str) -> StoredFile | None:
    try:
        from agent import corpus_store
        from agent.common.knowledge_context import corpus_countries

        if not corpus_store.released_to(file_name, corpus_countries() or ()):
            return None
        row = corpus_store.get_file(file_name)
    except Exception:  # noqa: BLE001 - fail-open contract
        logger.warning("look: base-corpus lookup failed for %s", file_name, exc_info=True)
        return None
    return row.stored if row is not None else None


async def locate(
    collection: str,
    file_name: str,
    organization_id: str | None = None,
    *,
    document_id: str | None = None,
    version: VersionSelector | None = None,
    strict: bool = False,
) -> StoredFile | None:
    """`strict` raises a refusal instead of answering None, so a reader never mistakes "refused" for "not stored"."""
    if not bff_http.internal_token():
        if strict:
            raise StoredFileUnavailable("no_store")
        return None
    organization_id = organization_id or office_shelf_organization_id(collection)
    try:
        return await asyncio.to_thread(
            locate_stored_file,
            collection,
            file_name,
            _envelope_headers(),
            document_id=document_id,
            organization_id=organization_id,
            version=version,
        )
    except StoredFileUnavailable as unavailable:
        if unavailable.reason == "ambiguous":
            raise AmbiguousDocumentName(file_name) from None
        logger.warning("look: no stored file for %s/%s (%s)", collection, file_name, unavailable.reason)
        if strict or unavailable.reason in VERSION_REFUSALS:
            raise
        return None


def _envelope_headers() -> dict[str, str]:
    try:
        from agent.project_context import REQUEST_CONTEXT_ENVELOPE_HEADER
        from agent.project_context import REQUEST_CONTEXT_ENVELOPE_SIG_HEADER
        from agent.project_context import get_request_envelope_from_context

        header, signature = get_request_envelope_from_context()
    except Exception:  # noqa: BLE001 - no envelope is a legitimate state off a chat turn
        logger.debug("look: no request envelope to echo", exc_info=True)
        return {}
    if not header or not signature:
        return {}
    return {REQUEST_CONTEXT_ENVELOPE_HEADER: header, REQUEST_CONTEXT_ENVELOPE_SIG_HEADER: signature}


def _may_read(collection: str) -> bool:
    from agent.knowledge.restricted_collections import is_restricted_collection
    from agent.knowledge.restricted_use import current_restricted_use
    from agent.knowledge.scoping import get_collection_scope_from_context

    try:
        scope = get_collection_scope_from_context()
    except Exception:  # noqa: BLE001 - an unreadable scope reads nothing
        logger.warning("look: the turn's scope could not be read", exc_info=True)
        return False
    if is_restricted_collection(collection):
        use = current_restricted_use()
        return use is not None and use.allows(collection) and scope is not None and collection in scope
    return scope is None or collection in scope


def _out_of_scope(file_name: str) -> str:
    return (
        f"[look] Cannot show '{file_name}': it is not in a collection this turn may read. "
        "Name a document from the inventory or a hit of this turn."
    )


def page_size(jpeg: bytes) -> tuple[int, int]:
    from PIL import Image

    with Image.open(io.BytesIO(jpeg)) as image:
        return image.size


def _is_standalone_image(file_name: str) -> bool:
    idx = file_name.rfind(".")
    return idx > 0 and file_name[idx:].lower() in _IMAGE_EXTENSIONS


@dataclass(frozen=True)
class ViewLimits:
    max_dim: int = _DEFAULT_MAX_DIM
    timeout: float = 30.0


@dataclass(frozen=True)
class View:
    text: str
    jpeg: bytes
    width: int
    height: int
    region: Region | None = None
    version_id: str | None = None
    printed: CropText | None = None
    what: str = ""
    version: SourceVersion | None = None

    def with_text(self, text: str) -> View:
        return replace(self, text=text)

    def blocks(self) -> list[dict]:
        image_b64 = base64.b64encode(self.jpeg).decode("ascii")
        return [
            {"type": "text", "text": self.text},
            {"type": "image_url", "image_url": {"url": f"data:image/jpeg;base64,{image_b64}"}},
        ]


def _region_text(what: str, region: Region, width: int, height: int, widened: bool) -> str:
    x, y, w, h = region
    grown = " The box was smaller than about 8 mm and was widened about its centre." if widened else ""
    return (
        f"Region [x={x:.3f}, y={y:.3f}, w={w:.3f}, h={h:.3f}] (shares of the page, origin top left) of {what} "
        f"({width}x{height}px). Only what lies inside this box is shown; to see past it, look at a larger "
        f"box.{grown}"
    )


async def turn_sees() -> bool | None:
    try:
        from agent.common.model_vision import turn_model_accepts_images

        return await asyncio.to_thread(turn_model_accepts_images)
    except Exception:  # noqa: BLE001 - unknown means the image is sent, as before the check
        logger.debug("look: the model's image input could not be determined", exc_info=True)
        return None


def _blind_sentence(tool: str) -> str:
    return (
        f"[{tool}] The model this office answers with takes no images, so the page cannot be shown to it. "
        "Say plainly that you cannot see the page or the box, answer only from text you have, and do not guess "
        "what the drawing shows."
    )


async def _off_loop(timeout: float, fn, *args):  # noqa: ANN001, ANN202 - a thin wait_for(to_thread(...))
    return await asyncio.wait_for(asyncio.to_thread(fn, *args), timeout=timeout)


async def _read(stored: StoredFile, timeout: float, what: str) -> bytes | None:
    try:
        return await _off_loop(timeout, partial(read_stored_file, stored, MAX_STORED_BYTES, timeout=timeout))
    except Exception as e:  # noqa: BLE001 - fail-open contract
        logger.warning("look: the file service gave no bytes of %s: %s", what, e)
        return None


async def _raster_view(
    image_bytes: bytes, region: Region | None, limits: ViewLimits, describe: str, what: str, tool: str
) -> View | str:
    try:
        if region is None:
            jpeg_bytes, width, height = await _off_loop(
                limits.timeout, _normalize_image_to_jpeg, image_bytes, limits.max_dim
            )
        else:
            jpeg_bytes, width, height, widened = await _off_loop(
                limits.timeout, _crop_image_region, image_bytes, region, limits.max_dim
            )
    except Exception as e:  # noqa: BLE001 - fail-open contract
        logger.warning("look: image decode failed for %s: %s", what, e)
        return f"[{tool}] Could not decode {what}: {e}"
    if region is None:
        return View(describe.format(size=f"{width}x{height}px"), jpeg_bytes, width, height)
    note_region_viewed()
    return View(_region_text(what, region, width, height, widened), jpeg_bytes, width, height, region, what=what)


def _page_text(file_name: str, page_number: int, origin: str, width: int, height: int) -> str:
    return (
        f"Rendered page {page_number} of '{file_name}'{origin} ({width}x{height}px). "
        "This is the actual page the retrieved chunk describes — inspect it "
        "for plans, drawings, scale, dimensions and relationships."
    )


async def _page_picture(
    stored: StoredFile, page_number: int, limits: ViewLimits, region: Region | None = None
) -> tuple[bytes, int, int]:
    picture = partial(
        file_service.page_picture,
        stored.organization_id,
        stored.file_id,
        page_number,
        long_side=limits.max_dim,
        timeout=limits.timeout,
        region=region,
    )
    jpeg = await _off_loop(limits.timeout, picture)
    width, height = page_size(jpeg)
    return jpeg, width, height


async def _page_words(
    stored: StoredFile, page_number: int, limits: ViewLimits, region: Region | None
) -> PageWords | None:
    words = partial(
        file_service.page_words,
        stored.organization_id,
        stored.file_id,
        page_number,
        timeout=limits.timeout,
        region=region,
    )
    try:
        return await _off_loop(limits.timeout, words)
    except Exception as e:  # noqa: BLE001 - a look still shows its image when the text layer cannot be read
        logger.warning("look: no printed text of page %d: %s", page_number, e)
        return None


async def _located(
    collection: str, file_name: str, document_id: str | None, version: VersionSelector | None, tool: str
) -> StoredFile | str | None:
    try:
        return await locate(collection, file_name, document_id=document_id, version=version)
    except StoredFileUnavailable as refused:
        return f"[{tool}] {version_refusal_message(file_name, version, refused.reason)}"


async def _uploaded_image(
    file_name: str,
    collection: str,
    region: Region | None,
    limits: ViewLimits,
    tool: str,
    document_id: str | None,
    version: VersionSelector | None = None,
) -> View | str:
    if not collection:
        return (
            f"[{tool}] '{file_name}' is an uploaded image, and it was found in none of this "
            "turn's collections. Name it exactly as the inventory or a hit lists it."
        )
    stored = await _located(collection, file_name, document_id, version, tool)
    if isinstance(stored, str):
        return stored
    if stored is None:
        return (
            f"[{tool}] Could not locate the stored file for '{file_name}' "
            "(not in the document index, or the document service is unreachable)."
        )
    image_bytes = await _read(stored, limits.timeout, file_name)
    if image_bytes is None:
        return f"[{tool}] Could not fetch the stored bytes for '{file_name}' from the file service."
    note_collections_read([collection])
    describe = (
        f"Uploaded image '{file_name}' from collection '{collection}' "
        "({size}). This is the actual image the retrieved chunk "
        "describes — inspect it for plans, drawings, scale and relationships."
    )
    result = await _raster_view(image_bytes, region, limits, describe, f"the image '{file_name}'", tool)
    if not isinstance(result, View):
        return result
    return replace(result, version_id=stored.version_id, version=SourceVersion.of(stored.served))


async def _page(
    stored: StoredFile,
    page_number: int,
    region: Region | None,
    limits: ViewLimits,
    file_name: str,
    origin: str,
    tool: str,
    text_region: Region | None = None,
) -> View | str:
    pictured, read = await asyncio.gather(
        _page_picture(stored, page_number, limits, region),
        _page_words(stored, page_number, limits, text_region or region),
        return_exceptions=True,
    )
    if isinstance(pictured, BaseException):
        logger.warning("look: no picture of %s page %d: %s", file_name, page_number, pictured)
        if isinstance(pictured, file_service.FileServiceRefusedError) and pictured.no_such_file:
            return f"[{tool}] '{file_name}' has no page {page_number} to show."
        return (
            f"[{tool}] Could not fetch the picture of page {page_number} of '{file_name}' from the file "
            "service; try again shortly."
        )
    jpeg, width, height = pictured
    words = read if isinstance(read, PageWords) else None
    printed = printed_text(words, boxed=region is not None) if words is not None else None
    if region is None:
        return View(_page_text(file_name, page_number, origin, width, height), jpeg, width, height, printed=printed)
    note_region_viewed()
    widened = words is not None and words.widened
    what = f"page {page_number} of '{file_name}'{origin}"
    text = _region_text(what, region, width, height, widened)
    return View(text, jpeg, width, height, region, printed=printed, what=what)


async def _stored_page(
    file_name: str,
    page_number: int,
    collection: str,
    region: Region | None,
    limits: ViewLimits,
    tool: str,
    document_id: str | None,
    text_region: Region | None = None,
    version: VersionSelector | None = None,
) -> View | str:
    if not collection:
        return (
            f"[{tool}] Could not find the source PDF for '{file_name}': it is neither a "
            "base-corpus document nor in one of this turn's collections. Name it exactly as "
            "the inventory or a hit lists it."
        )
    stored = await _located(collection, file_name, document_id, version, tool)
    if isinstance(stored, str):
        return stored
    if stored is None:
        return (
            f"[{tool}] Could not locate the stored file for '{file_name}' "
            "(not in the document index, or the document service is unreachable)."
        )
    origin = f" from collection '{collection}'"
    result = await _page(stored, page_number, region, limits, file_name, origin, tool, text_region)
    if isinstance(result, View):
        note_collections_read([collection])
        return replace(result, version_id=stored.version_id, version=SourceVersion.of(stored.served))
    return result


def _spent(tool: str, kind: ViewKind) -> str:
    budget = get_image_view_budget()
    if kind == "contact_sheet" and budget is not None and budget.remaining > 0:
        return (
            f"[{tool}] Contact-sheet cap reached: at most {MAX_CONTACT_SHEETS_PER_TURN} contact sheets per turn. "
            f"Look at the pages you changed one by one instead; {budget.remaining_text()}"
        )
    if budget is not None and budget.remaining > 0:
        return (
            f"[{tool}] Whole-page cap reached: at most {MAX_OVERVIEW_VIEWS_PER_TURN} whole pages per turn. "
            f"Look at a region instead (region=[x, y, w, h]); {budget.remaining_text()}"
        )
    return (
        f"[{tool}] Look cap reached: at most {MAX_IMAGE_VIEWS_PER_TURN} looks per turn. "
        "Answer from the text and the images already seen."
    )


async def _gate(
    collection: str, file_name: str, region: object, tool: str, *, kind: ViewKind, counted: bool = True
) -> tuple[Region | None, str | None]:
    if not _is_enabled():
        return None, f"[{tool}] Image viewing is disabled ({_VIEW_IMAGES_ENABLED_ENV} is off)."
    try:
        parsed = parse_region(region) if region is not None else None
    except ValueError as exc:
        return None, f"[{tool}] Invalid region {region!r}: {exc}."
    if collection and not _may_read(collection):
        return None, _out_of_scope(file_name)
    if counted and not try_consume_image_view(kind):
        return None, _spent(tool, kind)
    try:
        from knowledge_layer.vision_credentials import vlm_configured

        if not vlm_configured():
            return None, (
                f"[{tool}] Image viewing is unavailable: no vision-model "
                "API key is configured, so no model in this deployment can consume images."
            )
    except Exception:  # noqa: BLE001 - capability must never block the tool
        return None, f"[{tool}] Image viewing is unavailable: vision capability could not be determined."
    return parsed, None


async def render_view(
    file_name: str,
    page_number: int = 1,
    collection: str = "",
    region: object = None,
    *,
    limits: ViewLimits | None = None,
    tool: str = "look",
    document_id: str | None = None,
    text_region: Region | None = None,
    counted: bool = True,
    version: VersionSelector | None = None,
) -> View | str:
    limits = limits or ViewLimits()
    collection = (collection or "").strip()
    kind: ViewKind = "overview" if region is None else "region"
    parsed, refusal = await _gate(collection, file_name, region, tool, kind=kind, counted=counted)
    if refusal is not None:
        return refusal
    if page_number < 1:
        return f"[{tool}] Invalid page number {page_number}: pages are 1-based."
    try:
        viewed = await _view(
            file_name, page_number, collection, parsed, limits, tool, document_id, text_region, version
        )
    except AmbiguousDocumentName:
        return f"[{tool}] {ambiguous_name_message(file_name)}"
    return _with_remaining(viewed)


async def render_loaded_view(
    what: str,
    page_number: int = 1,
    region: object = None,
    *,
    load: Callable[[], Awaitable[bytes | str]],
    picture: bool,
    limits: ViewLimits | None = None,
    tool: str = "look",
    contact_sheet: bool = False,
) -> View | str:
    limits = limits or ViewLimits()
    if page_number < 1:
        return f"[{tool}] Invalid page number {page_number}: pages are 1-based."
    if picture and page_number != 1:
        return f"[{tool}] {_capital(what)} is one image; it has no page {page_number}."
    if picture and contact_sheet:
        return f"[{tool}] {_capital(what)} is one image, not pages to tile: look at it without `contact_sheet`."
    if contact_sheet and region is not None:
        return f"[{tool}] A contact sheet shows whole pages: drop `region`, or look at one page with it."
    kind: ViewKind = "contact_sheet" if contact_sheet else "overview" if region is None else "region"
    parsed, refusal = await _gate("", what, region, tool, kind=kind)
    if refusal is not None:
        return refusal
    loaded = await load()
    if isinstance(loaded, str):
        return loaded
    if contact_sheet:
        viewed = await _sheet_view(loaded, page_number, limits, what, tool)
    elif picture:
        describe = _capital(what).replace("{", "{{").replace("}", "}}") + " ({size})."
        viewed = await _raster_view(loaded, parsed, limits, describe, what, tool)
    else:
        viewed = await _pdf_view(loaded, page_number, parsed, limits, what, tool)
    return _with_remaining(viewed)


def _capital(what: str) -> str:
    return what[:1].upper() + what[1:]


async def _pdf_view(
    pdf: bytes, page_number: int, region: Region | None, limits: ViewLimits, what: str, tool: str
) -> View | str:
    try:
        drawn = await _off_loop(limits.timeout, render_pdf_page, pdf, page_number, region, limits.max_dim)
    except Exception as e:  # noqa: BLE001 - fail-open contract
        logger.warning("look: page %d of %s could not be drawn: %s", page_number, what, e)
        return f"[{tool}] Could not draw page {page_number} of {what}: {type(e).__name__}."
    if isinstance(drawn, int):
        return f"[{tool}] {_capital(what)} has no page {page_number}; it has {drawn}."
    jpeg, width, height, pages = drawn
    if region is None:
        return View(f"Page {page_number} of {pages} of {what} ({width}x{height}px).", jpeg, width, height)
    note_region_viewed()
    shown = f"page {page_number} of {pages} of {what}"
    return View(_region_text(shown, region, width, height, False), jpeg, width, height, region, what=shown)


async def _sheet_view(pdf: bytes, first: int, limits: ViewLimits, what: str, tool: str) -> View | str:
    try:
        drawn = await _off_loop(limits.timeout, render_pdf_contact_sheet, pdf, first, limits.max_dim)
    except Exception as e:  # noqa: BLE001 - fail-open contract
        logger.warning("look: no contact sheet of %s from page %d: %s", what, first, e)
        return f"[{tool}] Could not draw a contact sheet of {what}: {type(e).__name__}."
    if isinstance(drawn, int):
        return f"[{tool}] {_capital(what)} has no page {first}; it has {drawn}."
    return View(_sheet_text(drawn, what), drawn.jpeg, drawn.width, drawn.height)


def _sheet_text(sheet: ContactSheet, what: str) -> str:
    rest = (
        f" Pages {sheet.last + 1} to {sheet.pages} are not on it: take the next sheet with `page={sheet.last + 1}`."
        if sheet.last < sheet.pages
        else ""
    )
    return (
        f"Contact sheet of pages {sheet.first} to {sheet.last} of {sheet.pages} of {what} "
        f"({sheet.width}x{sheet.height}px): {sheet.columns} to a row, each about {sheet.tile_width}px wide, "
        f"its number above it, on grey so every page's edge shows. Small print may not be legible at this size: "
        f"look at one page, or a `region` of it, where something seems off.{rest}"
    )


async def view_image(
    file_name: str,
    page_number: int = 1,
    collection: str = "",
    region: object = None,
    *,
    limits: ViewLimits | None = None,
    tool: str = "look",
) -> list[dict] | str:
    if await turn_sees() is False:
        return _blind_sentence(tool)
    result = await render_view(file_name, page_number, collection, region, limits=limits, tool=tool)
    return result.blocks() if isinstance(result, View) else result


def _with_remaining(result: View | str) -> View | str:
    left = remaining_views_text()
    if not left or not isinstance(result, View):
        return result
    return result.with_text(f"{result.text} {left}")


async def _view(
    file_name: str,
    page_number: int,
    collection: str,
    parsed: Region | None,
    limits: ViewLimits,
    tool: str,
    document_id: str | None,
    text_region: Region | None = None,
    version: VersionSelector | None = None,
) -> View | str:
    if _is_standalone_image(file_name):
        return await _uploaded_image(file_name, collection, parsed, limits, tool, document_id, version)
    corpus_file = None if document_id or version else await asyncio.to_thread(_corpus_file, file_name)
    if corpus_file is not None:
        return await _page(corpus_file, page_number, parsed, limits, file_name, "", tool, text_region)
    return await _stored_page(
        file_name, page_number, collection, parsed, limits, tool, document_id, text_region, version
    )
