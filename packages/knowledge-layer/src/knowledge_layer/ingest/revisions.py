from __future__ import annotations

import json
import logging
from collections.abc import Callable
from collections.abc import Sequence
from dataclasses import dataclass
from types import SimpleNamespace
from typing import Any

from agent.knowledge.document_metadata_store import dismissed_revision_ids
from agent.knowledge.document_metadata_store import dismissed_revisions
from agent.knowledge.document_revisions import TITLE_BLOCK_CONFIDENCE
from agent.knowledge.document_revisions import RevisionDocument
from agent.knowledge.document_revisions import judge_revision
from agent.knowledge.document_revisions import summarize_change
from agent.knowledge.document_revisions import title_block_reason
from agent.knowledge.document_sheets import SheetFacts
from agent.knowledge.document_sheets import read_document_sheets
from agent.knowledge.title_block import compare_revisions
from agent.knowledge.title_block import document_key
from agent.knowledge.title_block import identifies_document
from agent.knowledge.title_block import newest_first
from agent.knowledge.title_block import normalise_revision_facts
from agent.knowledge.title_block import same_document
from knowledge_layer.revision_series import find_revision_series
from knowledge_layer.revision_series import parse_revision_name
from knowledge_layer.revision_series import revision_label
from knowledge_layer.revision_series import series_key_of

logger = logging.getLogger(__name__)

HELD_LOOKBACK_SECONDS = 30 * 24 * 3600


def revision_facts_from_documents(documents: Sequence[Any]) -> dict[str, Any] | None:
    readings: list[tuple[int, dict[str, Any]]] = []
    for document in documents:
        metadata = getattr(document, "metadata", None) or {}
        raw = metadata.get("drawing_data")
        if not raw:
            continue
        try:
            title_block = (json.loads(raw).get("document") or {}).get("title_block")
            page = int(metadata.get("page_label"))
        except AttributeError, TypeError, ValueError:
            continue
        facts = normalise_revision_facts({**title_block, "page": page}) if isinstance(title_block, dict) else None
        if facts:
            readings.append((page, facts))
    readings.sort(key=lambda reading: reading[0])
    identifying = next((facts for _, facts in readings if identifies_document(facts)), None)
    return identifying or (readings[0][1] if readings else None)


NAME_SERIES_CONFIDENCE = 0.9


def _open_to_link(older: Any, newer: Any) -> bool:
    if older.file_name == newer.file_name:
        return False
    return not older.superseded_by and not newer.superseded_by and older.file_name not in (newer.supersedes or ())


def _refused(newer: Any, older: Any) -> bool:
    return _refused_by(newer.revision_suggestion, older)


def _refused_by(suggestion: Any, older: Any) -> bool:
    older_id = getattr(older, "document_id", None)
    if older_id and older_id in dismissed_revision_ids(suggestion):
        return True
    return older.file_name in dismissed_revisions(suggestion)


def _older_of(older: Any) -> dict[str, str]:
    older_id = getattr(older, "document_id", None)
    return {"of": older.file_name, **({"of_id": older_id} if older_id else {})}


def _facts_only(row: Any) -> RevisionDocument:
    return RevisionDocument(file_name=row.file_name, revision_facts=row.revision_facts)


def _title_block_pair(rows: Sequence[Any]) -> list[tuple[Any, Any, dict[str, Any]]]:
    groups: dict[str, list[Any]] = {}
    for row in rows:
        key = document_key((row.revision_facts or {}).get("document_number"))
        if key is not None:
            groups.setdefault(key, []).append(row)
    pairs = []
    for members in groups.values():
        if len(members) < 2:
            continue
        ordered = newest_first(members, lambda row: row.revision_facts, lambda row: row.added_at or "")
        head = ordered[0]
        older = next(
            (
                row
                for row in ordered[1:]
                if compare_revisions(head.revision_facts, row.revision_facts) == 1 and _open_to_link(row, head)
            ),
            None,
        )
        if older is None or _refused(head, older):
            continue
        reason = title_block_reason(
            _facts_only(head),
            _facts_only(older),
        )
        suggestion = {
            **_older_of(older),
            "confidence": TITLE_BLOCK_CONFIDENCE,
            "reason": reason,
            "basis": "title_block",
        }
        pairs.append((head, older, suggestion))
    return pairs


