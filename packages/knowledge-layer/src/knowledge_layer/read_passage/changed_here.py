from __future__ import annotations

import asyncio
import logging
import re
from collections.abc import Sequence
from dataclasses import dataclass
from typing import Any

from agent.common.change_marks import stored_against
from agent.common.change_marks import stored_marks
from agent.common.clause_labels import shown_clause
from agent.common.door_calls import PASSAGE_READ
from agent.common.door_calls import door_call

from .change_summary import EDITORIAL_ONLY
from .change_summary import MAX_QUOTED_RUNS
from .change_summary import is_new
from .change_summary import what_changed
from .fetch import _fetch_all
from .models import PassageTarget
from .moved_text import compared
from .outline import _addresses
from .outline import _whole_document_filters
from .ranges import _passage_filters
from .targets import _document_id
from .targets import _documents_in

logger = logging.getLogger("knowledge_layer.read_passage.tool")

_CHANGE_LIST_PREFIX = re.compile(r"^änderungen zu\s+", re.IGNORECASE)
_NOT_WORD = re.compile(r"\W+")
_EDITION_WORDS = re.compile(
    r"\b(?:Ausgabe|Fassung|Stand|Jänner|Januar|Februar|März|April|Mai|Juni|Juli|August|September|Oktober|November"
    r"|Dezember|(?:19|20)\d\d)\b",
    re.IGNORECASE,
)
_YEAR = re.compile(r"(?:19|20)\d\d")
_MAX_CLAUSE_CHUNKS = 40
_MAX_EDITION_CHUNKS = 600
OUR_COMPARISON = "Our comparison of the two wordings, not the publisher's marks"


async def changed_here(targets: Sequence[PassageTarget], clause: str | None) -> str:
    from agent.common.source_kinds import Shelf

    if not clause:
        return ""
    for target in (target for target in targets if target.shelf == str(Shelf.BASE)):
        rows = await _documents_in(target.collection)
        listed = change_list_of(target, rows)
        if listed is not None:
            return await _changed_line(listed, clause, earlier_edition(target, rows))
    return ""


def change_list_of(target: PassageTarget, rows: Sequence[Any]) -> PassageTarget | None:
    from agent.knowledge.doc_class_vocabulary import is_change_doc_class

    edition = _key(_title(target.file_name, target.title))
    if not edition or is_change_doc_class(_doc_class(target.file_name, None)):
        return None
    for row in rows:
        file_name = str(getattr(row, "file_name", "") or "")
        title = _title(file_name, getattr(row, "display_title", None))
        listing = _CHANGE_LIST_PREFIX.match(title)
        if listing and is_change_doc_class(_doc_class(file_name, row)) and _key(title[listing.end() :]) == edition:
            return PassageTarget(
                target.collection,
                file_name,
                target.shelf,
                document_id=_document_id(row),
                title=title,
            )
    return None


def earlier_edition(target: PassageTarget, rows: Sequence[Any]) -> PassageTarget | None:
    from agent.knowledge.doc_class_vocabulary import is_change_doc_class

    title = _title(target.file_name, target.title)
    listing = _CHANGE_LIST_PREFIX.match(title)
    title = title[listing.end() :] if listing else title
    work, year = _work(title), _year(title)
    if not work or not year:
        return None
    editions = []
    for row in rows:
        file_name = str(getattr(row, "file_name", "") or "")
        named = _title(file_name, getattr(row, "display_title", None))
        if not is_change_doc_class(_doc_class(file_name, row)) and _work(named) == work and 0 < _year(named) < year:
            editions.append((_year(named), file_name, named, row))
    if not editions:
        return None
    _year_of, file_name, named, row = max(editions, key=lambda edition: edition[0])
    return PassageTarget(target.collection, file_name, target.shelf, document_id=_document_id(row), title=named)


def _work(title: str) -> str:
    return _key(_EDITION_WORDS.sub(" ", title))


def _year(title: str) -> int:
    return max((int(year) for year in _YEAR.findall(title)), default=0)


@dataclass(frozen=True)
class _Marked:
    against: str
    said: str
    call: str
    compared: tuple[str, ...] = ()
    new: bool = False
    compared_against: str = ""

    def worded(self) -> str:
        marked = self.said
        if self.compared and marked.startswith(EDITORIAL_ONLY):
            marked = "the change list marks only editorial changes, yet the wording differs as our comparison shows"
        said = f"changed against {self.against}: {marked}." if marked else ""
        if self.new:
            said = f"is new since {self.against}: the change list marks the whole Punkt as new content."
        listed = "; ".join(self.compared)
        ours = f"{OUR_COMPARISON}, against {self.compared_against}: {listed}." if self.compared else ""
        return " ".join(part for part in (said, ours) if part)


async def _changed_line(listed: PassageTarget, clause: str, earlier: PassageTarget | None) -> str:
    marked = await _marked(listed, clause, MAX_QUOTED_RUNS, earlier)
    if marked is None:
        return ""
    worded = marked.worded()
    return f"{worded[:1].upper()}{worded[1:]} The change list marks each change: {marked.call}"


