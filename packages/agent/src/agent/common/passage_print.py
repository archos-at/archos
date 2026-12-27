from __future__ import annotations

import re
from collections.abc import Iterator
from collections.abc import Sequence
from dataclasses import dataclass
from dataclasses import field
from typing import TYPE_CHECKING

from agent.common.change_documents import change_list_note
from agent.common.change_marks import PICTURED
from agent.common.change_marks import UNREAD_NOTE
from agent.common.change_marks import marks_note
from agent.common.clause_labels import shown_clause
from agent.common.door_calls import PASSAGE_READ
from agent.common.door_calls import door_call
from agent.common.edition_notes import NOT_BINDING_HERE
from agent.common.edition_notes import jurisdiction_place
from agent.common.edition_notes import no_edition_marked
from agent.common.edition_notes import unlabelled
from agent.common.edition_notes import without_site
from agent.common.figure_lettering import without_lettering
from agent.common.licensed_recall import anchor_of
from agent.common.licensed_text import REFERENCE_RE
from agent.common.licensed_text import licence_line
from agent.common.licensed_text import licensed_body
from agent.common.passage_excerpts import excerpts_of
from agent.common.passage_excerpts import fitted
from agent.common.provenance import provenance_label
from agent.common.quoted_lines import ALSO
from agent.common.quoted_lines import AT
from agent.common.quoted_lines import QUOTE_NOTE
from agent.common.quoted_lines import named
from agent.common.quoted_lines import one_line
from agent.common.quoted_lines import quote
from agent.common.repeated_lines import MIN_REPEATED_CHARS
from agent.common.repeated_lines import QuotedOnce
from agent.common.source_kinds import MAIL_SOURCE_FORMAT
from agent.common.source_kinds import Shelf

if TYPE_CHECKING:
    from agent.common.grounding_block import GroundingHit
    from agent.common.source_records import SourceRegion

TRUNCATION_MARKER = "... [truncated]"

LETTERING_NOTE = "(figure lettering left out: document-look shows the page)"
LAW_GOES_ON_NOTE = "(the passage goes on)"
NO_TEXT_NOTE = "(no text)"
PDF_PAGES_NOTE = "p. is the page of the PDF file, which passage-read takes; the page number printed on it may differ."
REPEATED_STATUS_NOTE = "status as at [{at}]"
PLACES_ONLY_NOTE = (
    "Listed by place, without text. A place that fits the question can still answer it: read it before you answer."
)

AGENT_DOCUMENT_NOTE = "what the office decided, never a source for a normative value"

UNKNOWN_PLACE_NOTE = "Place: not known, so no edition is marked as the one binding here."
UNMARKED_EDITION_NOTE = "not marked where it binds"
OTHER_EDITION_NOTE = (
    f"A passage marked {NOT_BINDING_HERE} there is another edition's wording: what only it holds, and the binding "
    "edition's passage does not, is not the law at this place, and the answer says the binding edition lacks it."
)

MAX_RENDERED_REGIONS = 3
MAX_INLINE_NOTE_CHARS = 240
MAX_NOTE_LABEL_CHARS = 60

_UNSORTED_CLASS = "other"
_SHELF_WORDS = {Shelf.PROJECT: "project file", Shelf.OFFICE_SHELF: "office library"}

_PLAIN_CONTENT_TYPES = frozenset({"text", "pdf"})
_FIGURE_CONTENT_TYPES = frozenset({"drawing", "image", "chart"})
_TABLE_CONTENT_TYPES = frozenset({"table"})
_SENTENCE_ENDS = (".", "!", "?", ";", "|")
_SLUG_RE = re.compile(r"[a-z0-9]+(?:[_-][a-z0-9]+)*")
_PLACE_RE = re.compile(
    r"(?:§§? ?|Art\.? ?|Punkt |Tabelle |Anhang )?\d{1,4}(?:\.\d{1,3})*[a-z]?"
    r"(?: (?:Abs\.?|para\.?|Z\.?|lit\.?) ?\w{1,3})*"
)


@dataclass
class _Document:
    name: str
    status: str
    facts: tuple[str, ...]
    notes: tuple[str, ...]
    texts: list[tuple[int, GroundingHit]] = field(default_factory=list)
    places: list[tuple[int, GroundingHit]] = field(default_factory=list)


