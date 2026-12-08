import asyncio
import base64
import io
import logging
import os
from dataclasses import dataclass
from dataclasses import replace
from functools import partial

from agent.common import bff_http
from agent.common import file_service
from agent.common.image_view_budget import MAX_IMAGE_VIEWS_PER_TURN
from agent.common.image_view_budget import MAX_OVERVIEW_VIEWS_PER_TURN
from agent.common.image_view_budget import get_image_view_budget
from agent.common.image_view_budget import note_region_viewed
from agent.common.image_view_budget import remaining_views_text
from agent.common.image_view_budget import try_consume_image_view
from agent.common.source_kinds import office_shelf_organization_id
from agent.common.stored_file import AmbiguousDocumentName
from agent.common.stored_file import StoredFile
from agent.common.stored_file import StoredFileUnavailable
from agent.common.stored_file import ambiguous_name_message
from agent.common.stored_file import locate_stored_file
from agent.common.stored_file import read_stored_file
from agent.knowledge.restricted_use import note_collections_read

from .sheet.crop_text import CropText
from .sheet.crop_text import look_text
from .view_regions import Region
from .view_regions import parse_region
from .view_rendering import _crop_image_region
from .view_rendering import _normalize_image_to_jpeg
from .view_rendering import _render_page
from .view_rendering import _render_pdf_region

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


def _find_pdf(file_name: str) -> str | None:
    try:
        from agent import corpus_store
        from agent.common.knowledge_context import corpus_countries

        if not corpus_store.released_to(file_name, corpus_countries() or ()):
            return None
        cached = corpus_store.ensure_local(file_name)
    except Exception:  # noqa: BLE001 - fail-open contract
        logger.warning("look: base-corpus lookup failed for %s", file_name, exc_info=True)
        return None
    return str(cached) if cached is not None else None


async def locate(
    collection: str,
    file_name: str,
    organization_id: str | None = None,
    *,
    document_id: str | None = None,
) -> StoredFile | None:
    if not bff_http.internal_token():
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
        )
    except StoredFileUnavailable as unavailable:
        if unavailable.reason == "ambiguous":
            raise AmbiguousDocumentName(file_name) from None
        logger.warning("look: no stored file for %s/%s (%s)", collection, file_name, unavailable.reason)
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
        f"({width}x{height}px). Only what lies inside this box is shown: answer about it, and say when "
        f"something you need lies outside it.{grown}"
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


async def _read(stored: StoredFile, timeout: float, what: str, form: file_service.Form = "original") -> bytes | None:
    try:
        read = partial(read_stored_file, stored, MAX_STORED_BYTES, form=form, timeout=timeout)
        return await _off_loop(timeout, read)
    except Exception as e:  # noqa: BLE001 - fail-open contract
        logger.warning("look: the file service gave no %s form of %s: %s", form, what, e)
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
    return View(_region_text(what, region, width, height, widened), jpeg_bytes, width, height, region)


def _page_text(file_name: str, page_number: int, origin: str, width: int, height: int) -> str:
    return (
        f"Rendered page {page_number} of '{file_name}'{origin} ({width}x{height}px). "
        "This is the actual page the retrieved chunk describes — inspect it "
        "for plans, drawings, scale, dimensions and relationships."
    )


async def _pdf_view(
    source: str | bytes,
    page_number: int,
    region: Region | None,
    limits: ViewLimits,
    file_name: str,
    origin: str,
    tool: str,
) -> View | str:
    try:
        if region is None:
            jpeg_bytes, width, height = await _off_loop(
                limits.timeout, _render_page, source, page_number, limits.max_dim
            )
        else:
            jpeg_bytes, width, height, widened = await _off_loop(
                limits.timeout, _render_pdf_region, source, page_number, region, limits.max_dim
            )
    except Exception as e:  # noqa: BLE001 - fail-open contract
        logger.warning("look: render failed for %s page %d: %s", file_name, page_number, e)
        return f"[{tool}] Could not render page {page_number} of '{file_name}': {e}"
    if region is not None:
        note_region_viewed()
        text = _region_text(f"page {page_number} of '{file_name}'{origin}", region, width, height, widened)
    else:
        text = _page_text(file_name, page_number, origin, width, height)
    printed = await look_text(source, page_number, region, limits.timeout)
    return View(text, jpeg_bytes, width, height, region, printed=printed)


