from __future__ import annotations

import asyncio
import contextvars
import logging
import re
from dataclasses import dataclass
from typing import Any

from pydantic import Field

from agent.common.action_outcome import ActionOutcome
from agent.common.action_rows import ActionRow
from agent.common.quoted_lines import named
from agent.common.tool_declaration import Restricted
from agent.common.tool_declaration import RestrictedKind
from agent.common.tool_declaration import Scripts
from agent.common.tool_declaration import Source
from agent.common.tool_declaration import ToolDeclaration
from agent.common.tool_declaration import declare
from nat.plugin_api import Builder
from nat.plugin_api import Context
from nat.plugin_api import FunctionBaseConfig
from nat.plugin_api import FunctionInfo
from nat.plugin_api import FunctionRef
from nat.plugin_api import register_function

from .changed_here import changed_here
from .changed_here import wording_trailer
from .changes import changed
from .changes import changes_trailer
from .changes import slight_line
from .changes import unmarked_message
from .cursor import _PAGES_PATTERN  # noqa: F401
from .cursor import RangeRefused  # noqa: F401
from .cursor import ReadCursor  # noqa: F401
from .cursor import _coerce_page  # noqa: F401
from .cursor import _cursor_check  # noqa: F401
from .cursor import _cursor_refusal  # noqa: F401
from .cursor import _is_int  # noqa: F401
from .cursor import _next_cursor  # noqa: F401
from .cursor import _parse_pages  # noqa: F401
from .cursor import decode_cursor  # noqa: F401
from .cursor import encode_cursor  # noqa: F401
from .designation import edition_of_title
from .family import _MAX_FAMILY_SCOPE_CHUNKS  # noqa: F401
from .family import FamilyMember  # noqa: F401
from .family import FamilyOverview  # noqa: F401
from .family import FamilyUnreadable  # noqa: F401
from .family import _member_title  # noqa: F401
from .family import _read_member  # noqa: F401
from .family import family_overview  # noqa: F401
from .fetch import _fetch  # noqa: F401
from .fetch import _fetch_all  # noqa: F401
from .fetch import _fetch_query  # noqa: F401
from .fetch import _structural_fetch  # noqa: F401
from .labels import stored_clause
from .models import Fetched
from .models import PassageTarget
from .models import ReadPassageInput  # noqa: F401
from .outline import _EXCERPT_CHARS  # noqa: F401
from .outline import _MAX_OUTLINE_CHUNKS  # noqa: F401
from .outline import _MAX_OUTLINE_LINES  # noqa: F401
from .outline import _NO_CLAUSES_LINE  # noqa: F401
from .outline import _OUTLINE_DEPTHS  # noqa: F401
from .outline import _OUTLINE_NOTE  # noqa: F401
from .outline import Outline  # noqa: F401
from .outline import OutlineEntry  # noqa: F401
from .outline import _addresses  # noqa: F401
from .outline import _clause_depth  # noqa: F401
from .outline import _clause_number  # noqa: F401
from .outline import _clause_of  # noqa: F401
from .outline import _clause_sort_key  # noqa: F401
from .outline import _covers_page  # noqa: F401
from .outline import _document_order  # noqa: F401
from .outline import _excerpt_of  # noqa: F401
from .outline import _is_outline_chunk  # noqa: F401
from .outline import _outline_block  # noqa: F401
from .outline import _outline_entries  # noqa: F401
from .outline import _outline_filters  # noqa: F401
from .outline import _outline_lines  # noqa: F401
from .outline import _scope_chunks  # noqa: F401
from .outline import _whole_document_filters  # noqa: F401
from .outline import outline_for  # noqa: F401
from .ranges import _FILTER_KINDS  # noqa: F401
from .ranges import _MAX_PASSAGE_CHUNKS  # noqa: F401
from .ranges import _MAX_RANGE_PAGES  # noqa: F401
from .ranges import _MAX_READ_CHARS  # noqa: F401
from .ranges import _PAGE_SPAN_WINDOW  # noqa: F401
from .ranges import LABEL_FILTERS  # noqa: F401
from .ranges import ORDER_FILTERS  # noqa: F401
from .ranges import _chunk_ordinal  # noqa: F401
from .ranges import _chunk_position  # noqa: F401
from .ranges import _clause_spellings  # noqa: F401
from .ranges import _filters_for  # noqa: F401
from .ranges import _in_range  # noqa: F401
from .ranges import _is_range_text  # noqa: F401
from .ranges import _is_text  # noqa: F401
from .ranges import _locus_label  # noqa: F401
from .ranges import _meets_range  # noqa: F401
from .ranges import _neighbours  # noqa: F401
from .ranges import _page_clauses  # noqa: F401
from .ranges import _page_range_text  # noqa: F401
from .ranges import _page_span  # noqa: F401
from .ranges import _passage_filters  # noqa: F401
from .ranges import _range_filters  # noqa: F401
from .ranges import _range_label_filters  # noqa: F401
from .ranges import _range_order  # noqa: F401
from .ranges import _range_trailer  # noqa: F401
from .ranges import _within_budget  # noqa: F401
from .ranges import _without_overlap  # noqa: F401
from .revisions import _current_revision  # noqa: F401
from .revisions import _older_revision_notice  # noqa: F401
from .revisions import _target_notices
from .revisions import older_revision_line  # noqa: F401
from .subclauses import with_subclauses
from .suggestions import _DID_YOU_MEAN_CUTOFF  # noqa: F401
from .suggestions import _MAX_DID_YOU_MEAN  # noqa: F401
from .suggestions import _NOT_READABLE_IS_NOT_ABSENT  # noqa: F401
from .suggestions import _count  # noqa: F401
from .suggestions import _empty_document_message  # noqa: F401
from .suggestions import _nameable  # noqa: F401
from .suggestions import _no_passage_message  # noqa: F401
from .suggestions import _note_target  # noqa: F401
from .suggestions import _read_row_fields  # noqa: F401
from .suggestions import _store_silent_message  # noqa: F401
from .suggestions import _suggestion_names  # noqa: F401
from .suggestions import _unknown_document_message  # noqa: F401
from .tables import elsewhere_lines
from .tables import joined_tables
from .tables import openable_tables
from .tables import tables_elsewhere
from .tables import tables_line
from .tables import tables_named
from .targets import _document_names  # noqa: F401
from .targets import _documents_in  # noqa: F401
from .targets import _matches  # noqa: F401
from .targets import _resolve_targets  # noqa: F401
from .targets import namesakes_refusal
from .targets import reading_label