def printed_passages(hits: Sequence[GroundingHit]) -> Iterator[str]:
    hits, unread = _one_header(hits)
    with_text = _with_lead(hits, excerpts_of(len(hits)))
    yield from _head(hits, with_text)
    quotes = dict(enumerate(_quotes(hits[:with_text], unread), 1))
    stated: dict[str, int] = {}
    for document in _documents(hits, with_text):
        yield ""
        first = (document.texts or document.places)[0][0]
        yield _line(document, first, stated)
        for note in document.notes:
            at = stated.setdefault(note, first)
            yield note if at == first else _referred(note, at)
        for number, hit in document.texts:
            yield f"[{number}] {', '.join(_place(hit))}"
            yield quotes[number]
        if document.places:
            listed = ", ".join(f"[{number}] {_listed(hit, number in unread)}" for number, hit in document.places)
            yield f"{ALSO if document.texts else AT}{listed}"
    yield from _call_for_text(hits, with_text)


def _with_lead(hits: Sequence[GroundingHit], with_text: int) -> int:
    leads = 0 < with_text < len(hits) and _leads_into(hits[with_text - 1], hits[with_text])
    return with_text + 1 if leads else with_text


def _leads_into(lead: GroundingHit, hit: GroundingHit) -> bool:
    same_clause = bool(lead.document_id and lead.clause) and (hit.document_id, hit.clause) == (
        lead.document_id,
        lead.clause,
    )
    if not same_clause or lead.content_type in _TABLE_CONTENT_TYPES:
        return False
    open_end = not lead.body.rstrip().endswith(_SENTENCE_ENDS) and not lead.body_truncated
    return hit.content_type == lead.content_type or open_end


def _one_header(hits: Sequence[GroundingHit]) -> tuple[list[GroundingHit], frozenset[int]]:
    against = {hit.document_id: hit.marked_against for hit in hits if hit.document_id and hit.marked_against}
    lacking = {at for at, hit in enumerate(hits, 1) if not hit.marked_against and hit.document_id in against}
    unread = frozenset(at for at in lacking if hits[at - 1].content_type not in PICTURED)
    shared = [_marked_as(hit, against.get(hit.document_id)) if at in lacking else hit for at, hit in enumerate(hits, 1)]
    return shared, unread


def _marked_as(hit: GroundingHit, against: str | None) -> GroundingHit:
    return hit.model_copy(update={"marked_against": against})


def _listed(hit: GroundingHit, unread: bool) -> str:
    return " ".join([*_place(hit, listed=True), *(["(not read for marks)"] if unread else [])])


def _referred(note: str, at: int) -> str:
    label, colon, _ = note.partition(": ")
    if colon and len(label) <= MAX_NOTE_LABEL_CHARS:
        return f"{label}: as at [{at}]"
    return REPEATED_STATUS_NOTE.format(at=at)


def _line(document: _Document, first: int, stated: dict[str, int]) -> str:
    status = document.status
    if len(status) >= MIN_REPEATED_CHARS and (at := stated.setdefault(status, first)) != first:
        status = REPEATED_STATUS_NOTE.format(at=at)
    return ", ".join([document.name, *([status] if status else []), *document.facts])


def _head(hits: Sequence[GroundingHit], with_text: int) -> Iterator[str]:
    sites = dict.fromkeys(site for hit in hits if (site := _edition(hit)[1]))
    yield from (f"Place: {site}." for site in sites)
    if any(NOT_BINDING_HERE in _edition(hit)[0] for hit in hits):
        yield OTHER_EDITION_NOTE
    if not sites and no_edition_marked() and any(_states_binding(hit) for hit in hits):
        yield UNKNOWN_PLACE_NOTE
    if with_text == 0:
        yield f"{PLACES_ONLY_NOTE} {QUOTE_NOTE}"
    elif with_text < len(hits):
        yield f"Text for {with_text}, the rest by place (excerpts sets how many). {QUOTE_NOTE}"
    else:
        yield QUOTE_NOTE
    if any(hit.page is not None and _from_a_pdf(hit) for hit in hits):
        yield PDF_PAGES_NOTE


def _from_a_pdf(hit: GroundingHit) -> bool:
    return (hit.source_format or "").lower() == "pdf" or (hit.file_name or "").lower().endswith(".pdf")


def _states_binding(hit: GroundingHit) -> bool:
    return hit.shelf == Shelf.BASE and _edition(hit)[0].startswith("binding in ")