async def _page_picture(stored: StoredFile, page_number: int, limits: ViewLimits) -> tuple[bytes, int, int]:
    picture = partial(
        file_service.page_picture,
        stored.organization_id,
        stored.file_id,
        page_number,
        long_side=limits.max_dim,
        timeout=limits.timeout,
    )
    jpeg = await _off_loop(limits.timeout, picture)
    width, height = page_size(jpeg)
    return jpeg, width, height


async def _printed(stored: StoredFile, page_number: int, limits: ViewLimits, file_name: str) -> CropText | None:
    pdf = await _read(stored, limits.timeout, file_name, "pdf")
    return await look_text(pdf, page_number, None, limits.timeout) if pdf is not None else None


async def _whole_page(
    stored: StoredFile, page_number: int, limits: ViewLimits, file_name: str, origin: str, tool: str
) -> View | str:
    pictured, printed = await asyncio.gather(
        _page_picture(stored, page_number, limits),
        _printed(stored, page_number, limits, file_name),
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
    text = _page_text(file_name, page_number, origin, width, height)
    return View(text, jpeg, width, height, printed=printed if isinstance(printed, CropText) else None)


async def _uploaded_image(
    file_name: str, collection: str, region: Region | None, limits: ViewLimits, tool: str, document_id: str | None
) -> View | str:
    if not collection:
        return (
            f"[{tool}] '{file_name}' is an uploaded image, and it was found in none of this "
            "turn's collections. Name it exactly as the inventory or a hit lists it."
        )
    stored = await locate(collection, file_name, document_id=document_id)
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
    return replace(result, version_id=stored.version_id) if isinstance(result, View) else result


async def _stored_page(
    file_name: str,
    page_number: int,
    collection: str,
    region: Region | None,
    limits: ViewLimits,
    tool: str,
    document_id: str | None,
) -> View | str:
    if not collection:
        return (
            f"[{tool}] Could not find the source PDF for '{file_name}': it is neither a "
            "base-corpus document nor in one of this turn's collections. Name it exactly as "
            "the inventory or a hit lists it."
        )
    stored = await locate(collection, file_name, document_id=document_id)
    if stored is None:
        return (
            f"[{tool}] Could not locate the stored file for '{file_name}' "
            "(not in the document index, or the document service is unreachable)."
        )
    origin = f" from collection '{collection}'"
    if region is None:
        result = await _whole_page(stored, page_number, limits, file_name, origin, tool)
    else:
        pdf = await _read(stored, limits.timeout, file_name, "pdf")
        if pdf is None:
            return f"[{tool}] Could not fetch '{file_name}' as a PDF from the file service."
        result = await _pdf_view(pdf, page_number, region, limits, file_name, origin, tool)
    if isinstance(result, View):
        note_collections_read([collection])
        return replace(result, version_id=stored.version_id)
    return result


def _spent(tool: str) -> str:
    budget = get_image_view_budget()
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
    collection: str, file_name: str, region: object, tool: str, *, overview: bool
) -> tuple[Region | None, str | None]:
    if not _is_enabled():
        return None, f"[{tool}] Image viewing is disabled ({_VIEW_IMAGES_ENABLED_ENV} is off)."
    try:
        parsed = parse_region(region) if region is not None else None
    except ValueError as exc:
        return None, f"[{tool}] Invalid region {region!r}: {exc}."
    if collection and not _may_read(collection):
        return None, _out_of_scope(file_name)
    if not try_consume_image_view("overview" if overview else "region"):
        return None, _spent(tool)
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
) -> View | str:
    limits = limits or ViewLimits()
    collection = (collection or "").strip()
    parsed, refusal = await _gate(collection, file_name, region, tool, overview=region is None)
    if refusal is not None:
        return refusal
    if page_number < 1:
        return f"[{tool}] Invalid page number {page_number}: pages are 1-based."
    try:
        viewed = await _view(file_name, page_number, collection, parsed, limits, tool, document_id)
    except AmbiguousDocumentName:
        return f"[{tool}] {ambiguous_name_message(file_name)}"
    return _with_remaining(viewed)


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
) -> View | str:
    if _is_standalone_image(file_name):
        return await _uploaded_image(file_name, collection, parsed, limits, tool, document_id)
    pdf_path = None if document_id else await asyncio.to_thread(_find_pdf, file_name)
    if pdf_path is not None:
        return await _pdf_view(pdf_path, page_number, parsed, limits, file_name, "", tool)
    return await _stored_page(file_name, page_number, collection, parsed, limits, tool, document_id)