logger = logging.getLogger(__name__)


_READ_PASSAGE_DESCRIPTION = (
    "Opens a document by name or id: `document=` alone returns its OUTLINE, the document's opening passage plus the "
    "contents of its top-level clauses; `document=` with `page=` returns exactly that passage, and with `clause=` "
    "that Punkt with its sub-Punkte (3.5 brings 3.5.1, 3.5.2 and the rest) as far as the answer budget reaches. "
    "A lookup, not a search: no ranking, and it cannot find a document from a topic (`knowledge_search` does).\n"
    "Inputs: `document`, the exact name or display title as the inventory or a hit printed it "
    "(e.g. 'OIB-Richtlinie 2, Ausgabe Mai 2023' or 'oib-rl_2_ausgabe_mai_2023.pdf'), with or without its "
    "subject in quotes; without an edition the one binding at the project's site is read; when two documents share "
    "a name, its folder path ('Bestand/Plan.pdf') or the id a hit's document line prints. "
    "`clause`, the number alone ('3.5.2', no 'Pkt.') or a table's caption ('Tabelle 3'), or for a project "
    "document the place a hit printed ('§ 4', 'Zeilen 2-41'); with `clause=`, `page=` is "
    "ignored. `page`, one page number. "
    "`changes=true` on a change list (the publisher's list of what changed in a guideline since its "
    "edition before) returns only its marked changes, "
    "content [+…+] and editorial [~…~], with their clause and page: the whole list, or with `clause=` that Punkt "
    "and its sub-Punkte. A missing mark is not proof that nothing changed: after the marks come, labelled as our "
    "own comparison, the differences in wording against the edition before that the content marks do not show.\n"
    "`pages`, a range ('4-6', at most 30 pages) in reading order without the overlap between neighbouring "
    "chunks, up to about 6k tokens; a read that stopped early ends with a `cursor` to pass back with the same "
    "`document=`.\n"
    "Returns: the document with its id, then each passage as `[n]` with its clause and page, its text in lines "
    "that start with `> `. The contents list is an index, not evidence; a clause it lists, "
    "or one the contents in a `knowledge_search` result list, opens here by its number (`clause=`). An unknown "
    "document name is refused, with up to three labelled guesses from this turn's readable inventory when anything "
    "is close.\n"
    "`jurisdiction` names the Land whose binding editions this read is for (full name, alias or territory id; "
    "omitted, the project's site or the office's default place); an unknown or ambiguous value is refused with the "
    "names it accepts. `edition` chooses an edition of a work by its label or year. `against`, with `clause` or "
    "`page`, returns the same place from two documents verbatim with both citations; the model compares the wording.\n"
    "`conclusion=` is optional: one line on what you are looking for; it has no effect on the call."
)


