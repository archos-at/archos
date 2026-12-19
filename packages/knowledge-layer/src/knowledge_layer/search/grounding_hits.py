import json
import logging
import math
import re
from typing import Any

from agent.common.estate_paths import estate_path
from knowledge_layer.chunk_positions import title_chars
from knowledge_layer.search.document_groups import document_key
from knowledge_layer.search.hit_metadata import hit_display_title
from knowledge_layer.search.hit_metadata import hit_doc_class
from knowledge_layer.search.hit_metadata import hit_folder_path
from knowledge_layer.search.hit_metadata import resolve_display_titles
from knowledge_layer.search.hit_metadata import resolve_doc_classes
from knowledge_layer.search.hit_metadata import resolve_folder_paths
from knowledge_layer.search.page_furniture import Furniture
from knowledge_layer.search.page_furniture import page_furniture
from knowledge_layer.search.page_furniture import quoted_text
from knowledge_layer.search.passage_pieces import passage_of
from knowledge_layer.search.table_parts import JOINED_PARTS
from knowledge_layer.search.table_rows import ROWS_SHOWN
from knowledge_layer.vector_store import DOCUMENT_ID_FIELD

logger = logging.getLogger(__name__)

OPENING_WORDS = 8

_CHUNK_TRUNCATE_CHARS = 2500
PASSAGE_MAX_CHARS = _CHUNK_TRUNCATE_CHARS


def cut_at_word(text: str, limit: int) -> str:
    if len(text) <= limit:
        return text
    end = max(text.rfind(" ", 0, limit + 1), text.rfind("\n", 0, limit + 1))
    return text[: end if end > 0 else limit].rstrip()


def _hit_provenance(chunk):
    from agent.common.provenance import parse_agent_provenance

    return parse_agent_provenance(chunk.metadata or {})


def _chunk_shelf(chunk):
    from agent.common.source_kinds import parse_shelf

    return parse_shelf((chunk.metadata or {}).get("shelf"))


def _ambiguous_file_names(chunks) -> set[str]:
    shelves_by_name: dict[str, set] = {}
    for chunk in chunks:
        name = (chunk.file_name or "").strip()
        if not name:
            continue
        shelves_by_name.setdefault(name.lower(), set()).add(_chunk_shelf(chunk))
    return {name for name, shelves in shelves_by_name.items() if len(shelves) > 1}


def _names_shared_in_a_shelf(chunks) -> frozenset[tuple[str, object]]:
    from agent.knowledge.inventory import names_shared_in_turn

    in_turn = names_shared_in_turn()
    documents_by_name: dict[tuple[str, object], set] = {}
    shared: set[tuple[str, object]] = set()
    for chunk in chunks:
        name = (chunk.file_name or "").strip()
        if not name:
            continue
        key = (name.lower(), _chunk_shelf(chunk))
        documents_by_name.setdefault(key, set()).add(document_key(chunk))
        if (str((chunk.metadata or {}).get("collection") or ""), name.casefold()) in in_turn:
            shared.add(key)
    return frozenset(shared | {name for name, documents in documents_by_name.items() if len(documents) > 1})


def _citation_key_for(file_name: str, shelf, page: int | None, ambiguous: set[str], folder: str | None = None) -> str:
    from agent.common.source_kinds import shelf_qualifier

    name = file_name
    qualifier = shelf_qualifier(shelf) if name and name.lower() in ambiguous else None
    if qualifier:
        name = f"{name} ({qualifier})"
    if folder and folder.strip("/"):
        name = f"{folder.strip('/')}/{name}"
    return f"{name}, p.{page}" if page is not None else name


def _stored_image_index(metadata: dict) -> int | None:
    index = metadata.get("stored_image_index")
    if index is None or not metadata.get("image_key"):
        return None
    try:
        return int(index)
    except TypeError, ValueError:
        logger.warning("Ignoring unreadable stored_image_index %r", index)
        return None


_IMAGE_FILE_SUFFIXES = (".png", ".jpg", ".jpeg", ".webp", ".gif", ".bmp", ".tif", ".tiff", ".heic", ".heif")


_WHOLE_FRAME_AREA = 0.9


def _hit_regions(chunk) -> tuple:
    from agent.common.grounding_block import SourceRegion

    metadata = chunk.metadata or {}
    raw = metadata.get("drawing_data")
    if not raw:
        return ()
    if metadata.get("image_index") is not None and not str(chunk.file_name).lower().endswith(_IMAGE_FILE_SUFFIXES):
        return ()
    try:
        segment = json.loads(raw).get("segment") or {}
        coords = [float(part) for part in segment.get("bbox") or ()]
    except TypeError, ValueError, AttributeError:
        return ()
    if len(coords) != 4 or not all(math.isfinite(part) for part in coords):
        return ()
    x0, y0, x1, y1 = (min(1.0, max(0.0, part)) for part in coords)
    if x1 <= x0 or y1 <= y0 or (x1 - x0) * (y1 - y0) >= _WHOLE_FRAME_AREA:
        return ()
    title = segment.get("title")
    label = title.strip() if isinstance(title, str) and title.strip() else None
    return (SourceRegion(box=(x0, y0, x1, y1), label=label),)


def _metadata_text(value: object) -> str | None:
    return str(value) if value else None


