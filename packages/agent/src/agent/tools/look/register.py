from __future__ import annotations

import asyncio
import logging
from dataclasses import replace
from functools import partial
from typing import Annotated
from typing import Any

from pydantic import Field

from agent.common.action_rows import ActionRow
from agent.common.image_view_budget import MAX_CONTACT_SHEETS_PER_TURN
from agent.common.image_view_budget import MAX_IMAGE_VIEWS_PER_TURN
from agent.common.image_view_budget import MAX_OVERVIEW_VIEWS_PER_TURN
from agent.common.image_view_budget import PAGES_PER_CONTACT_SHEET
from agent.observability.retrieval_trace import emit_step_span
from nat.plugin_api import Builder
from nat.plugin_api import FunctionBaseConfig
from nat.plugin_api import FunctionInfo
from nat.plugin_api import register_function

from ..canvas.calls import Refused
from ..canvas.presence import current_canvas_presence
from ..canvas.presence import show_reading
from ..named_document import announced_name
from ..named_document import names_draft
from .cards import looked_document
from .cards import note_look
from .draft import draft_view
from .draft import run_file_view
from .page import draw_page
from .place import PlaceFacts
from .place import document_licence
from .place import place_facts
from .place import render_place
from .place_look import context_of
from .resolve import Resolved
from .resolve import resolve_document

logger = logging.getLogger(__name__)

TOOL = "look"


def _default_max_dim() -> int:
    from knowledge_layer.view_image import default_max_dim

    return default_max_dim()


NOT_A_DRAFT_SHEET = (
    "A contact sheet is drawn of a draft of this chat (`/drafts/…`) or of a file a script-run returned (`run_file`) "
    "only. Look at the pages of this document one by one."
)

DESCRIPTION = (
    "Shows you a page of a document as an image; with `region=[x, y, w, h]` that box, sharper, outlined in blue "
    "in its lightened surroundings, so what it cuts is seen whole. "
    "`document`: the file name from the inventory or a hit's citation, a document id, or a draft's path "
    "(`/drafts/…`), `@v3` added for a version; empty means the document "
    "open on the canvas, then this chat's document. `page` starts at 1. "
    "A page people write here (a `.md` file) is shown as they see it, as it stands now: icon, pictures, columns, "
    "tables, tick boxes; its formulas and diagrams stand as their source. "
    "`run_file`: instead of `document`, the `stagedFileId` of a file a script-run returned (a PDF, Word, Excel, "
    "PowerPoint, PNG or JPEG), while its link lives. "
    f"`contact_sheet=true` tiles up to {PAGES_PER_CONTACT_SHEET} pages of a draft or a run's file from `page` on into "
    "one numbered image, for one look. Look at a file you made before you present it: page 1, or every slide of a "
    "deck on a contact sheet, closer where one seems off, and again after the fix. "
    "`region` is shares of the page as shown: 0 to 1, origin top left, never pixels; a hit's `region` "
    "gives its place. "
    "Where something lies on a drawing is read off the image, not off the text. "
    "`question` (optional): a second reader, the office's vision model, answers it from the same crop in "
    "lines starting `Gelesen:`, a reading, never a measurement, and costs no look. A look at a document is "
    "headed by its id `[S…]`, which the answer cites. When a look finds nothing, say so in the prose: an absence "
    f"is no card. At most {MAX_IMAGE_VIEWS_PER_TURN} looks per turn, at most "
    f"{MAX_OVERVIEW_VIEWS_PER_TURN} of them whole pages and {MAX_CONTACT_SHEETS_PER_TURN} contact sheets; every "
    "result says how many are left. Fails open with a sentence saying why."
)


_LookedAt = Annotated[
    str, Field(description="Id, file name (not the title) or a draft's path; empty: what is open on the canvas.")
]
_LookedRegion = Annotated[
    list[float] | None,
    Field(description="[x, y, w, h] in shares of the page, 0 to 1 from the top left; omitted, the whole page."),
]
_LookQuestion = Annotated[str, Field(description="A second reader answers it from the same image.")]
_LookAsContactSheet = Annotated[
    bool, Field(description=f"Up to {PAGES_PER_CONTACT_SHEET} pages of a draft or a run's file in one image.")
]
_LookedRunFile = Annotated[str, Field(description="Instead of `document`: the `stagedFileId` a run returned.")]
_LookedRunFileName = Annotated[str, Field(description="Set by the workspace: what `run_file` is called.")]


class LookToolConfig(FunctionBaseConfig, name="look"):
    max_dim: int = Field(
        default_factory=_default_max_dim,
        description="Long edge (px) of what `look` renders; higher is sharper, larger payloads.",
    )
    timeout: float = Field(default=30.0, description="Render timeout of `look`, in seconds.")


