from __future__ import annotations

from collections.abc import Sequence
from dataclasses import dataclass
from typing import TYPE_CHECKING
from typing import Any

from agent.common.estate_paths import action_place
from agent.common.quoted_lines import one_line
from knowledge_layer import stored_pages

from .files import EstateFile
from .files import ToolOutput
from .files import _content_type
from .pages import pages_label

if TYPE_CHECKING:
    from .listing import Listing


def _settle_listing(row: Any, listing: Listing) -> None:
    from agent.knowledge.unread_shelves import anything_unread

    if anything_unread() and not (listing.files or listing.folders):
        row.finish("error")
        return
    if listing.error:
        row.finish("empty", missing=True)
        return
    row.finish("ok", counts={"files": listing.files, "folders": listing.folders})


@dataclass(frozen=True)
class ReadRowFacts:
    target: str | None = None
    title: str | None = None
    shelf: str | None = None
    missing: bool = False
    refused_pages: bool = False
    card_folder: str | None = None
    card: Listing | None = None


def _settle_read(row: Any, output: ToolOutput, facts: ReadRowFacts, *, asked: str | None) -> None:
    if facts.card is not None:
        counts = {"files": facts.card.files, "folders": facts.card.folders}
        row.finish("ok", counts=counts, verb="list", **action_place(facts.card_folder))
        return
    if facts.missing:
        row.finish("empty", missing=True, target=facts.target)
        return
    named = (("target", facts.target), ("title", facts.title), ("shelf", facts.shelf))
    fields: dict[str, Any] = {key: value for key, value in named if value}
    served = sorted({hit.page for hit in output.hits if getattr(hit, "page", None)})
    if asked and asked.startswith("Pkt."):
        fields["pages"] = asked
    elif served:
        fields["pages"] = pages_label(served)
    elif asked and not facts.refused_pages:
        fields["pages"] = asked
    counts = {"hits": len(output.hits), "documents": 1} if output.hits else None
    row.finish(output.status, counts=counts, **fields)


def _store_down(file: EstateFile) -> str:
    return f"Could not read {file.path} just now: the store did not answer. Try again; this is not a no."


def _pages_field(pages: Any, clause: Any) -> str | None:
    if clause is not None and str(clause).strip():
        return f"Pkt. {str(clause).strip()}"
    return str(pages).strip() or None if pages is not None else None


def _directory_message(path: str) -> str:
    return f'"{path}" is a folder, not a file: `ls("{path}")` lists it, `glob` finds files by name.'


def _model_message(file: EstateFile) -> str:
    return (
        f"{file.path} is a building model (IFC), not a text: its numbers are measured, not read. "
        "`bim-model-query` and `ifc-measure`, through `call_operation`, answer from it "
        f'(document="{file.row.file_name}").'
    )


def _empty_message(file: EstateFile) -> str:
    return (
        f"{file.path} holds no readable text yet: it may still be being read, or nothing could be read from it. "
        "Not readable here is not the same as not there; say it could not be read."
    )


def _no_such_pages(file: EstateFile, text: stored_pages.PageText, wanted: Sequence[int]) -> str:
    if text.page_count and max(wanted) > text.page_count:
        return f"{file.path} has {text.page_count} page(s); page(s) {pages_label(wanted)} do not exist."
    return f"Page(s) {pages_label(wanted)} of {file.path} hold no text."


def _rebuilt_line(text: stored_pages.PageText) -> str:
    if not text.rebuilt:
        return ""
    return (
        "Rebuilt from the search index, because the stored file could not be read now: this is the current version "
        "as last indexed, and page breaks inside a passage are approximate."
    )


def _read_preamble(file: EstateFile, text: stored_pages.PageText, served: Sequence[stored_pages.Page]) -> str:
    numbers = [page.number for page in served]
    what = f"page {numbers[0]}" if len(numbers) == 1 else f"pages {pages_label(numbers)}"
    count = f" of {text.page_count}" if text.page_count else ""
    lines = [f"{one_line(file.path)}, {what}{count}."]
    if rebuilt := _rebuilt_line(text):
        lines.append(rebuilt)
    scans = [page.number for page in served if page.source == stored_pages.SOURCE_OCR]
    if scans:
        lines.append(f"Page(s) {pages_label(scans)} are a scan, transcribed by a vision model.")
    drawings = [page.number for page in served if page.is_drawing]
    if drawings:
        lines.append(
            f"Page(s) {pages_label(drawings)} are a drawing: the text is a vision model's reading of the sheet, "
            "not its printed text. Read off, not measured; "
            f'`look(document="{file.row.file_name}", page={drawings[0]})` shows it.'
        )
    return "\n".join(lines)