def grounding_hit(
    chunk,
    *,
    resolved,
    resolved_titles,
    resolved_folders,
    ambiguous: set[str],
    shared_names: frozenset[tuple[str, object]] = frozenset(),
    whole: bool = False,
    furniture: Furniture | None = None,
    until: str | None = None,
):
    from agent.common.edition_notes import edition_note
    from agent.common.grounding_block import GroundingHit
    from agent.common.licensed_text import EDITION_KEY
    from agent.common.licensed_text import licence_from_metadata
    from agent.common.source_kinds import Shelf
    from agent.common.source_records import SourceVersion

    metadata = chunk.metadata or {}
    shelf = _chunk_shelf(chunk)
    page = chunk.page_number if chunk.page_number and chunk.page_number > 0 else None
    marked, marking = _with_marks(chunk, metadata)
    whole = whole or bool(metadata.get(JOINED_PARTS) or metadata.get(ROWS_SHOWN))
    content, truncated = _body(quoted_text(marked, furniture or {}), until, whole, bool(metadata.get(ROWS_SHOWN)))
    folder_path = hit_folder_path(chunk, resolved_folders)
    shared = ((chunk.file_name or "").strip().lower(), shelf) in shared_names
    edition_id = _metadata_text(metadata.get(EDITION_KEY))
    return GroundingHit(
        citation_key=_citation_key_for(chunk.file_name, shelf, page, ambiguous, folder_path if shared else None),
        file_name=chunk.file_name,
        page=page,
        shelf=shelf,
        collection=_metadata_text(metadata.get("collection")),
        doc_class=hit_doc_class(chunk, resolved),
        display_title=hit_display_title(chunk, resolved_titles) or chunk.file_name,
        folder_path=folder_path,
        clause=_metadata_text(metadata.get("clause_id")),
        score=chunk.score,
        content_type=chunk.content_type.value,
        provenance=_hit_provenance(chunk),
        stored_image_index=_stored_image_index(metadata),
        status_note=edition_note(edition_id, chunk.file_name, base=shelf == Shelf.BASE),
        body=content,
        body_truncated=truncated,
        regions=_hit_regions(chunk),
        page_end=_page_end(chunk, page),
        source_format=_metadata_text(metadata.get("source_format")),
        path=estate_path(shelf, folder_path, chunk.file_name) if chunk.file_name else None,
        licence=licence_from_metadata(metadata),
        revision=_hit_revision(chunk.file_name, shelf),
        edition_id=edition_id,
        document_id=_metadata_text(metadata.get(DOCUMENT_ID_FIELD)),
        version=SourceVersion.indexed(metadata, shelf),
        repeated_head=_head_left_out(chunk),
        **marking,
    )


def _with_marks(chunk, metadata: dict) -> tuple[Any, dict[str, Any]]:
    from agent.common.change_marks import CHANGES_ONLY
    from agent.common.change_marks import marked_text
    from agent.common.change_marks import stored_against
    from agent.common.change_marks import stored_marks

    marks = stored_marks(metadata)
    if marks is None:
        return chunk, {}
    marked = chunk.model_copy(update={"content": marked_text(chunk.content or "", marks)})
    return marked, {"marked_against": stored_against(metadata), "changes_only": bool(metadata.get(CHANGES_ONLY))}


def _hit_revision(file_name: str | None, shelf):
    from agent.common.grounding_block import SourceRevision
    from agent.common.source_kinds import Shelf
    from knowledge_layer.revision_series import parse_revision_name

    if not file_name or shelf is None or shelf == Shelf.BASE:
        return None
    named = parse_revision_name(file_name)
    if named is None:
        return None
    return SourceRevision(index=named.index.value if named.index else None, date=named.date)


def _page_end(chunk, page: int | None) -> int | None:
    end = str((chunk.metadata or {}).get("page_end") or "")
    return int(end) if page is not None and end.isdigit() and int(end) > page else None


def _head_left_out(chunk) -> int:
    start = title_chars(chunk)
    title, _, path = (chunk.content or "")[:start].partition("\n")
    if (chunk.metadata or {}).get("chunking") != "clause" or not path.strip():
        return start
    return len(title) + 1


def _opening_of(chunk, following) -> str | None:
    if following is None or passage_of(chunk) is None or passage_of(following) != passage_of(chunk):
        return None
    if (following.page_number or 0) < (chunk.page_number or 0):
        return None
    return " ".join(str(following.content or "")[title_chars(following) :].split()[:OPENING_WORDS])


def _body(content: str, opening: str | None, whole: bool, more: bool) -> tuple[str, bool]:
    if opening is not None:
        found = list(re.finditer(r"\s+".join(map(re.escape, opening.split())), content)) if opening else []
        at = found[-1].start() if found else 0
        return (content[:at].rstrip() if at > 0 else content), False
    cut = not whole and len(content) > _CHUNK_TRUNCATE_CHARS
    return (cut_at_word(content, _CHUNK_TRUNCATE_CHARS) if cut else content), cut or more


def grounding_hits(chunks, *, whole: bool = False) -> tuple:
    resolved = resolve_doc_classes(chunks)
    resolved_titles = resolve_display_titles(chunks)
    resolved_folders = resolve_folder_paths(chunks)
    ambiguous = _ambiguous_file_names(chunks)
    shared_names = _names_shared_in_a_shelf(chunks)
    furniture = page_furniture(chunks)
    return tuple(
        grounding_hit(
            chunk,
            resolved=resolved,
            resolved_titles=resolved_titles,
            resolved_folders=resolved_folders,
            ambiguous=ambiguous,
            shared_names=shared_names,
            whole=whole,
            furniture=furniture,
            until=_opening_of(chunk, following),
        )
        for chunk, following in zip(chunks, [*chunks[1:], None], strict=True)
    )