def _may_glow(resolved: Resolved) -> bool:
    return resolved.target is not None and resolved.signed is not None and current_canvas_presence() is not None


def _observe(
    document: str, page: int, region: Any, result: Any, resolved: Any, *, asked: bool = False, sheet: bool = False
) -> None:
    emit_step_span(
        TOOL,
        {
            "page": page,
            "region": region is not None,
            "named": bool((document or "").strip()),
            "question": asked,
            "draft": names_draft(document),
            "contact_sheet": sheet,
        },
        {
            "viewed": isinstance(result, list),
            "workspace": isinstance(resolved, Resolved) and resolved.target is not None,
        },
    )


async def licence_of(resolved: Any) -> Any:
    from agent.common.licensed_text import LICENSED
    from agent.common.licensed_text import LicenceTerms
    from agent.common.source_kinds import Shelf
    from agent.common.source_kinds import legacy_shelf_for_collection_name

    collection = (getattr(resolved, "collection", "") or "").strip()
    unknown = LicenceTerms(licence_class=LICENSED)
    if not collection:
        return None if getattr(resolved, "target", None) is None else unknown
    office = legacy_shelf_for_collection_name(collection) == Shelf.OFFICE_SHELF
    return await asyncio.to_thread(
        document_licence,
        collection,
        resolved.file_name,
        unknown if office else None,
        document_id=getattr(resolved, "document_id", None),
    )


def refuse_unattested_look(licence: Any) -> None:
    if licence is not None and licence.licensed and not licence.ai_processing:
        raise Refused(
            "This page belongs to the office's licensed copy of a standard, and the office has not confirmed that its "
            "licence covers processing by AI services: it is not looked at. Name the document, page and clause."
        )


def with_printed(text: str, printed: Any) -> str:
    from agent.common.image_view_budget import remaining_views_text
    from agent.common.quoted_lines import quote

    if printed is None:
        return text
    left = remaining_views_text()
    tail = f"\n\n{left}" if left and text.endswith(left) else ""
    text = text[: len(text) - len(left)].rstrip() if tail else text
    lines = f"\n{quote(chr(10).join(printed.lines))}" if printed.lines else ""
    return f"{text}\n\n{printed.head}{lines}{tail}"


async def _licensed_blocks(
    view: Any, question: str, place: PlaceFacts | None, licence: Any
) -> tuple[list[dict], str, str]:
    from agent.common.licensed_text import current_capture
    from agent.common.licensed_text import licensed_document_scope

    from .reading import DEFAULT_QUESTION
    from .reading import read_region
    from .reading import render_readings

    capture = current_capture()
    if place is None or capture is None or not capture.text_allowed:
        return [{"type": "text", "text": "This page belongs to a licensed copy no look may read."}], "", ""
    with licensed_document_scope(licence):
        reading = await read_region(view.jpeg, question.strip() or DEFAULT_QUESTION, region=True)
    printed = getattr(view, "printed", None)
    text_layer = f"\n\n{printed.head}\n" + "\n".join(printed.lines) if printed is not None else ""
    body = f"{view.text}{text_layer}\n\n{render_readings(reading, blind=True)}"
    return (
        [
            {
                "type": "text",
                "text": render_place(place, "A look at a page of the office's licensed copy.", body, licence),
            }
        ],
        "",
        "",
    )


async def _blocks_for(
    view: Any, question: str, sees: bool | None, region: Any, place: PlaceFacts | None = None, licence: Any = None
) -> tuple[list[dict], str, str]:
    from .reading import DEFAULT_QUESTION
    from .reading import card_reading
    from .reading import read_region
    from .reading import render_readings
    from .reading import render_readings_parts

    if licence is not None and licence.licensed:
        return await _licensed_blocks(view, question, place, licence)
    view = view.with_text(with_printed(view.text, getattr(view, "printed", None)))
    blind = sees is False
    question = question.strip() or (DEFAULT_QUESTION if blind else "")
    if not question:
        return view.blocks(), "", ""
    reading = await read_region(view.jpeg, question, region=region is not None)
    if place is not None and reading.usable:
        head, rows = render_readings_parts(reading, blind=blind)
        text = render_place(place, f"{view.text}\n\n{head}", rows)
    else:
        text = f"{view.text}\n\n{render_readings(reading, blind=blind)}"
    blocks = view.with_text(text).blocks()
    kept = card_reading(reading)
    read = "\n".join([*(line.text for line in reading.lines), reading.summary]).strip() if reading.usable else ""
    return (blocks[:1] if blind else blocks), kept, read