async def changed_among(chunks: Sequence[Any], shown: int) -> str:
    from agent.common.source_kinds import Shelf

    wanted: dict[tuple[str, str, str], None] = {}
    for chunk in chunks[:shown]:
        metadata = getattr(chunk, "metadata", None) or {}
        clause, collection = str(metadata.get("clause_id") or ""), str(metadata.get("collection") or "")
        if clause and collection and metadata.get("shelf") == str(Shelf.BASE):
            wanted.setdefault((collection, str(getattr(chunk, "file_name", "") or ""), clause))
    collections = list(dict.fromkeys(collection for collection, _file, _clause in wanted))
    listings = dict(zip(collections, await asyncio.gather(*map(_documents_in, collections)), strict=True))
    editions: dict[str, asyncio.Future[list[Any]]] = {}
    lines = await asyncio.gather(*(_changed_hit(listings[at[0]], *at, editions) for at in wanted))
    return "\n".join(line for line in lines if line)


async def _changed_hit(
    rows: Sequence[Any], collection: str, file_name: str, clause: str, editions: dict[str, asyncio.Future[list[Any]]]
) -> str:
    from agent.common.quoted_lines import named

    row = next((row for row in rows if getattr(row, "file_name", None) == file_name), None)
    title = _title(file_name, getattr(row, "display_title", None))
    target = PassageTarget(collection, file_name, None, title=title)
    listed = change_list_of(target, rows)
    earlier = earlier_edition(target, rows)
    marked = await _marked(listed, clause, 1, earlier, editions) if listed is not None else None
    if marked is None:
        return ""
    return f"{shown_clause(clause)} of {named(title)} {marked.worded()} Marked: {marked.call}"


async def _marked(
    listed: PassageTarget,
    clause: str,
    quoted: int,
    earlier: PassageTarget | None,
    editions: dict[str, asyncio.Future[list[Any]]] | None = None,
) -> _Marked | None:
    editions = {} if editions is None else editions
    reads = _clause_chunks(listed, clause), _edition(earlier, editions), _edition(listed, editions)
    chunks, before, edition = await asyncio.gather(*reads)
    said = what_changed(chunks, quoted)
    ours = compared(before, chunks, edition=edition).get(clause, [])
    if not said and not ours:
        return None
    read = [chunk for chunk in chunks if stored_marks(chunk.metadata) is not None]
    compared_against = named_title(earlier) if earlier is not None else ""
    against = stored_against(read[0].metadata) if read else compared_against
    document = listed.document_id or listed.title or listed.file_name
    call = door_call(PASSAGE_READ, document=document, clause=clause, changes=True)
    return _Marked(against, said or "", call, tuple(ours), is_new(chunks), compared_against)


def _edition(target: PassageTarget | None, editions: dict[str, asyncio.Future[list[Any]]]) -> asyncio.Future[list[Any]]:
    key = f"{target.collection}/{target.file_name}" if target is not None else ""
    if key not in editions:
        editions[key] = asyncio.ensure_future(_whole_edition(target))
    return editions[key]


async def _whole_edition(target: PassageTarget | None) -> list[Any]:
    if target is None:
        return []
    fetched = await _fetch_all([target], _whole_document_filters, f"wording of {target.title}", _MAX_EDITION_CHUNKS)
    return list(fetched.chunks)


async def _clause_chunks(target: PassageTarget, clause: str) -> list[Any]:
    fetched = await _fetch_all(
        [target], lambda each: _passage_filters(each, clause, None), f"changes in {clause}", _MAX_CLAUSE_CHUNKS
    )
    if fetched.failures:
        logger.warning("%s was not read for %s", target.file_name, clause, exc_info=fetched.failures[0])
    return [chunk for chunk in fetched.chunks if _addresses(chunk, clause, None)]


async def wording_trailer(targets: Sequence[PassageTarget], changed: Sequence[Any], against: str | None) -> str:
    from agent.common.source_kinds import Shelf

    listed = next((target for target in targets if target.shelf == str(Shelf.BASE)), None)
    if listed is None or not changed:
        return ""
    earlier = earlier_edition(listed, await _documents_in(listed.collection))
    if earlier is None or not same_edition(against or "", earlier):
        return ""
    before, edition = await asyncio.gather(_whole_edition(earlier), _whole_edition(listed))
    found = compared(before, changed, missed_only=True, edition=edition, removed_clauses=False)
    if not found:
        return ""
    listed_lines = "\n".join(f"- {shown_clause(clause)}: {'; '.join(said)}" for clause, said in found.items())
    head = f"{OUR_COMPARISON}, against {named_title(earlier)}: differences the content marks do not show"
    return f"{head} (a deletion never shows in a change list):\n{listed_lines}"


def same_edition(against: str, earlier: PassageTarget) -> bool:
    named = _year(against)
    return named == 0 or named == _year(_title(earlier.file_name, earlier.title))


def named_title(target: PassageTarget) -> str:
    from agent.common.quoted_lines import named

    return named(target.title or target.file_name)


def _title(file_name: str, stored: Any) -> str:
    from agent.common.norm_registry import guess_display_title

    return str(stored or "").strip() or guess_display_title(file_name) or ""


def _doc_class(file_name: str, row: Any) -> str:
    from agent.common.norm_registry import guess_doc_class

    return str(getattr(row, "doc_class", "") or "") or guess_doc_class(file_name)


def _key(title: str) -> str:
    return _NOT_WORD.sub(" ", title.casefold()).strip()
