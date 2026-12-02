from __future__ import annotations

import logging
from collections.abc import Mapping
from collections.abc import Sequence
from dataclasses import dataclass
from dataclasses import field
from typing import Any

from agent.common import decisions
from agent.knowledge.title_block import normalise_revision_facts
from knowledge_layer.sheet.page_images import Shown
from knowledge_layer.sheet.title_block_text import SheetText
from knowledge_layer.sheet.title_block_text import TitleBlockText
from knowledge_layer.sheet.title_block_text import floor_plan_lines
from knowledge_layer.sheet.title_block_text import index_in_field
from knowledge_layer.sheet.title_block_text import number_in_field
from knowledge_layer.sheet.title_block_text import read_title_block
from knowledge_layer.sheet.title_block_text import scale_in_field
from knowledge_layer.sheet.title_block_text import storey_in

logger = logging.getLogger(__name__)

SLOT = "ingest:page_map"
TIMEOUT_S = 8.0
MAX_PAGES = 120
BATCH_PAGES = 24
KIND_THRESHOLD = 0.6
VIEW_THRESHOLD = 0.6
BOX_THRESHOLD = 0.5
READ_THRESHOLD = 0.8
MAX_NUMBER_CANDIDATES = 24
STORE_TIMEOUT_S = 15.0
STORE_PATH = "/api/internal/document-pages"

SOURCE_DECISION = "decision"
SOURCE_TITLE_BLOCK_TEXT = "title_block_text"
SOURCE_PAGE_TEXT = "page_text"
SOURCE_TEXT_LAYER_CHOICE = "text_layer_choice"

KINDS = {
    "drawing": "A technical drawing: floor plan, section, elevation, site plan or detail",
    "text": "A page of running text: a letter, a specification, a report",
    "table": "A page that is mostly a table or schedule",
    "photo": "A photograph of a building or site",
    "form": "A filled-in form",
}
VIEWS = {
    "floor_plan": "Floor plan (Grundriss)",
    "section": "Section (Schnitt)",
    "elevation": "Elevation (Ansicht)",
    "site_plan": "Site plan (Lageplan)",
    "detail": "Detail",
    "none": "No drawing",
}
STOREYS = {
    "basement": "Cellar (KG, Kellergeschoss)",
    "lower_ground": "Lower floor below ground (UG, Untergeschoss)",
    "ground": "Ground floor (EG, Erdgeschoss)",
    "upper_1": "First floor above ground (1. OG)",
    "upper_2": "Second floor above ground (2. OG)",
    "upper_3": "Third floor above ground (3. OG)",
    "upper_4": "Fourth floor above ground (4. OG)",
    "upper_5": "Fifth floor above ground (5. OG)",
    "attic": "Attic floor (DG, Dachgeschoss)",
    "none": "Not one storey: no floor plan, several storeys, or no storey named on the sheet",
}
GLANCE_QUESTIONS = {
    "kind": decisions.choice("What kind of page of an architect's project document is this image?", KINDS),
    "view": decisions.choice("Which kind of architectural view is the main drawing on this sheet?", VIEWS),
    "storey": decisions.choice("Which storey does the floor plan on this sheet show, as its title names it?", STOREYS),
    "title_block": decisions.box(
        "The title block (Plankopf): the framed area with the project name, drawing number, scale, "
        "index or revision and date. Often a box or strip along the right or bottom edge."
    ),
}
CLOSER_QUESTIONS = {
    "number_field": decisions.box(
        "The field of this title block that holds the drawing number (Plannummer, Plan-Nr., Zeichnungsnummer), "
        "its label and its value."
    ),
    "index_field": decisions.box(
        "The field that holds the current index or revision letter (Index, Rev.), or the revision table."
    ),
    "scale_field": decisions.box("The field that holds the scale (Maßstab, M 1:100)."),
}
NO_CANDIDATE = "none"

Edges = tuple[float, float, float, float]