def _call_for_text(hits: Sequence[GroundingHit], with_text: int) -> Iterator[str]:
    for number, hit in enumerate(hits[with_text:], with_text + 1):
        call = _read_call(hit.document_id, hit.page) if _reads_on(hits[0], hit) else None
        if call is not None:
            place = _listed(hit, False)
            yield ""
            yield f"Text of [1] {place}: {call}" if number == 1 else f"Read [1] on from [{number}] {place}: {call}"
            return


def _reads_on(best: GroundingHit, hit: GroundingHit) -> bool:
    if hit is best:
        return True
    if not (best.document_id and best.clause and hit.clause) or hit.document_id != best.document_id:
        return False
    return hit.clause == best.clause or hit.clause.startswith(f"{best.clause}.")


def _read_call(document: str | None, page: int | None) -> str | None:
    if not document or page is None:
        return None
    return door_call(PASSAGE_READ, document=document, page=page, jurisdiction=jurisdiction_place())


def _goes_on(hit: GroundingHit) -> list[str]:
    if not hit.body_truncated:
        return []
    if hit.read_on:
        return [f"(the passage goes on: {hit.read_on})"]
    document = hit.document_id or (None if hit.shelf == Shelf.BASE else hit.file_name)
    if hit.content_type == "table" and hit.clause and document:
        return [
            "(more rows; the whole table: "
            f"{door_call(PASSAGE_READ, document=document, clause=hit.clause, jurisdiction=jurisdiction_place())})"
        ]
    call = _read_call(document, hit.page)
    return [f"(the passage goes on, all of it: {call})" if call else LAW_GOES_ON_NOTE]


def _documents(hits: Sequence[GroundingHit], with_text: int) -> list[_Document]:
    documents: dict[tuple[object, ...], _Document] = {}
    for number, hit in enumerate(hits, 1):
        name, status, facts = _document_name(hit), _inline_status(hit), tuple(_facts(hit))
        notes = tuple(_long_notes(hit))
        key = (hit.collection, name, status, facts, notes)
        document = documents.setdefault(key, _Document(name, status, facts, notes))
        (document.texts if number <= with_text else document.places).append((number, hit))
    return list(documents.values())


def _quotes(hits: Sequence[GroundingHit], unread: frozenset[int]) -> list[str]:
    texts = [_text(hit, number in unread) for number, hit in enumerate(hits, 1)]
    quoted = QuotedOnce()
    once = [
        text if _licensed(hit) else quoted.text(text, number, _origin(hit))
        for number, (hit, (text, _note)) in enumerate(zip(hits, texts, strict=True), 1)
    ]
    shown = fitted(once)
    return [f"{text}{note}" for text, (_whole, note) in zip(shown, texts, strict=True)]


def _licensed(hit: GroundingHit) -> bool:
    return hit.licence is not None and hit.licence.licensed


def _origin(hit: GroundingHit) -> object:
    return hit.document_id or (hit.collection, hit.display_title)


def _text(hit: GroundingHit, unread: bool = False) -> tuple[str, str]:
    if _licensed(hit):
        body = hit.body + TRUNCATION_MARKER if hit.body_truncated else hit.body
        anchor = anchor_of(hit.collection, hit.file_name, hit.page, len(body), hit.document_id)
        shown = licensed_body(body, hit.licence, anchor=anchor)
        notes = [*([UNREAD_NOTE] if unread else []), *_goes_on(hit)]
        return (quote(shown) if REFERENCE_RE.search(shown) else shown), "".join(f"\n{note}" for note in notes)
    body = hit.body[hit.repeated_head :].strip("\n") or hit.body.strip("\n")
    lettering = hit.content_type in _PLAIN_CONTENT_TYPES and not hit.changes_only
    body, lettered = without_lettering(body) if lettering else (body, False)
    notes = [*([LETTERING_NOTE] if lettered else []), *([UNREAD_NOTE] if unread else []), *_goes_on(hit)]
    return (quote(body) if body.strip() else NO_TEXT_NOTE), "".join(f"\n{note}" for note in notes)


def _place(hit: GroundingHit, *, listed: bool = False) -> list[str]:
    parts: list[str] = []
    if hit.clause:
        clause = one_line(shown_clause(hit.clause))
        parts.append(clause if _PLACE_RE.fullmatch(clause) else named(clause))
    if hit.page is not None:
        spans = hit.page_end is not None and hit.page_end > hit.page
        parts.append(f"pp.{hit.page}–{hit.page_end}" if spans else f"p.{hit.page}")
    if hit.shelf == Shelf.BASE and hit.revision is not None and hit.revision.date:
        parts.append(f"version of {one_line(hit.revision.date)}")
    if hit.content_type not in _PLAIN_CONTENT_TYPES:
        parts.append(_word(hit.content_type))
    regions = hit.regions[:MAX_RENDERED_REGIONS]
    if not listed:
        parts.extend(_region(region) for region in regions)
    elif hit.content_type not in _FIGURE_CONTENT_TYPES:
        parts.extend(dict.fromkeys(named(region.label) for region in regions if region.label))
    return parts or ["whole text"]