def _read_trailer(
    file: EstateFile,
    text: stored_pages.PageText,
    served: Sequence[stored_pages.Page],
    wanted: Sequence[int],
    missing: Sequence[int],
    stopped_at: int | None,
    outline: str,
) -> str:
    numbers = [page.number for page in served]
    lines = [f"Read {('page ' + str(numbers[0])) if len(numbers) == 1 else 'pages ' + pages_label(numbers)}."]
    if stopped_at is not None:
        rest = [number for number in wanted if number >= stopped_at]
        lines.append(f'Stopped at the read limit. Next: pages="{pages_label(rest)}".')
    elif text.page_count and numbers[-1] < text.page_count:
        following = numbers[-1] + 1
        lines.append(f'Next: pages="{following}-{min(text.page_count, following + 2)}".')
    empty = [number for number in missing if not text.page_count or number <= text.page_count]
    if empty:
        lines.append(f"Page(s) {pages_label(empty)} hold no text.")
    if outline:
        lines.append(outline)
    elif not text.rebuilt and len(numbers) == 1 and len(wanted) == 1 and file.paged:
        lines.append("pages= reads further; clause= reads one clause.")
    return "\n".join(lines)


def _window_trailer(text: stored_pages.PageText, wanted: Sequence[int] | None, next_line: int | None) -> str:
    part = pages_label(sorted(text.by_number)) if wanted and len(text.by_number) < text.page_count else ""
    if next_line is not None:
        return f'Next: pages="{part}", offset={next_line}.' if part else f"Next: offset={next_line}."
    if part:
        return f"That is page(s) {part} of {text.page_count}. Read without `pages` for all of it."
    return "That is the whole file."


def _older_revision_notice(file: EstateFile) -> str:
    from agent.knowledge.restricted_use import may_name
    from knowledge_layer.read_passage import older_revision_line
    from knowledge_layer.read_passage import unconfirmed_revision_line

    current = file.row.superseded_by
    if not may_name(file.row.collection):
        return ""
    if not current:
        return unconfirmed_revision_line(file.row.file_name, file.row.newer_read).strip()
    return older_revision_line(file.row.file_name, current).strip()


def document_licence(collection: str, file_name: str, *, unindexed: Any = None, document_id: str | None = None) -> Any:
    import os

    from knowledge_layer.vector_store import document_chunks
    from knowledge_layer.vector_store import get_store

    if not (os.environ.get("QDRANT_URL") or "").strip():
        return None

    from agent.common.licensed_text import AI_PROCESSING_KEY
    from agent.common.licensed_text import EDITION_KEY
    from agent.common.licensed_text import LICENCE_CLASS_KEY
    from agent.common.licensed_text import LICENSED
    from agent.common.licensed_text import QUOTE_MAX_CHARS_KEY
    from agent.common.licensed_text import LicenceTerms
    from agent.common.licensed_text import licence_from_metadata

    fields = [LICENCE_CLASS_KEY, QUOTE_MAX_CHARS_KEY, AI_PROCESSING_KEY, EDITION_KEY]
    try:
        records = list(get_store().scroll(collection, document_chunks(file_name, document_id), limit=1, fields=fields))
    except Exception:  # noqa: BLE001 - fails closed: an unreadable licence counts as licensed
        return LicenceTerms(licence_class=LICENSED)
    return licence_from_metadata(records[0].payload or {}) if records else unindexed


def file_licence(row: Any) -> Any:
    return document_licence(row.collection, row.file_name, document_id=row.document_id)


_RECALL_POINTS = 4000