declare(
    ToolDeclaration(
        name="read_passage",
        nat_type="read_passage",
        chat=False,
        evidence=Source(source="knowledge_layer"),
        corpus="knowledge",
        status=None,
        step="reading",
        writes_project_state=False,
        needs=frozenset(),
        scripts=Scripts.IN_THE_RUN,
        restricted=Restricted(
            RestrictedKind.REPORTS,
            "tests/knowledge_layer_tests/test_restricted_reads.py::test_read_passage_reports_a_restricted_passage_and_it_is_admitted",
        ),
    )
)


_shelf_var: contextvars.ContextVar[str | None] = contextvars.ContextVar("_read_passage_shelf", default=None)


class ReadPassageConfig(FunctionBaseConfig, name="read_passage"):
    knowledge_search: FunctionRef = Field(
        default=FunctionRef("knowledge_search"),
        description=(
            "The `knowledge_retrieval` function instance whose collection scope, base "
            "corpus and file exclusions this locator shares."
        ),
    )


def _scoped_entries(search_config: Any) -> list[Any]:
    from knowledge_layer.search import resolve_base_collection
    from knowledge_layer.search import restrict_scope_to_shelf
    from knowledge_layer.search import restrict_scope_to_turn
    from knowledge_layer.search import scoped_collections_for_site

    scope = scoped_collections_for_site(search_config, _session_collection(), resolve_base_collection(search_config))
    return restrict_scope_to_shelf(restrict_scope_to_turn(scope), _shelf_var.get())


@dataclass(frozen=True)
class _Shelves:
    search_config: Any

    def entries(self) -> list[Any]:
        return _scoped_entries(self.search_config)

    async def unknown(self, document: str) -> str:
        from agent.knowledge.restricted_use import may_name

        nameable = [entry for entry in self.entries() if may_name(entry.collection)]
        listings = await asyncio.gather(*(_documents_in(entry.collection) for entry in nameable))
        known = sum(len(docs) for docs in listings)
        scoped = [doc for docs in listings for doc in docs]
        return _unknown_document_message(document, known, _suggestion_names(document, scoped, limit=1000))

    async def resolve_or_refuse(self, document: str) -> tuple[list[PassageTarget], str]:
        targets = await _resolve_targets(self.entries(), document)
        if not targets:
            return [], await self.unknown(document)
        if refusal := namesakes_refusal(document, targets):
            return [], refusal
        return targets, ""

    async def miss(self, document: str, targets: list[PassageTarget], message: str, outcome: ActionOutcome) -> str:
        if _nameable(targets) is not None:
            return message
        outcome.hits = outcome.target = None
        return await self.unknown(document)


async def _compare(
    shelves: _Shelves,
    document: str,
    against: str,
    clause: str | None,
    page: int | None,
    outcome: ActionOutcome,
) -> str:
    from knowledge_layer.search import format_results

    if clause is None and page is None:
        return "Compare needs `clause` or `page` so both documents are read at the same place."
    primary, refusal = await shelves.resolve_or_refuse(document)
    if refusal:
        return refusal
    other, refusal = await shelves.resolve_or_refuse(against)
    if refusal:
        return refusal
    left, right = reading_label(document, primary), reading_label(against, other)
    query = _fetch_query(left, clause, page)
    chunks: list[Any] = []
    top_k = _MAX_PASSAGE_CHUNKS if page is None else _MAX_OUTLINE_CHUNKS
    for label, targets in ((left, primary), (right, other)):
        fetched, found = await _addressed(targets, clause, page, query, top_k)
        if fetched.failures and not found:
            logger.warning("read_passage: every compare fetch failed for %r", query, exc_info=fetched.failures[0])
            return await shelves.miss(label, targets, _store_silent_message(query), outcome)
        if not found:
            return await shelves.miss(label, targets, _no_passage_message(label, clause, page), outcome)
        chunks.extend(found)
        _note_target(outcome, targets)
    merged = _passage_result(chunks, query)
    _count(outcome, len(merged.chunks), primary + other)
    formatted = await asyncio.to_thread(
        format_results,
        merged,
        query,
        notice=_target_notices(primary + other),
        trailer="",
        reading_of=f"compare {left} with {right}",
    )
    logger.info("read_passage: compared %s with %s at %s", left, right, clause or page)
    return formatted


