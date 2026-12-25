from __future__ import annotations

import asyncio
import logging
import re
import time
from collections.abc import Sequence
from dataclasses import dataclass
from dataclasses import field
from dataclasses import replace
from typing import Any

from agent.common.estate_paths import MOUNT_ROOTS
from agent.common.estate_paths import SHELF_MOUNTS
from agent.common.estate_paths import EstatePath
from agent.common.estate_paths import PathRefused
from agent.common.estate_paths import mount_of_path
from agent.common.estate_paths import parse_estate_path
from agent.common.licensed_text import licensed_body
from agent.common.quoted_lines import one_line
from agent.common.quoted_lines import quote
from agent.common.source_records import SourceVersion
from knowledge_layer import stored_pages
from knowledge_layer.browse import MAX_CONTEXT_LINES
from knowledge_layer.browse import MAX_MATCH_CHUNKS
from knowledge_layer.browse import MAX_MATCH_PASSAGES
from knowledge_layer.browse import group_matches
from knowledge_layer.browse import phrase_pattern
from knowledge_layer.browse import stemmed_pattern
from knowledge_layer.browse import user_pattern
from knowledge_layer.chunk_positions import own_matches

from .backend import EstateFile
from .backend import ToolOutput
from .backend import _page_hit
from .backend import _render
from .backend import estate_file
from .backend import pages_label
from .decisions import grepped
from .glob import limited_to
from .narrowing import FilesByDocument
from .narrowing import Narrowing
from .narrowing import narrowing
from .narrowing import searched_files_of

logger = logging.getLogger(__name__)

OUTPUT_MODES: tuple[str, ...] = ("files_with_matches", "content", "count")
OUTPUT_MODE_REFUSED = '`output_mode` is "files_with_matches", "content" or "count".'

MAX_STORED_VERIFY = 20
STORED_VERIFY_SECONDS = 3.0

PASSAGE_CHARS = 2500
PASSAGE_LEAD = 600

MAX_LISTED_FILES = 50

MAX_CONTEXT_INDEX_LINES = 40

FOLDED = "case, ä/ae, ß/ss and hyphenation folded"


@dataclass
class DocumentMatches:
    collection: str
    file_name: str
    shelf: str | None
    file: EstateFile | None
    pages: dict[int | None, int] = field(default_factory=dict)
    texts: dict[int | None, str] = field(default_factory=dict)
    version: SourceVersion | None = None

    @property
    def occurrences(self) -> int:
        return sum(self.pages.values())

    @property
    def numbered(self) -> list[int]:
        return sorted(page for page in self.pages if page is not None)


@dataclass
class Gap:
    mount: str
    reason: str
    documents: int | None = None


@dataclass
class Query:
    pattern: str
    mode: str
    compiled: Any
    store_pattern: str
    phrases: list[str]
    stemmed: bool
    timeout: float | None


class GrepRefused(ValueError): ...


_TOO_COSTLY = (
    "`pattern` is too costly: the regex backtracks on a passage (nested repetition such as `(a+)+`), "
    "and the search was stopped. This is NOT a result, neither a hit nor a no. Rewrite it without "
    'nested repetition, or use mode="exact".'
)


def compile_query(pattern: str, mode: str, stemmed: bool) -> Query:
    from knowledge_layer.vector_store import USER_REGEX_TIMEOUT

    text = (pattern or "").strip()
    mode = (mode or "exact").strip().lower()
    if mode not in ("exact", "regex"):
        raise GrepRefused('`mode` is "exact" (the default, the pattern literally) or "regex" (a regular expression).')
    if mode == "regex":
        compiled, refusal = user_pattern(text)
        if compiled is None:
            raise GrepRefused(refusal.replace("`query`", "`pattern`"))
        return Query(text, mode, compiled, text, [text], False, USER_REGEX_TIMEOUT)
    if len(text) < 2 or not re.search(r"\w", text):
        raise GrepRefused("Provide a `pattern` of at least 2 characters: the word, number or phrase to find.")
    store = stemmed_pattern([text]) if stemmed else phrase_pattern([text])
    if store is None:
        raise GrepRefused("`pattern` is too long for a literal search: a word or a short phrase, not a sentence.")
    return Query(text, mode, re.compile(store), store, [text], bool(stemmed), None)


def scope_entries(entries: Sequence[Any], parsed: EstatePath | None) -> list[Any]:
    if parsed is None or parsed.mount is None:
        return list(entries)
    from knowledge_layer.browse import _entry_shelf

    return [entry for entry in entries if SHELF_MOUNTS.get(_entry_shelf(entry) or "") == parsed.mount]