def _region(region: SourceRegion) -> str:
    x0, y0, x1, y1 = region.box
    numbers = ", ".join(f"{value:.3f}".rstrip("0").rstrip(".") for value in (x0, y0, x1 - x0, y1 - y0))
    return f"region [{numbers}]" + (f" {named(region.label)}" if region.label else "")


def _word(value: str) -> str:
    return value if _SLUG_RE.fullmatch(value) else named(value)


def _edition(hit: GroundingHit) -> tuple[str, str | None]:
    note, site = without_site(one_line(hit.status_note or ""))
    return unlabelled(note, one_line(hit.display_title)), site


def _inline(edition: str) -> bool:
    return len(edition) <= MAX_INLINE_NOTE_CHARS and ": " not in edition


def _document_name(hit: GroundingHit) -> str:
    name = f"document {hit.document_id} " if hit.document_id else "document "
    return f"{name}{named(hit.display_title)}"


def _inline_status(hit: GroundingHit) -> str:
    edition, _site = _edition(hit)
    if edition:
        return edition if _inline(edition) else ""
    if hit.shelf != Shelf.BASE or (hit.marked_against is None and not _is_change_list(hit)):
        return ""
    return change_list_note(hit.file_name, hit.marked_against)


def _facts(hit: GroundingHit) -> Iterator[str]:
    from agent.knowledge.restricted_collections import is_restricted_collection

    edition, _site = _edition(hit)
    if hit.shelf == Shelf.BASE:
        if not edition and hit.document_id and hit.marked_against is None and not _is_change_list(hit):
            yield UNMARKED_EDITION_NOTE
        if hit.document_id is None and hit.file_name not in (hit.display_title, hit.citation_key):
            yield f"file {named(hit.file_name, None)}"
        return
    yield from _filed(hit)
    if hit.doc_class and hit.doc_class != _UNSORTED_CLASS:
        yield _word(hit.doc_class)
    if hit.source_format:
        yield "mail" if hit.source_format == MAIL_SOURCE_FORMAT else _word(hit.source_format)
    if hit.version is not None and hit.version.number is not None:
        yield f"version {hit.version.number}"
    if hit.project is not None:
        state = f", {one_line(hit.project.federal_state_note)}" if hit.project.federal_state_note else ""
        yield f"project {hit.project.id} {named(hit.project.name)} ({_word(hit.project.status)}{state})"
    if is_restricted_collection(hit.collection):
        yield f"collection {hit.collection}"


def _is_change_list(hit: GroundingHit) -> bool:
    from agent.common.norm_registry import guess_doc_class
    from agent.knowledge.doc_class_vocabulary import is_change_doc_class

    return is_change_doc_class(hit.doc_class) or is_change_doc_class(guess_doc_class(hit.file_name or ""))


def _filed(hit: GroundingHit) -> Iterator[str]:
    if hit.path:
        yield f"path {named(hit.path, None)}"
        return
    if hit.shelf in _SHELF_WORDS:
        yield _SHELF_WORDS[hit.shelf]
    if hit.file_name != hit.display_title:
        yield f"file {named(hit.file_name, None)}"
    if hit.folder_path:
        yield f"folder {named(hit.folder_path, None)}"


def _long_notes(hit: GroundingHit) -> Iterator[str]:
    edition, _site = _edition(hit)
    if edition and not _inline(edition):
        yield edition
    if hit.marked_against is not None:
        listed = hit.document_id and not hit.changes_only
        changes = (
            door_call(PASSAGE_READ, document=hit.document_id, changes=True, jurisdiction=jurisdiction_place())
            if listed
            else None
        )
        yield marks_note(hit.marked_against)
        if changes:
            yield f"Only the marked changes: {changes}"
    if licence := licence_line(hit.licence):
        yield f"Licence: {licence}"
    if hit.provenance is not None:
        yield f"Written by the agent: {named(provenance_label(hit.provenance))}, {AGENT_DOCUMENT_NOTE}"