async def _changes(shelves: _Shelves, document: str, clause: str | None, outcome: ActionOutcome) -> str:
    from knowledge_layer.search import format_results

    targets, refusal = await shelves.resolve_or_refuse(document)
    if refusal:
        return refusal
    document = reading_label(document, targets)
    _note_target(outcome, targets)
    query = f"changes in {_fetch_query(document, clause, None)}"
    found = await changed(targets, clause, query)
    if found.failures and not found.chunks:
        logger.warning("read_passage: every fetch failed for %r", query, exc_info=found.failures[0])
        return await shelves.miss(document, targets, _store_silent_message(query), outcome)
    _count(outcome, len(found.chunks), targets)
    wording = await wording_trailer(targets, found.scope, found.against)
    lines = (slight_line(found.slight), wording, changes_trailer(found.unread))
    trailer = "\n\n".join(line for line in lines if line)
    if not found.chunks:
        lines = ("" if found.slight else unmarked_message(document, clause, found.against), trailer)
        return "\n\n".join(line for line in lines if line)
    formatted = await asyncio.to_thread(
        format_results,
        _passage_result(found.chunks, query),
        query,
        notice=_target_notices(targets),
        trailer=trailer,
        reading_of=query,
    )
    logger.info("read_passage: %s returned %d changed chunk(s)", query, len(found.chunks))
    return formatted