def _mount_of_entry(entry: Any) -> str:
    from knowledge_layer.browse import _entry_shelf

    mount = SHELF_MOUNTS.get(_entry_shelf(entry) or "")
    return MOUNT_ROOTS[mount].rstrip("/") if mount else "the index"


async def search(
    backend: Any,
    pattern: str,
    *,
    path: str | None = None,
    glob: str | None = None,
    output_mode: str = "files_with_matches",
    max_count: int | None = None,
    mode: str = "exact",
    stemmed: bool = False,
    context: int = 0,
    retriever: Any = None,
) -> ToolOutput:
    from agent.common.action_outcome import ActionOutcome
    from agent.common.action_rows import ActionRow
    from agent.common.estate_paths import action_place
    from agent.common.turn_status import lane_tool_scope

    row = ActionRow("search", query=pattern, mode=(mode or "exact").strip().lower(), **action_place(path))
    outcome = ActionOutcome()
    try:
        with lane_tool_scope("grep"):
            result = (
                ToolOutput("")
                if mount_of_path(path) == "decisions"
                else await _search(
                    backend, pattern, path, glob, output_mode, max_count, mode, stemmed, context, retriever, outcome
                )
            )
            if result.status != "error":
                result = await _with_decisions(
                    backend, result, pattern, path, glob, output_mode, max_count, mode, stemmed, context, outcome
                )
    except GrepRefused as refusal:
        result = ToolOutput(str(refusal), status="error")
    except BaseException:
        row.finish("error")
        raise
    outcome.failed = outcome.failed or result.status == "error"
    outcome.settle(row, default="ok")
    return result


async def _with_decisions(
    backend: Any,
    result: ToolOutput,
    pattern: str,
    path: str | None,
    glob: str | None,
    output_mode: str,
    max_count: int | None,
    mode: str,
    stemmed: bool,
    context: int,
    outcome: Any,
) -> ToolOutput:
    if output_mode not in OUTPUT_MODES:
        return ToolOutput(OUTPUT_MODE_REFUSED, status="error")
    asked = _asked_query(pattern, path, mode, stemmed, context)
    if isinstance(asked, str):
        return ToolOutput(asked, status="error")
    query, around = asked
    beside = await backend.decisions_beside(
        path,
        lambda files: grepped(
            files, query, path=path, glob=glob, output_mode=output_mode, context=around, max_count=max_count
        ),
    )
    outcome.hits = (outcome.hits or 0) + beside.count if beside.count or not result.text else outcome.hits
    outcome.incomplete = outcome.incomplete or (beside.failed and bool(beside.text))
    text = "\n\n".join(part for part in (result.text, beside.text) if part)
    return replace(result, text=text, status="error" if beside.failed and not result.text else result.status)


def _asked_query(pattern: str, path: str | None, mode: str, stemmed: bool, context: int) -> tuple[Query, int] | str:
    try:
        lines = max(0, min(int(context or 0), MAX_CONTEXT_LINES))
        query = compile_query(pattern, mode, stemmed)
        parse_estate_path(path, directory=True)
    except (GrepRefused, PathRefused) as refusal:
        return str(refusal)
    except TypeError, ValueError:
        return f"`context` is a number of lines from 0 to {MAX_CONTEXT_LINES}."
    return query, lines