def _sheets_disagree(newer: Any, older: Any) -> bool:
    if not same_document(newer.revision_facts, older.revision_facts):
        return False
    return compare_revisions(newer.revision_facts, older.revision_facts) in (-1, 0)


def _name_pairs(rows: Sequence[Any]) -> list[tuple[Any, Any, dict[str, Any]]]:
    pairs = []
    for series in find_revision_series(rows, filename=lambda row: row.file_name, created_at=lambda row: row.added_at):
        head = series.current
        older = next(
            (
                member
                for member in series.older
                if _open_to_link(member.item, head.item) and not _sheets_disagree(head.item, member.item)
            ),
            None,
        )
        if older is None or _refused(head.item, older.item):
            continue
        reason = f"Index/Datum im Dateinamen: {revision_label(head.revision)} nach {revision_label(older.revision)}"
        suggestion = {
            **_older_of(older.item),
            "confidence": NAME_SERIES_CONFIDENCE,
            "reason": reason,
            "basis": "name",
        }
        pairs.append((head.item, older.item, suggestion))
    return pairs


@dataclass(frozen=True)
class Held:
    ids: frozenset[str] = frozenset()
    names: frozenset[str] = frozenset()
    unidentified: frozenset[str] = frozenset()

    def holds(self, row: Any) -> bool:
        document_id = getattr(row, "document_id", None)
        if document_id:
            return document_id in self.ids or row.file_name in self.unidentified
        return row.file_name in self.names


def derive_suggestions(rows: Sequence[Any], held_documents: Callable[[], Held | None]) -> dict[str, dict[str, Any]]:
    if not _pairs(rows):
        return {}
    held = held_documents()
    if held is None:
        return {}
    visible = [row for row in rows if not held.holds(row)]
    return {
        getattr(newer, "document_id", None) or newer.file_name: suggestion for newer, _, suggestion in _pairs(visible)
    }


def _pairs(rows: Sequence[Any]) -> list[tuple[Any, Any, dict[str, Any]]]:
    by_block = _title_block_pair(rows)
    covered = {newer.file_name for newer, _, _ in by_block}
    pairs = by_block + [pair for pair in _name_pairs(rows) if pair[0].file_name not in covered]
    return [pair for pair in pairs if not _has_open_suggestion(pair[0])]


def _has_open_suggestion(row: Any) -> bool:
    stored = row.revision_suggestion or {}
    return bool(stored) and not stored.get("dismissed")


def revision_document(
    file_name: str,
    *,
    summary: str | None,
    doc_class: str | None,
    tags: Sequence[str] | None,
    revision_facts: dict[str, Any] | None = None,
) -> RevisionDocument:
    revision = parse_revision_name(file_name)
    return RevisionDocument(
        file_name=file_name,
        summary=summary or "",
        doc_class=doc_class,
        tags=tuple(tags or ()),
        revision=revision_label(revision) if revision is not None else None,
        series_key=series_key_of(file_name),
        revision_facts=revision_facts,
    )


def held_documents(collection: str) -> Held | None:
    try:
        from agent.knowledge import ingest_status_store

        in_flight = ingest_status_store.in_flight_documents([collection]).get(collection, [])
        jobs = ingest_status_store.collection_jobs(collection, HELD_LOOKBACK_SECONDS)
    except Exception:  # noqa: BLE001 — unknown holds nothing back, so nothing is sent
        logger.warning("Could not read the held files of %s; no Fassung suggestion", collection, exc_info=True)
        return None
    quarantined: dict[tuple[str, str | None], bool] = {}
    for job in jobs:
        document_id = ingest_status_store.job_document_id(job)
        for detail in job.file_details:
            quarantined[(detail.file_name, document_id)] = detail.screening == "quarantined"
    held = [*in_flight, *(key for key, is_held in quarantined.items() if is_held)]
    return Held(
        ids=frozenset(document_id for _name, document_id in held if document_id),
        names=frozenset(name for name, _document_id in held),
        unidentified=frozenset(name for name, document_id in held if not document_id),
    )