def licensed_passage_sources(
    collection: str, file_name: str, page: int | None, *, document_id: str | None = None
) -> tuple[Any, list[str]]:
    import asyncio

    from knowledge_layer.vector_store import TEXT_FIELD
    from knowledge_layer.vector_store import document_chunks
    from knowledge_layer.vector_store import get_store

    terms = document_licence(collection, file_name, document_id=document_id)
    if terms is None or not terms.licensed or not terms.ai_processing:
        return terms, []
    filters = document_chunks(file_name, document_id) | ({"page_label": str(page)} if page is not None else {})
    points = get_store().scroll(collection, filters, limit=_RECALL_POINTS, fields=[TEXT_FIELD])
    texts = [str((point.payload or {}).get(TEXT_FIELD) or "") for point in points]
    wanted = {page} if page else None
    pages = asyncio.run(stored_pages.read_pages(collection, file_name, wanted=wanted, document_id=document_id))
    texts += [found.text for found in (pages.pages if pages else []) if page is None or found.number == page]
    return terms, [text for text in texts if text]


def _page_hit(
    file: EstateFile, page: stored_pages.Page, *, budget: int, paged: bool = True, version: Any = None
) -> Any:
    from agent.common.grounding_block import GroundingHit
    from agent.common.source_kinds import parse_shelf
    from knowledge_layer.search import _citation_key_for

    number = page.number if paged and page.number > 0 else None
    shelf = parse_shelf(file.row.shelf)
    body = page.text.strip()
    truncated = len(body) > budget
    return GroundingHit(
        citation_key=_citation_key_for(file.row.file_name, shelf, number, set()),
        file_name=file.row.file_name,
        document_id=file.row.document_id,
        page=number,
        shelf=shelf,
        collection=file.row.collection or None,
        doc_class=file.row.doc_class,
        display_title=file.row.display_title or file.row.file_name,
        folder_path=file.row.folder or None,
        clause=None,
        score=1.0,
        content_type=_content_type(page),
        provenance=None,
        stored_image_index=None,
        status_note=None,
        body=body[:budget] if truncated else body,
        body_truncated=truncated,
        path=file.path,
        licence=file.licence,
        version=version,
    )


def _chunk_hit(file: EstateFile, chunk: Any) -> Any:
    from agent.common.grounding_block import GroundingHit
    from agent.common.licensed_text import licence_from_metadata
    from agent.common.source_kinds import parse_shelf
    from agent.common.source_records import SourceVersion
    from knowledge_layer.search import _CHUNK_TRUNCATE_CHARS
    from knowledge_layer.search import _citation_key_for
    from knowledge_layer.search import _hit_provenance
    from knowledge_layer.search import cut_at_word

    shelf = parse_shelf(file.row.shelf)
    page = chunk.page_number if chunk.page_number and chunk.page_number > 0 else None
    content = chunk.content or ""
    truncated = len(content) > _CHUNK_TRUNCATE_CHARS
    clause = (chunk.metadata or {}).get("clause_id")
    return GroundingHit(
        citation_key=_citation_key_for(file.row.file_name, shelf, page, set()),
        file_name=file.row.file_name,
        document_id=file.row.document_id,
        page=page,
        shelf=shelf,
        collection=file.row.collection or None,
        doc_class=file.row.doc_class,
        display_title=file.row.display_title or file.row.file_name,
        folder_path=file.row.folder or None,
        clause=str(clause) if clause else None,
        score=1.0,
        content_type=getattr(chunk.content_type, "value", str(chunk.content_type)),
        provenance=_hit_provenance(chunk),
        stored_image_index=None,
        status_note=None,
        body=cut_at_word(content, _CHUNK_TRUNCATE_CHARS) if truncated else content,
        body_truncated=truncated,
        path=file.path,
        licence=licence_from_metadata(chunk.metadata) or file.licence,
        version=SourceVersion.indexed(chunk.metadata, shelf),
    )


def _render(hits: tuple[Any, ...], *, preamble: str, notices: Sequence[str], trailer: str, tool: str) -> ToolOutput:
    from agent.common.grounding_block import GroundingBlock
    from agent.common.grounding_block import render_grounding_block
    from knowledge_layer.search import trace_lanes_for_hits

    banner = "".join(f"{line}\n\n" for line in notices if line)
    text = render_grounding_block(
        GroundingBlock(
            preamble=preamble,
            degraded_banner=banner,
            hits=hits,
            lanes=trace_lanes_for_hits(hits),
            tool=tool,
            trailer=trailer,
        )
    )
    return ToolOutput(text=text, hits=hits, status="ok")