async def _search(
    backend: Any,
    pattern: str,
    path: str | None,
    glob: str | None,
    output_mode: str,
    max_count: int | None,
    mode: str,
    stemmed: bool,
    context: int,
    retriever: Any,
    outcome: Any,
) -> ToolOutput:
    if output_mode not in OUTPUT_MODES:
        return ToolOutput(OUTPUT_MODE_REFUSED, status="error")
    asked = _asked_query(pattern, path, mode, stemmed, context)
    if isinstance(asked, str):
        return ToolOutput(asked, status="error")
    query, context_lines = asked
    listable = await backend.listable_files(mount_of_path(path))
    parsed = limited_to(listable, path) if path and path.strip() not in ("", "/") else None
    if parsed is not None and parsed.mount is None:
        return ToolOutput(f'No place "{parsed.path}". `ls("/")` lists the places there are.', status="error")
    held = {file.row.key for file in listable}
    searchable = listable + [file for file in await _restricted_files(backend) if file.row.key not in held]
    versioned = await _versioned_search(backend, listable, parsed, query, output_mode, max_count, context_lines)
    if versioned is not None:
        return versioned
    narrowed, refusal = narrowing(searchable, listable, parsed, glob)
    if refusal:
        return ToolOutput(refusal, status="error")
    entries = scope_entries(backend.entries(), parsed)
    if narrowed is not None:
        entries = [entry for entry in entries if entry.collection in narrowed.files]
    where = parsed.path.rstrip("/") if parsed is not None else "every place"
    searched_files = searched_files_of(listable, parsed, narrowed)
    outcome.searched = len(searched_files)
    if not entries:
        return ToolOutput(_no_match(query, where, len(searched_files), []), status="ok")
    chunks, gaps = await _candidates(retriever, entries, query, backend.search_config, narrowed)
    if isinstance(chunks, ToolOutput):
        return chunks
    unsearched = {gap.mount for gap in gaps if gap.reason in ("failed", "unavailable")}
    searched_files = [file for file in searched_files if MOUNT_ROOTS[file.mount].rstrip("/") not in unsearched]
    outcome.searched = len(searched_files)
    outcome.incomplete = bool(gaps)
    matches = await _verify(chunks, query, searchable, backend)
    occurrences = sum(doc.occurrences for doc in matches)
    outcome.record(occurrences, documents=len(matches), collections=[doc.collection for doc in matches])
    if not matches:
        return ToolOutput(_no_match(query, where, len(searched_files), gaps), status="ok")
    from agent.knowledge.restricted_use import note_collections_read

    note_collections_read(doc.collection for doc in matches)
    head = _summary(query, where, matches, len(searched_files), gaps)
    if output_mode == "content":
        return await asyncio.to_thread(_content, head, matches, query, context_lines, max_count, gaps)
    return ToolOutput("\n".join([*head, *_file_lines(matches, output_mode, max_count), *_gap_lines(gaps), _next()]))


async def _versioned_search(
    backend: Any,
    listable: list[EstateFile],
    parsed: Any,
    query: Any,
    output_mode: str,
    max_count: int | None,
    context_lines: int,
) -> ToolOutput | None:
    if parsed is None or parsed.leaf is None or parsed.mount is None:
        return None
    from .glob import resolve_versioned

    resolution, version = resolve_versioned(listable, parsed)
    if version is None:
        return None
    if resolution.file is None:
        return ToolOutput(resolution.miss(parsed.path), status="error")
    return await _search_version(backend, resolution.file, version, query, output_mode, max_count, context_lines)


async def _search_version(
    backend: Any,
    file: EstateFile,
    version: Any,
    query: Query,
    output_mode: str,
    max_count: int | None,
    context_lines: int,
) -> ToolOutput:
    """An older or draft version is never in the index: search its stored pages, and say which version it was."""
    from agent.common.version_ref import version_line

    reader = getattr(backend, "_stored_reader", None) or stored_pages.read_stored
    try:
        text = await reader(file.row.collection, file.row.file_name, document_id=file.row.document_id, version=version)
    except stored_pages.StoredReadRefused as refusal:
        return ToolOutput(str(refusal), status="error")
    except Exception:  # noqa: BLE001 - a failed read is said to the model, never raised through grep
        logger.warning("grep: %s@%s could not be read", file.path, version.shown(), exc_info=True)
        text = None
    if text is None:
        return ToolOutput(f"{file.path}@{version.shown()} could not be read right now; try again.", status="error")
    doc = DocumentMatches(file.row.collection, file.row.file_name, file.row.shelf, file)
    doc.version = SourceVersion.of(text.served)
    for page in text.pages:
        found = _count(query, page.text)
        if found:
            doc.pages[page.number] = found
            doc.texts[page.number] = page.text
    where = f"{file.path}@{version.shown()}"
    served = version_line(file.row.file_name, text.served)
    if doc.pages:
        from agent.knowledge.restricted_use import note_collections_read

        note_collections_read([doc.collection])
    if not doc.pages:
        return ToolOutput("\n".join(line for line in (_no_match(query, where, 1, []), served) if line), status="ok")
    head = [*_summary(query, where, [doc], 1, []), *([served] if served else [])]
    if output_mode == "content":
        return await asyncio.to_thread(_content, head, [doc], query, context_lines, max_count, [])
    return ToolOutput("\n".join([*head, *_file_lines([doc], output_mode, max_count), _next()]))