def read_rows(collection: str) -> list[Any]:
    try:
        from agent.knowledge import get_available_documents

        return list(get_available_documents(collection))
    except Exception:  # noqa: BLE001 — without rows there is nothing to compare, not a failed ingest
        logger.warning("Could not read the metadata rows of %s for Fassungen", collection, exc_info=True)
        return []


def previous_summary(rows: Sequence[Any], previous: Any) -> str | None:
    if previous is None:
        return None
    for row in rows:
        if previous.holds(row) and (row.summary or "").strip():
            return row.summary
    return None


def _is_own_row(row: Any, file_name: str, document_id: str | None) -> bool:
    row_id = getattr(row, "document_id", None)
    if document_id and row_id:
        return row_id == document_id
    return row.file_name == file_name


def _candidate_rows(file_name: str, rows: Sequence[Any], held: Held, document_id: str | None) -> list[Any]:
    own = next((row for row in rows if _is_own_row(row, file_name, document_id)), None)
    suggestion = own.revision_suggestion if own is not None else None
    return [
        row
        for row in rows
        if row.file_name != file_name
        and not row.superseded_by
        and (row.summary or "").strip()
        and not held.holds(row)
        and not _refused_by(suggestion, row)
    ]


def candidate_documents(
    file_name: str, rows: Sequence[Any], held: Held, *, document_id: str | None = None
) -> list[RevisionDocument]:
    return _revision_documents(_candidate_rows(file_name, rows, held, document_id))


def _revision_documents(rows: Sequence[Any]) -> list[RevisionDocument]:
    return [
        revision_document(
            row.file_name,
            summary=row.summary,
            doc_class=row.doc_class,
            tags=row.tags,
            revision_facts=row.revision_facts,
        )
        for row in rows
    ]


def _with_older_id(suggestion: dict[str, Any], candidates: Sequence[Any]) -> dict[str, Any]:
    named = [row for row in candidates if row.file_name == suggestion.get("of")]
    older_id = getattr(named[0], "document_id", None) if len(named) == 1 else None
    return {**suggestion, "of_id": older_id} if older_id else suggestion


def _looked(collection: str, sheet: Any, revision_facts: dict[str, Any] | None, candidates: Sequence[Any]) -> Any:
    if sheet is None or identifies_document(revision_facts):
        return None
    from knowledge_layer.ingest.sheet_match import match_sheet

    try:
        return match_sheet(sheet, candidates, collection)
    except Exception:  # noqa: BLE001 - the look is a suggestion; without it the judge reads as before
        logger.warning("Sheet match failed for %s", collection, exc_info=True)
        return None


def suggest_revision(
    collection: str,
    file_name: str,
    *,
    rows: Sequence[Any],
    summary: str,
    doc_class: str | None,
    tags: Sequence[str] | None,
    llm: Any,
    revision_facts: dict[str, Any] | None = None,
    document_id: str | None = None,
    sheet: Any = None,
) -> dict[str, Any] | None:
    held = held_documents(collection)
    if held is None:
        return None
    candidates = _candidate_rows(file_name, rows, held, document_id)
    if not candidates:
        return None
    verdict = _looked(collection, sheet, revision_facts, candidates) or judge_revision(
        revision_document(file_name, summary=summary, doc_class=doc_class, tags=tags, revision_facts=revision_facts),
        _revision_documents(candidates),
        llm,
    )
    if verdict is None:
        return None
    from agent.knowledge import set_document_revision_suggestion

    suggestion = _with_older_id(verdict.as_suggestion(), candidates)
    set_document_revision_suggestion(collection, file_name, suggestion, document_id=document_id)
    return suggestion