async def run_look(
    document: str = "",
    page: int = 1,
    region: list[float] | None = None,
    question: str = "",
    *,
    limits: Any = None,
    contact_sheet: bool = False,
    run_file: str = "",
    run_file_name: str = "",
) -> list[dict] | str:
    ran = (run_file or "").strip()
    row = ActionRow(
        "look", target=None if ran else announced_name(document), pages=None if contact_sheet else str(page)
    )
    try:
        if ran:
            result, seen = await _look_at_run_file(
                run_file, page, region, question, limits, contact_sheet, name=run_file_name
            )
        else:
            result, seen = await _run_look(document, page, region, question, limits=limits, sheet=contact_sheet)
    except BaseException:
        row.finish("error")
        raise
    row.finish("ok" if isinstance(result, list) else "error", **seen)
    return result


def _row_document(resolved: Resolved | str | None) -> dict[str, str]:
    from agent.knowledge.restricted_use import may_name

    if not isinstance(resolved, Resolved) or not may_name(resolved.collection):
        return {}
    document = looked_document(resolved)
    return {"target": document["name"], **({"document_id": document["id"]} if document.get("id") else {})}


async def _run_look(
    document: str,
    page: int,
    region: list[float] | None,
    question: str,
    *,
    limits: Any,
    sheet: bool = False,
) -> tuple[list[dict] | str, dict[str, str]]:
    from knowledge_layer.view_image import View
    from knowledge_layer.view_image import turn_sees

    resolved: Resolved | str | None = None
    seen: dict[str, str] = {}
    result: list[dict] | str
    try:
        if names_draft(document):
            result, seen = await _look_at_draft(document, page, region, question, limits, sheet)
        elif sheet:
            result = NOT_A_DRAFT_SHEET
        elif isinstance(resolved := await resolve_document(document), str):
            result = resolved
        else:
            rendered = await _rendered(resolved, page, region, limits)
            if isinstance(rendered, View):
                place = place_facts(resolved, page, rendered.region, rendered.version)
                licence = await licence_of(resolved)
                refuse_unattested_look(licence)
                sees = await turn_sees()
                result, reading, read = await _blocks_for(rendered, question or "", sees, region, place, licence)
                note_look(
                    resolved,
                    page,
                    rendered.region,
                    question,
                    reading=reading,
                    read=read,
                    revision_id=rendered.version_id,
                )
            else:
                result = rendered
    except Refused as refused:
        result = refused.message
    _observe(document, page, region, result, resolved, asked=bool((question or "").strip()), sheet=sheet)
    return result, {**seen, **_row_document(resolved)}


async def _look_at_draft(
    document: str, page: int, region: list[float] | None, question: str, limits: Any, sheet: bool = False
) -> tuple[list[dict] | str, dict[str, str]]:
    roi = None if sheet else _roi(region)
    shown = list(context_of(roi)) if roi else region
    rendered = await draft_view(document, page, shown, limits=limits, tool=TOOL, contact_sheet=sheet)
    return await _made_file_blocks(rendered, roi, region, question), _pages_seen(rendered)


async def _look_at_run_file(
    run_file: str,
    page: int,
    region: list[float] | None,
    question: str,
    limits: Any,
    sheet: bool = False,
    *,
    name: str = "",
) -> tuple[list[dict] | str, dict[str, str]]:
    roi = None if sheet else _roi(region)
    shown = list(context_of(roi)) if roi else region
    rendered = await run_file_view(run_file, page, shown, limits=limits, tool=TOOL, contact_sheet=sheet, name=name)
    result = await _made_file_blocks(rendered, roi, region, question)
    _observe("", page, region, result, None, asked=bool((question or "").strip()), sheet=sheet)
    return result, _pages_seen(rendered)


def _pages_seen(rendered: Any) -> dict[str, str]:
    pages = getattr(rendered, "pages", None)
    if pages is None:
        return {}
    first, last = pages
    return {"pages": str(first) if first == last else f"{first}-{last}"}


async def _made_file_blocks(rendered: Any, roi: Any, region: list[float] | None, question: str) -> list[dict] | str:
    from knowledge_layer.view_image import View
    from knowledge_layer.view_image import turn_sees

    if not isinstance(rendered, View):
        return rendered
    if roi is not None:
        rendered = await asyncio.to_thread(_marked, rendered, roi)
    blocks, _, _ = await _blocks_for(rendered, question or "", await turn_sees(), region)
    return blocks


async def _rendered(resolved: Resolved, page: int, region: list[float] | None, limits: Any) -> Any:
    from knowledge_layer.view_image import View
    from knowledge_layer.view_image import render_view

    roi = _roi(region)
    render = render_view(
        resolved.file_name,
        page,
        resolved.collection,
        list(context_of(roi)) if roi else region,
        limits=limits,
        tool=TOOL,
        document_id=resolved.document_id,
        text_region=roi,
        version=resolved.version,
        draw=draw_page(resolved.file_name, resolved.version),
    )
    if _may_glow(resolved):
        glow = show_reading(resolved.target.body(), resolved.target.document_id, resolved.signed, page, region)
        _, rendered = await asyncio.gather(glow, render)
    else:
        rendered = await render
    if isinstance(rendered, View) and roi is not None:
        return await asyncio.to_thread(_marked, rendered, roi)
    return rendered


