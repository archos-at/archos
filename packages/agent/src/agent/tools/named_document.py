from __future__ import annotations

from agent.common.estate_paths import is_draft_path
from agent.common.focus_file import get_focused_document_id
from agent.common.focus_file import get_focused_file_name

from .canvas.target import is_uuid
from .canvas.target import row_with_id
from .documents.draft_store import RUN_WORKSPACE
from .documents.draft_store import draft_path


def names_draft(document: str | None) -> bool:
    candidate = (document or "").strip()
    return candidate.startswith(RUN_WORKSPACE) or (candidate.startswith("/") and is_draft_path(candidate))


def announced_name(document: str | None) -> str | None:
    named = (document or "").strip()
    if names_draft(named):
        return draft_path(named)
    if named and not is_uuid(named):
        return named
    if not named or named == get_focused_document_id():
        return get_focused_file_name()
    from agent.knowledge.restricted_use import may_name

    row = row_with_id(named)
    return row.file_name if row is not None and may_name(row.collection) else None