def record_change(
    collection: str,
    file_name: str,
    *,
    previous: str | None,
    summary: str,
    llm: Any,
    document_id: str | None = None,
) -> str | None:
    from agent.knowledge import set_document_change_summary

    change = None
    if previous:
        change = summarize_change(
            RevisionDocument(file_name=file_name, summary=previous),
            RevisionDocument(file_name=file_name, summary=summary),
            llm,
        )
    set_document_change_summary(collection, file_name, change, file_name if change else None, document_id=document_id)
    return change


def carried_links(preserved: dict[str, str]) -> tuple[str | None, dict[str, Any] | None]:
    link = preserved.get("superseded_by") or None
    raw = preserved.get("revision_suggestion")
    try:
        suggestion = json.loads(raw) if raw else None
    except ValueError:
        suggestion = None
    return link, suggestion if isinstance(suggestion, dict) else None


def confirm_revision(
    collection: str,
    file_name: str,
    older: str,
    *,
    summary: str,
    doc_class: str | None,
    tags: Sequence[str] | None,
    llm: Any,
    document_id: str | None = None,
    older_id: str | None = None,
    revision_facts: dict[str, Any] | None = None,
    sheets: Sequence[SheetFacts] = (),
    organization_id: str | None = None,
) -> bool:
    if _is_own_row(SimpleNamespace(file_name=older, document_id=older_id), file_name, document_id):
        return False
    from agent.knowledge import link_document_revision
    from agent.knowledge import set_document_change_summary
    from agent.knowledge.document_metadata_store import LinkOutcome

    outcome = link_document_revision(collection, older, file_name, older_id=older_id, newer_id=document_id)
    if outcome is not LinkOutcome.LINKED:
        logger.warning("Fassung chosen at upload: %s over %s in %s refused (%s)", file_name, older, collection, outcome)
        return False
    if llm is None:
        return True
    older_row = next((row for row in read_rows(collection) if _is_own_row(row, older, older_id)), None)
    if older_row is None:
        return True
    change = summarize_change(
        RevisionDocument(
            file_name=older_row.file_name,
            summary=older_row.summary or "",
            doc_class=older_row.doc_class,
            tags=tuple(older_row.tags or ()),
            revision_facts=getattr(older_row, "revision_facts", None),
            sheets=read_document_sheets(organization_id, getattr(older_row, "document_id", None) or older_id),
        ),
        RevisionDocument(
            file_name=file_name,
            summary=summary,
            doc_class=doc_class,
            tags=tuple(tags or ()),
            revision_facts=revision_facts,
            sheets=tuple(sheets),
        ),
        llm,
    )
    if change:
        set_document_change_summary(collection, file_name, change, older_row.file_name, document_id=document_id)
    return True


def record_revisions(
    collection: str,
    file_name: str,
    *,
    replaced: bool,
    rows: Sequence[Any],
    previous: str | None,
    summary: str,
    doc_class: str | None,
    tags: Sequence[str] | None,
    llm: Any,
    confirmed_older: str | None = None,
    revision_facts: dict[str, Any] | None = None,
    document_id: str | None = None,
    confirmed_older_id: str | None = None,
    sheet: Any = None,
    sheets: Sequence[SheetFacts] = (),
    organization_id: str | None = None,
) -> None:
    if (confirmed_older or confirmed_older_id) and confirm_revision(
        collection,
        file_name,
        confirmed_older or "",
        summary=summary,
        doc_class=doc_class,
        tags=tags,
        llm=llm,
        document_id=document_id,
        older_id=confirmed_older_id,
        revision_facts=revision_facts,
        sheets=sheets,
        organization_id=organization_id,
    ):
        return
    if replaced:
        record_change(collection, file_name, previous=previous, summary=summary, llm=llm, document_id=document_id)
        return
    suggest_revision(
        collection,
        file_name,
        rows=rows,
        summary=summary,
        doc_class=doc_class,
        tags=tags,
        llm=llm,
        revision_facts=revision_facts,
        document_id=document_id,
        sheet=sheet,
    )