async def _restricted_files(backend: Any) -> list[EstateFile]:
    from agent.knowledge.restricted_collections import is_restricted_collection

    from .backend import _rows_of

    entries = [entry for entry in backend.entries() if is_restricted_collection(entry.collection)]
    loader = getattr(backend, "_restricted_search_loader", None)
    rows = await (loader() if loader is not None else _rows_of(entries))
    files = [estate_file(row, restricted=True) for row in rows]
    return [file for file in files if file is not None]


async def _candidates(
    retriever: Any,
    entries: Sequence[Any],
    query: Query,
    search_config: Any,
    narrowed: Narrowing | None,
) -> tuple[list[Any] | ToolOutput, list[Gap]]:
    from knowledge_layer.browse import _collection_filter
    from knowledge_layer.browse import _entry_shelf
    from knowledge_layer.search import resolve_base_collection
    from knowledge_layer.vector_store import PatternTooCostly

    if retriever is None:
        from agent.knowledge.factory import get_active_retriever

        retriever = get_active_retriever()
    base = resolve_base_collection(search_config) if search_config is not None else ""
    options: dict[str, Any] = {"user_regex": True} if query.mode == "regex" else {}
    if query.stemmed:
        options["stem_phrases"] = list(query.phrases)

    async def one(entry: Any) -> list[Any] | None:
        filters = _collection_filter(
            entry.collection,
            base=base,
            caller_filters=None,
            files=None if narrowed is None else narrowed.names(entry.collection),
            left_out=() if narrowed is None else narrowed.left_out,
        )
        found = await retriever.find_text(
            entry.collection, query.store_pattern, filters=filters, limit=MAX_MATCH_CHUNKS, **options
        )
        for chunk in found or ():
            chunk.metadata.setdefault("collection", entry.collection)
            if (shelf := _entry_shelf(entry)) is not None:
                chunk.metadata.setdefault("shelf", shelf)
        return found

    results = await asyncio.gather(*(one(entry) for entry in entries), return_exceptions=True)
    chunks: list[Any] = []
    gaps: list[Gap] = []
    answered = 0
    for entry, result in zip(entries, results, strict=True):
        mount = _mount_of_entry(entry)
        if isinstance(result, PatternTooCostly):
            if not result.scan:
                raise GrepRefused(_TOO_COSTLY)
            gaps.append(Gap(mount, "deadline"))
            continue
        if isinstance(result, BaseException):
            logger.warning("grep: a collection's scan failed (%s)", type(result).__name__)
            gaps.append(Gap(mount, "failed"))
            continue
        if result is None:
            gaps.append(Gap(mount, "unavailable"))
            continue
        answered += 1
        chunks.extend(result)
        if len(result) >= MAX_MATCH_CHUNKS:
            gaps.append(Gap(mount, "capped"))
    if not answered and gaps and all(gap.reason in ("failed", "unavailable") for gap in gaps):
        return ToolOutput(
            "The full-text search could not be read just now. This is NOT a no: nothing was searched. "
            "Try again, or use `knowledge_search`.",
            status="error",
        ), []
    return chunks, _merged(gaps)


def _merged(gaps: list[Gap]) -> list[Gap]:
    seen: dict[tuple[str, str], Gap] = {}
    for gap in gaps:
        seen.setdefault((gap.mount, gap.reason), gap)
    return list(seen.values())


async def _verify(
    chunks: list[Any], query: Query, searchable: Sequence[EstateFile], backend: Any
) -> list[DocumentMatches]:
    try:
        docs = _matched_documents(chunks, query, searchable)
    except TimeoutError:
        raise GrepRefused(_TOO_COSTLY) from None
    return docs if query.stemmed else await _verify_on_stored(docs, query, backend)


def _matched_documents(chunks: list[Any], query: Query, searchable: Sequence[EstateFile]) -> list[DocumentMatches]:
    files = FilesByDocument(searchable)
    groups = group_matches(
        chunks, query.compiled, timeout=query.timeout, store_decides=query.stemmed, collect_strings=False
    )
    docs: list[DocumentMatches] = []
    for group in groups:
        doc = DocumentMatches(
            collection=group.collection,
            file_name=group.file_name,
            shelf=group.shelf,
            file=files.of(group.collection, group.document_id, group.file_name),
            version=_indexed_version(group.chunks, group.shelf),
        )
        for chunk in group.chunks:
            own = group.own.get(chunk.chunk_id)
            count = sum(1 for _ in own_matches(own, query.compiled, query.timeout)) if own is not None else 0
            page = chunk.page_number if getattr(chunk, "page_number", None) else None
            doc.pages[page] = doc.pages.get(page, 0) + max(count, 1 if query.stemmed else 0)
            if own is not None:
                text = (own.text[: own.repeat_start] + own.text[own.repeat_end :]).strip()
                doc.texts[page] = f"{doc.texts[page]}\n\n{text}" if page in doc.texts else text
        doc.pages = {page: n for page, n in doc.pages.items() if n}
        if doc.pages:
            docs.append(doc)
    return docs