@dataclass(frozen=True)
class PageEntry:
    page: int
    kind: str | None = None
    view: str | None = None
    storey: str | None = None
    title_block: Edges | None = None
    drawing_number: str | None = None
    revision_index: str | None = None
    scale: str | None = None
    sources: Mapping[str, Mapping[str, Any]] = field(default_factory=dict)

    def to_wire(self) -> dict[str, Any]:
        box = None
        if self.title_block is not None:
            left, top, right, bottom = self.title_block
            box = {"x": left, "y": top, "w": right - left, "h": bottom - top}
        return {
            "page": self.page,
            "kind": self.kind,
            "view": self.view,
            "storey": self.storey,
            "titleBlock": box,
            "drawingNumber": self.drawing_number,
            "revisionIndex": self.revision_index,
            "scale": self.scale,
            "sources": {key: dict(value) for key, value in self.sources.items()},
        }


@dataclass(frozen=True)
class PageMap:
    entries: tuple[PageEntry, ...]
    model: str
    page_count: int

    @property
    def pages_over_cap(self) -> int:
        return max(0, self.page_count - MAX_PAGES)

    def first_drawing(self) -> int | None:
        return next((entry.page for entry in self.entries if entry.kind == "drawing"), None)


@dataclass(frozen=True)
class Closer:
    decision: decisions.Decision | None = None
    shown: Shown | None = None
    sheet: SheetText | None = None
    candidates: tuple[str, ...] = ()


def number_question(candidates: Sequence[str]) -> dict[str, Any]:
    options = {f"c{index}": f'"{value}"' for index, value in enumerate(candidates)}
    return decisions.choice(
        "Which of these strings is the drawing number printed in this title block?",
        {**options, NO_CANDIDATE: "None of them, or the drawing number is not legible"},
    )


def closer_questions(candidates: Sequence[str]) -> dict[str, Any]:
    return {**CLOSER_QUESTIONS, "number": number_question(candidates)} if candidates else dict(CLOSER_QUESTIONS)


def _chosen(
    decision: decisions.Decision, key: str, options: Mapping[str, str], floor: float
) -> tuple[str, float] | None:
    chosen, distribution = decision.choice(key)
    probability = distribution.get(chosen or "", 0.0)
    if chosen not in options or chosen == NO_CANDIDATE or probability < floor:
        return None
    return chosen, round(probability, 3)


def _decided(value: tuple[str, float] | None) -> dict[str, Any]:
    return {"source": SOURCE_DECISION, "p": value[1]} if value else {}


def _field(closer: Closer, key: str) -> list[dict[str, Any]]:
    if closer.decision is None or closer.shown is None or closer.sheet is None:
        return []
    found = closer.decision.box(key)
    if not found or found[1] < BOX_THRESHOLD:
        return []
    return closer.sheet.inside(closer.shown.on_page(found[0]), pad=False)


def _from_text(closer: Closer, read: TitleBlockText) -> dict[str, str | None]:
    return {
        "drawingNumber": number_in_field(_field(closer, "number_field")) or read.drawing_number,
        "revisionIndex": index_in_field(_field(closer, "index_field")) or read.revision_index,
        "scale": scale_in_field(_field(closer, "scale_field")) or read.scale,
    }


def _chosen_number(closer: Closer) -> tuple[str, float] | None:
    if closer.decision is None or not closer.candidates:
        return None
    options = {f"c{index}": value for index, value in enumerate(closer.candidates)}
    chosen = _chosen(closer.decision, "number", options, READ_THRESHOLD)
    return (options[chosen[0]], chosen[1]) if chosen else None


def _storey(view: str | None, read: TitleBlockText, page_text: str, glance: decisions.Decision) -> tuple[str, dict]:
    if view != "floor_plan":
        return "", {}
    if read.storey:
        return read.storey, {"source": SOURCE_TITLE_BLOCK_TEXT}
    headed = storey_in(floor_plan_lines(page_text))
    if headed:
        return headed, {"source": SOURCE_PAGE_TEXT}
    decided = _chosen(glance, "storey", STOREYS, READ_THRESHOLD)
    return (decided[0], _decided(decided)) if decided else ("", {})