def _roi(region: Any) -> tuple[float, float, float, float] | None:
    from knowledge_layer.view_image import parse_region

    try:
        return parse_region(region) if region is not None else None
    except ValueError:
        return None


def _marked(rendered: Any, roi: tuple[float, float, float, float]) -> Any:
    from agent.common.image_view_budget import remaining_views_text

    from .place_look import framed_jpeg
    from .place_look import rectangle
    from .place_look import region_text

    shown = rendered.region
    left = remaining_views_text()
    tail = f" {left}" if left and rendered.text.endswith(left) else ""
    text = region_text(roi, shown, rendered.what, (rendered.width, rendered.height)) + tail
    return replace(rendered, jpeg=framed_jpeg(rendered.jpeg, shown, rectangle(roi)), region=roi, text=text)


async def run_place_look(document: str, frame: Any, *, limits: Any = None) -> list[dict] | str:
    from knowledge_layer.view_image import ViewLimits

    row = ActionRow("look", target=announced_name(document), pages=str(frame.page))
    try:
        result, resolved = await _look_at_place(document, frame, limits or ViewLimits(max_dim=_default_max_dim()))
    except BaseException:
        row.finish("error")
        raise
    row.finish("ok" if isinstance(result, list) else "error", **_row_document(resolved))
    return result


async def _look_at_place(document: str, frame: Any, limits: Any) -> tuple[list[dict] | str, Resolved | str | None]:
    resolved: Resolved | str | None = None
    try:
        resolved = await resolve_document(document)
        result = resolved if isinstance(resolved, str) else await _place_blocks(resolved, frame, limits)
    except Refused as refused:
        result = refused.message
    _observe(document, frame.page, frame.box, result, resolved)
    return result, resolved


async def _place_blocks(resolved: Resolved, frame: Any, limits: Any) -> list[dict] | str:
    from knowledge_layer.view_image import View
    from knowledge_layer.view_image import ViewLimits
    from knowledge_layer.view_image import render_view
    from knowledge_layer.view_image import turn_sees

    from .place_look import LOCATOR_LONG_SIDE
    from .place_look import LOCATOR_TEXT
    from .place_look import framed_jpeg
    from .place_look import image_block
    from .place_look import located_jpeg
    from .place_look import place_text
    from .place_look import surroundings

    shown = surroundings(frame)
    render = partial(
        render_view, resolved.file_name, frame.page, resolved.collection, tool=TOOL, document_id=resolved.document_id
    )
    rendered, whole = await asyncio.gather(
        render(list(shown), limits=limits, text_region=frame.box),
        render(None, limits=ViewLimits(max_dim=LOCATOR_LONG_SIDE, timeout=limits.timeout), counted=False),
    )
    if not isinstance(rendered, View):
        return rendered
    licence = await licence_of(resolved)
    refuse_unattested_look(licence)
    sees = await turn_sees()
    jpeg = await asyncio.to_thread(framed_jpeg, rendered.jpeg, shown, frame.outline)
    view = replace(
        rendered, jpeg=jpeg, text=place_text(frame, resolved.file_name, shown, (rendered.width, rendered.height))
    )
    place = place_facts(resolved, frame.page, frame.box, rendered.version)
    blocks, reading, read = await _blocks_for(view, "", sees, frame.box, place, licence)
    note_look(resolved, frame.page, frame.box, "", reading=reading, read=read, revision_id=rendered.version_id)
    if sees is False or isinstance(whole, str) or (licence is not None and licence.licensed):
        return blocks
    located = await asyncio.to_thread(located_jpeg, whole.jpeg, frame.outline)
    return [*blocks, {"type": "text", "text": LOCATOR_TEXT}, image_block(located)]


@register_function(config_type=LookToolConfig)
async def look(config: LookToolConfig, _builder: Builder):
    from knowledge_layer.view_image import ViewLimits

    limits = ViewLimits(max_dim=config.max_dim, timeout=config.timeout)

    async def _look(
        document: _LookedAt = "",
        page: int = 1,
        region: _LookedRegion = None,
        question: _LookQuestion = "",
        contact_sheet: _LookAsContactSheet = False,
        run_file: _LookedRunFile = "",
        run_file_name: _LookedRunFileName = "",
    ) -> list[dict] | str:
        return await run_look(
            document,
            page,
            region,
            question,
            limits=limits,
            contact_sheet=contact_sheet,
            run_file=run_file,
            run_file_name=run_file_name,
        )

    yield FunctionInfo.from_fn(_look, description=DESCRIPTION)
