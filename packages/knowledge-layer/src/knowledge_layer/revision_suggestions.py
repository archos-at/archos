from __future__ import annotations

from collections.abc import Sequence
from typing import Any

from agent.knowledge.document_metadata_store import dismissed_revision_ids
from agent.knowledge.document_metadata_store import dismissed_revisions
from agent.knowledge.document_revisions import TITLE_BLOCK_CONFIDENCE
from agent.knowledge.document_revisions import RevisionDocument
from agent.knowledge.document_revisions import title_block_reason
from agent.knowledge.title_block import compare_revisions
from agent.knowledge.title_block import document_key
from agent.knowledge.title_block import newest_first
from agent.knowledge.title_block import same_document
from knowledge_layer.revision_series import find_revision_series
from knowledge_layer.revision_series import revision_label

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


def derive_suggestions(rows: Sequence[Any]) -> dict[str, dict[str, Any]]:
    return {getattr(newer, "document_id", None) or newer.file_name: suggestion for newer, _, suggestion in _pairs(rows)}


def _pairs(rows: Sequence[Any]) -> list[tuple[Any, Any, dict[str, Any]]]:
    by_block = _title_block_pair(rows)
    covered = {newer.file_name for newer, _, _ in by_block}
    pairs = by_block + [pair for pair in _name_pairs(rows) if pair[0].file_name not in covered]
    return [pair for pair in pairs if not _has_open_suggestion(pair[0])]


def _has_open_suggestion(row: Any) -> bool:
    stored = row.revision_suggestion or {}
    return bool(stored) and not stored.get("dismissed")
