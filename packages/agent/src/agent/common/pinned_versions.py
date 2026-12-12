from __future__ import annotations

from collections.abc import Iterator
from contextlib import contextmanager
from contextvars import ContextVar
from typing import TYPE_CHECKING

if TYPE_CHECKING:
    from agent.common.plan_documents import PlanDocuments

_PINNED: ContextVar[dict[str, str]] = ContextVar("pinned_versions", default={})


def pinned_version(document_id: str | None) -> str | None:
    return _PINNED.get().get(document_id) if document_id else None


@contextmanager
def pin_versions(documents: PlanDocuments | None) -> Iterator[None]:
    pins = {
        doc.document_id: doc.version_id
        for doc in (documents.basis if documents else ())
        if doc.document_id and doc.version_id
    }
    token = _PINNED.set(pins)
    try:
        yield
    finally:
        _PINNED.reset(token)