def _indexed_version(chunks: Sequence[Any], shelf: object) -> SourceVersion | None:
    versions = {SourceVersion.indexed(getattr(chunk, "metadata", None), shelf) for chunk in chunks}
    return versions.pop() if len(versions) == 1 else None


async def _verify_on_stored(docs: list[DocumentMatches], query: Query, backend: Any) -> list[DocumentMatches]:
    deadline = time.monotonic() + STORED_VERIFY_SECONDS
    reader = getattr(backend, "_stored_reader", None) or stored_pages.read_stored
    candidates = [doc for doc in docs if doc.file is not None and doc.file.paged][:MAX_STORED_VERIFY]

    async def recount(doc: DocumentMatches) -> None:
        remaining = deadline - time.monotonic()
        if remaining <= 0:
            return
        try:
            document_id = doc.file.row.document_id if doc.file is not None else None
            text = await asyncio.wait_for(reader(doc.collection, doc.file_name, document_id=document_id), remaining)
        except Exception:  # noqa: BLE001 - verification on the chunks stands
            return
        if text is None or not text.pages:
            return
        pages: dict[int | None, int] = {}
        texts: dict[int | None, str] = {}
        for page in text.pages:
            try:
                found = _count(query, page.text)
            except GrepRefused:
                return
            if found:
                pages[page.number] = found
                texts[page.number] = page.text
        doc.pages, doc.texts = pages, texts
        doc.version = SourceVersion.of(getattr(text, "served", None))

    await asyncio.gather(*(recount(doc) for doc in candidates))
    return [doc for doc in docs if doc.pages]


def _count(query: Query, text: str) -> int:
    if query.timeout is None:
        return sum(1 for match in query.compiled.finditer(text) if match.end() > match.start())
    try:
        return sum(1 for match in query.compiled.finditer(text, timeout=query.timeout) if match.end() > match.start())
    except TimeoutError:
        raise GrepRefused(_TOO_COSTLY) from None


def _display_path(doc: DocumentMatches) -> str:
    if doc.file is not None:
        return one_line(doc.file.path)
    from agent.common.estate_paths import estate_path

    return one_line(estate_path(doc.shelf, None, doc.file_name) or doc.file_name)


def _pages_text(doc: DocumentMatches) -> str:
    numbered = doc.numbered
    return f"p.{pages_label(numbered)}" if numbered else "no pages"


def _summary(
    query: Query, where: str, docs: Sequence[DocumentMatches], searched: int, gaps: Sequence[Gap]
) -> list[str]:
    kind = "regex" if query.mode == "regex" else "exact"
    total = sum(doc.occurrences for doc in docs)
    folded = "" if query.mode == "regex" else f"; {FOLDED}"
    incomplete = "; INCOMPLETE, see below" if any(gap.reason != "capped" for gap in gaps) else ""
    return [
        f'grep ({kind}) "{query.pattern}" in {where}: {total} occurrence{"" if total == 1 else "s"} in '
        f"{len(docs)} file{'' if len(docs) == 1 else 's'} ({searched} files searched{folded}{incomplete})"
    ]


def _file_lines(docs: Sequence[DocumentMatches], output_mode: str, max_count: int | None) -> list[str]:
    limit = min(MAX_LISTED_FILES, max_count) if max_count else MAX_LISTED_FILES
    lines = []
    for doc in docs[:limit]:
        if output_mode == "count":
            lines.append(f"{_display_path(doc)}: {doc.occurrences}")
        else:
            lines.append(f"{_display_path(doc)}: {doc.occurrences}× {_pages_text(doc)}")
    if len(docs) > limit:
        lines.append(f"… {len(docs) - limit} more files with a match: narrow the path or the pattern.")
    return lines