@register_function(config_type=ReadPassageConfig)
async def read_passage(config: ReadPassageConfig, _builder: Builder):
    shelves = _Shelves(_builder.get_function_config(config.knowledge_search))
    _resolve_or_refuse, _miss = shelves.resolve_or_refuse, shelves.miss

    async def _read(arguments: ReadPassageInput) -> str:
        outcome = ActionOutcome()
        row = ActionRow("read", **_read_row_fields(arguments))
        token = _shelf_var.set(arguments.shelf)
        try:
            result = await _read_body(arguments, outcome)
        except BaseException:
            row.finish("error")
            raise
        finally:
            _shelf_var.reset(token)
        outcome.settle(row, default="error", target=outcome.target)
        return result

    async def _read_body(arguments: ReadPassageInput, outcome: ActionOutcome) -> str:
        from agent.common.tool_calls import READ_PASSAGE_TOOL
        from agent.common.turn_status import lane_tool_scope

        document = _document_with_edition((arguments.document or "").strip(), arguments.edition)
        clause = str(arguments.clause if arguments.clause is not None else "").strip().strip(".") or None
        pages_argument = arguments.pages
        page = _coerce_page(arguments.page)
        if pages_argument is None and _is_range_text(arguments.page):
            pages_argument, page = arguments.page, None
        if clause is not None and page is not None:
            page = None
        if not document:
            return (
                "Provide `document=` the exact name or display title of the document to open "
                "(from the inventory or a previous hit). To find out WHICH document holds a "
                "fact, call `knowledge_search` instead."
            )
        with lane_tool_scope(READ_PASSAGE_TOOL):
            if arguments.against and arguments.against.strip():
                return await _compare(shelves, document, arguments.against.strip(), clause, page, outcome)
            if arguments.changes:
                return await _changes(shelves, document, clause, outcome)
            if clause is None and (str(pages_argument or "").strip() or (arguments.cursor or "").strip()):
                return await _open_range(document, pages_argument, arguments.cursor, outcome)
            if clause is None and page is None:
                return await _outline(document, outcome)
            return await _open(document, clause, page, outcome)

    async def _open(document: str, clause: str | None, page: int | None, outcome: ActionOutcome) -> str:
        from knowledge_layer.search import format_results

        targets, refusal = await _resolve_or_refuse(document)
        if refusal:
            return refusal

        document = reading_label(document, targets)
        _note_target(outcome, targets)
        query = _fetch_query(document, clause, page)
        top_k = _MAX_PASSAGE_CHUNKS if page is None else _MAX_OUTLINE_CHUNKS
        fetched, chunks = await _addressed(targets, clause, page, query, top_k)
        if clause and not chunks and not fetched.failures and (stored := await stored_clause(targets, clause)):
            clause = stored
            fetched, chunks = await _addressed(targets, clause, page, query, top_k)
        if fetched.failures and not chunks:
            logger.warning("read_passage: every fetch failed for %r", query, exc_info=fetched.failures[0])
            return await _miss(document, targets, _store_silent_message(query), outcome)
        if not chunks:
            outcome.hits = 0
            return await _miss(document, targets, _no_passage_message(document, clause, page), outcome)

        subtree = await with_subclauses(targets, document, clause, chunks, query)
        merged = _passage_result(joined_tables(subtree.chunks), query)
        _count(outcome, len(merged.chunks), targets)
        work = (edition_of_title(document) or (document, ""))[0]
        edition = document.removeprefix(work).strip(" ,")
        tables, changes, elsewhere = await asyncio.gather(
            openable_tables(targets, tables_named(merged.chunks, work), query),
            changed_here(targets, clause),
            elsewhere_lines(tables_elsewhere(merged.chunks, work), edition, query, _resolve_or_refuse),
        )
        lines = (changes, subtree.trailer, tables_line(document, tables), *elsewhere)
        formatted = await asyncio.to_thread(
            format_results,
            merged,
            query,
            notice=_target_notices(targets),
            trailer="\n".join(line for line in lines if line),
            reading_of=_locus_label(document, clause, page),
        )
        logger.info("read_passage: %s returned %d chunk(s)", query, len(merged.chunks))
        return formatted

    async def _open_range(document: str, pages_argument: Any, cursor_token: str | None, outcome: ActionOutcome) -> str:
        from knowledge_layer.search import format_results

        try:
            span = _parse_pages(pages_argument, document)
        except RangeRefused as refusal:
            return str(refusal)
        targets, refusal_text = await _resolve_or_refuse(document)
        if refusal_text:
            return refusal_text
        document = reading_label(document, targets)

        _note_target(outcome, targets)
        cursor = decode_cursor(cursor_token) if (cursor_token or "").strip() else None
        if (cursor_token or "").strip():
            targets = [target for target in targets if cursor is not None and cursor.continues(target)]
            if not targets:
                return _cursor_refusal(document, span)
        first = cursor.page if cursor is not None else span[0]
        last = span[1] if span is not None else (cursor.last_page if cursor is not None else None)
        start = cursor.position if cursor is not None else None
        kind = cursor.filters if cursor is not None else ORDER_FILTERS

        query = _fetch_query(document, None, None)
        fetched = await _fetch_all(targets, _filters_for(kind, first, last), query, _MAX_OUTLINE_CHUNKS, start)
        if start is None and not fetched.chunks and not fetched.failures and last is not None:
            kind = LABEL_FILTERS
            fetched = await _fetch_all(targets, _filters_for(kind, first, last), query, _MAX_OUTLINE_CHUNKS)
        chunks = _in_range(fetched.chunks, first, last, start)
        if start is None and not chunks and not fetched.failures and len(fetched.chunks) >= _MAX_OUTLINE_CHUNKS:
            fetched = await _fetch_all(targets, _filters_for(kind, first, last, 0), query, _MAX_OUTLINE_CHUNKS)
            chunks = _in_range(fetched.chunks, first, last, start)
        label = _locus_label(document, None, None, (first, last) if last is not None else (first, first))
        if fetched.failures and not chunks:
            logger.warning("read_passage: every fetch failed for %r", label, exc_info=fetched.failures[0])
            return await _miss(document, targets, _store_silent_message(label), outcome)
        if not chunks:
            outcome.hits = 0
        if not chunks and start is not None:
            return f"Nothing is left after that cursor in {document}: the read is complete."
        if not chunks:
            return await _miss(document, targets, _no_passage_message(document, None, None, span), outcome)

        ordered = await asyncio.to_thread(lambda: _without_overlap(_range_order(chunks)))
        kept, more = _within_budget(ordered, _MAX_READ_CHARS)
        capped = len(fetched.chunks) >= _MAX_OUTLINE_CHUNKS
        next_cursor = _next_cursor(kept, last, kind) if more or capped else None
        merged = _passage_result(kept, label)
        _count(outcome, len(kept), targets)
        formatted = await asyncio.to_thread(
            format_results,
            merged,
            label,
            notice=_target_notices(targets),
            trailer=_range_trailer(document, kept, first, last, next_cursor),
            reading_of=label,
        )
        logger.info("read_passage: %s returned %d chunk(s), cursor=%s", label, len(kept), bool(next_cursor))
        return formatted

    async def _outline(document: str, outcome: ActionOutcome) -> str:
        from knowledge_layer.search import format_results

        targets, refusal = await _resolve_or_refuse(document)
        if refusal:
            return refusal

        document = reading_label(document, targets)
        query = _fetch_query(document, None, None)
        _note_target(outcome, targets)
        outline = await outline_for(targets, query)
        entries = outline.entries
        if not outline.chunks:
            return await _opening_passages(document, targets, query, outline.failures, outcome)

        passages = _scope_chunks(outline.chunks)[:_MAX_PASSAGE_CHUNKS]
        _count(outcome, len(passages), targets)
        formatted = await asyncio.to_thread(
            format_results,
            _passage_result(passages, query),
            query,
            notice=_target_notices(targets),
            trailer=_outline_block(document, entries),
            reading_of=named(document),
        )
        logger.info("read_passage: %s outlined %d Punkt(e)", query, len(entries))
        return formatted

    async def _opening_passages(
        document: str, targets: list[PassageTarget], query: str, failures: list[BaseException], outcome: ActionOutcome
    ) -> str:
        from knowledge_layer.search import format_results

        whole = await _fetch_all(targets, _whole_document_filters, query, _MAX_OUTLINE_CHUNKS)
        fetched = whole.chunks
        broke = failures + whole.failures
        if not fetched and broke:
            logger.warning("read_passage: every outline fetch failed for %r", query, exc_info=broke[0])
            return await _miss(document, targets, _store_silent_message(query), outcome)
        if not fetched:
            outcome.hits = 0
            return await _miss(document, targets, _empty_document_message(document), outcome)

        merged = _passage_result(sorted(fetched, key=_clause_sort_key)[:_MAX_PASSAGE_CHUNKS], query)
        _count(outcome, len(merged.chunks), targets)
        formatted = await asyncio.to_thread(
            format_results,
            merged,
            query,
            notice=_target_notices(targets),
            trailer=_NO_CLAUSES_LINE,
            reading_of=named(document),
        )
        logger.info("read_passage: %s outlined %d opening chunk(s)", query, len(merged.chunks))
        return formatted

    yield FunctionInfo.from_fn(_read, input_schema=ReadPassageInput, description=_READ_PASSAGE_DESCRIPTION)


def _document_with_edition(document: str, edition: str | None) -> str:
    chosen = (edition or "").strip()
    if not chosen or not document or edition_of_title(document):
        return document
    prefix = "" if re.match(r"^(?:Ausgabe|Fassung|Stand)\b", chosen, re.IGNORECASE) else "Ausgabe "
    return f"{document}, {prefix}{chosen}"


def _session_collection() -> str | None:
    try:
        ctx = Context.get()
        return ctx.conversation_id if ctx else None
    except Exception:  # noqa: BLE001 — no context is a valid standalone run
        return None


def _passage_result(chunks: list[Any], query: str):
    from agent.knowledge.schema import RetrievalResult

    return RetrievalResult(chunks=chunks, query=query, backend="read_passage", success=True)


async def _addressed(
    targets: list[PassageTarget], clause: str | None, page: int | None, query: str, top_k: int
) -> tuple[Fetched, list[Any]]:
    fetched = await _fetch_all(targets, lambda target: _passage_filters(target, clause, page), query, top_k)
    return fetched, [chunk for chunk in fetched.chunks if _addresses(chunk, clause, page)]