def entry_of(
    page: int, glance: decisions.Decision | None, shown: Shown, closer: Closer, page_text: str
) -> PageEntry | None:
    if glance is None:
        return None
    kind = _chosen(glance, "kind", KINDS, KIND_THRESHOLD)
    view = _chosen(glance, "view", VIEWS, VIEW_THRESHOLD) if kind and kind[0] == "drawing" else None
    view = None if view and view[0] == "none" else view
    found_box = glance.box("title_block")
    title_block = shown.on_page(found_box[0]) if found_box and found_box[1] >= BOX_THRESHOLD else None
    sources: dict[str, dict[str, Any]] = {"kind": _decided(kind), "view": _decided(view)}
    if found_box and title_block:
        sources["titleBlock"] = {"source": SOURCE_DECISION, "p": round(found_box[1], 3)}
    read = (
        read_title_block(closer.sheet.figures, closer.sheet.box_pt(title_block))
        if title_block and closer.sheet
        else None
    )
    read = read or TitleBlockText()
    values = _from_text(closer, read)
    sources.update({key: {"source": SOURCE_TITLE_BLOCK_TEXT} for key, value in values.items() if value})
    chosen = None if values["drawingNumber"] else _chosen_number(closer)
    if chosen:
        values["drawingNumber"] = chosen[0]
        sources["drawingNumber"] = {"source": SOURCE_TEXT_LAYER_CHOICE, "p": chosen[1]}
    storey, storey_source = _storey(view[0] if view else None, read, page_text, glance)
    sources["storey"] = storey_source
    return PageEntry(
        page=page,
        kind=kind[0] if kind else None,
        view=view[0] if view else None,
        storey=storey or None,
        title_block=title_block,
        drawing_number=values["drawingNumber"],
        revision_index=values["revisionIndex"],
        scale=values["scale"],
        sources={key: value for key, value in sources.items() if value},
    )


def map_pages(
    source: str,
    page_count: int,
    page_texts: Mapping[int, str],
    *,
    organization_id: str | None,
    look: Any = None,
) -> PageMap | None:
    from knowledge_layer.ingest.page_map_look import PageLook

    if page_count <= 0 or not decisions.enabled():
        return None
    looker = look or PageLook(source, organization_id)
    numbers = list(range(1, min(page_count, MAX_PAGES) + 1))
    entries: list[PageEntry] = []
    models: list[str] = []
    for start in range(0, len(numbers), BATCH_PAGES):
        for page, glance, shown, closer in looker.batch(numbers[start : start + BATCH_PAGES]):
            models.append(glance.model if glance else "")
            entry = entry_of(page, glance, shown, closer, page_texts.get(page) or "")
            entries.extend([entry] if entry else [])
    if not entries:
        return None
    if page_count > MAX_PAGES:
        logger.info("Page map: %d of %d pages mapped, the rest are past the cap", MAX_PAGES, page_count)
    return PageMap(entries=tuple(entries), model=next((model for model in models if model), ""), page_count=page_count)


def revision_facts_of(entries: Sequence[PageEntry]) -> dict[str, Any] | None:
    for entry in sorted(entries, key=lambda item: item.page):
        if entry.drawing_number or entry.revision_index:
            return normalise_revision_facts(
                {
                    "document_number": entry.drawing_number,
                    "revision": entry.revision_index,
                    "scale": entry.scale,
                    "page": entry.page,
                }
            )
    return None


def store_page_map(organization_id: str, document_id: str, collection: str, page_map: PageMap | None) -> bool:
    from agent.common import bff_http

    body = {
        "organizationId": organization_id,
        "documentId": document_id,
        "collection": collection,
        "model": page_map.model if page_map else "",
        "pages": [entry.to_wire() for entry in page_map.entries] if page_map else [],
    }
    try:
        answer = bff_http.post_json(STORE_PATH, body, timeout=STORE_TIMEOUT_S)
    except bff_http.BffError as error:
        logger.warning("Page map of document %s not stored: %s", document_id, error)
        return False
    return bool(isinstance(answer, Mapping) and answer.get("stored"))