def _gap_lines(gaps: Sequence[Gap]) -> list[str]:
    words = {
        "deadline": "not searched to the end (the regex scan ran out of time)",
        "failed": "not searched (the store did not answer)",
        "unavailable": "not searched (no full-text index here)",
        "capped": f"searched until {MAX_MATCH_CHUNKS} matching passages; there may be more",
    }
    lines = [f"incomplete: {gap.mount} {words.get(gap.reason, gap.reason)}." for gap in gaps]
    if any(gap.reason != "capped" for gap in gaps):
        lines.append("An incomplete search is NOT a no for what was not searched.")
    return lines


def _next() -> str:
    return (
        'An index, not a source: `read_file` the pages to cite them, or `grep` with output_mode="content" for '
        "citable passages."
    )


def _no_match(query: Query, where: str, searched: int, gaps: Sequence[Gap]) -> str:
    if any(gap.reason != "capped" for gap in gaps):
        return "\n".join(
            [
                f'No match for "{query.pattern}" in what could be searched of {where} ({searched} files).',
                *_gap_lines(gaps),
            ]
        )
    return (
        f'No match for "{query.pattern}" in {searched} files of {where}. A solid no for the WORDING, not the '
        "topic: `knowledge_search` finds it by meaning."
    )


def _window(text: str, query: Query) -> tuple[str, bool]:
    if len(text) <= PASSAGE_CHARS:
        return text, False
    first = next(iter(query.compiled.finditer(text)), None) if query.timeout is None else None
    start = max(0, (first.start() if first is not None else 0) - PASSAGE_LEAD)
    return text[start : start + PASSAGE_CHARS], True


def _content(
    head: list[str],
    docs: Sequence[DocumentMatches],
    query: Query,
    context: int,
    max_count: int | None,
    gaps: Sequence[Gap],
) -> ToolOutput:
    limit = min(MAX_MATCH_PASSAGES, max_count) if max_count else MAX_MATCH_PASSAGES
    picked: list[tuple[DocumentMatches, int | None]] = []
    depth = 0
    queues = [sorted(doc.pages, key=lambda page: page or 0) for doc in docs]
    while len(picked) < limit and any(depth < len(queue) for queue in queues):
        for doc, queue in zip(docs, queues, strict=True):
            if depth < len(queue) and len(picked) < limit:
                picked.append((doc, queue[depth]))
        depth += 1
    hits = []
    for doc, page in picked:
        file = doc.file
        text = doc.texts.get(page, "")
        if file is None or not text:
            continue
        body, cut = _window(text, query)
        page_obj = stored_pages.Page(number=page or 0, text=body, source="text_layer")
        hit = _page_hit(file, page_obj, budget=PASSAGE_CHARS, paged=page is not None, version=doc.version)
        hits.append(hit.model_copy(update={"body_truncated": cut}) if cut else hit)
    lines = [*head, *_file_lines(docs, "files_with_matches", max_count), *_gap_lines(gaps)]
    trailer = _context_index(picked, query, context)
    if not hits:
        return ToolOutput("\n".join([*lines, _next()]))
    return _render(tuple(hits), preamble="\n".join(lines), notices=[], trailer=trailer, tool="grep")


def _on_line(query: Query, line: str) -> bool:
    try:
        return _count(query, line) > 0
    except GrepRefused:
        return False


def _around(doc: DocumentMatches, page: int | None, query: Query, context: int) -> list[str]:
    lines = doc.texts.get(page, "").split("\n")
    return [
        "\n".join(lines[max(0, number - context) : number + context + 1])
        for number, line in enumerate(lines)
        if _on_line(query, line)
    ]


def _quoted_around(doc: DocumentMatches, page: int | None, query: Query, context: int) -> list[str]:
    found = _around(doc, page, query, context) if doc.texts.get(page) else []
    if not found:
        return []
    licence = doc.file.licence if doc.file is not None else None
    if licence is not None and licence.licensed:
        found = [licensed_body("\n".join(found), licence)]
    where = f"{_display_path(doc)}#page={page}:" if page is not None else f"{_display_path(doc)}:"
    return [line for lines in found for line in (where, *quote(lines).split("\n"))]


def _context_index(picked: Sequence[tuple[DocumentMatches, int | None]], query: Query, context: int) -> str:
    out: list[str] = []
    for doc, page in picked:
        if len(out) >= MAX_CONTEXT_INDEX_LINES:
            break
        out.extend(_quoted_around(doc, page, query, context))
    if not out:
        return ""
    shown = "\n".join(out[:MAX_CONTEXT_INDEX_LINES])
    return f"Lines around the matches:\n{shown}\nCite the passages above, not these lines."
