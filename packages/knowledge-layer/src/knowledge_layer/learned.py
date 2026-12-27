from __future__ import annotations

import logging
from enum import StrEnum
from typing import Any

from agent.common.files_contract import Capture
from agent.common.files_contract import Coverage
from agent.common.files_contract import Document
from agent.common.files_contract import DocumentFacts
from agent.common.files_contract import DocumentFailed
from agent.common.files_contract import DocumentHeld
from agent.common.files_contract import DocumentKept
from agent.common.files_contract import DocumentSearchable
from agent.knowledge import learned_revisions
from agent.knowledge.leader_lock import keyed_lock

logger = logging.getLogger(__name__)

PASSAGES_READ = 4096
REASONS = ("render_cap", "vision_failed", "transcription_failed", "transcription_cap")
SETTLED_UNREAD = (DocumentHeld, DocumentFailed, DocumentKept)


class Outcome(StrEnum):
    WRITTEN = "written"
    REMOVED = "removed"
    STALE = "stale"
    UNSETTLED = "unsettled"


class NotWritten(RuntimeError): ...


def apply(document: Document, organization_id: str | None = None) -> Outcome:
    from agent.knowledge.factory import unregister_summary

    with keyed_lock(f"learned:{document.id}"):
        before = learned_revisions.last_applied(document.id)
        if before is not None and before.covers(document.revision, document.changed):
            return Outcome.STALE
        if before is not None and before.collection != document.scope:
            unregister_summary(before.collection, before.file_name, document_id=document.id)
        previous = _previous_summary(document, before)
        outcome = _settled(document)
        read = document.file if outcome is Outcome.WRITTEN else (before.file if before is not None else None)
        kept = before.previous_summary if before is not None and before.file == read else None
        learned_revisions.record(
            document.id,
            document.scope,
            document.name,
            document.revision,
            document.changed,
            learned_revisions.applied_state(document.state, document.searchable_passages),
            read,
            previous if previous is not None else kept,
        )
    if isinstance(document, DocumentSearchable) and outcome is Outcome.WRITTEN and not _is_corpus(document.scope):
        _after_read(document, before, organization_id)
    return outcome


def _previous_summary(document: Document, before: learned_revisions.Applied | None) -> str | None:
    from agent.knowledge.factory import get_documents

    if document.state != "searchable" or before is None or before.file in (None, document.file):
        return None
    rows = get_documents(before.collection, [], document_ids=[document.id])
    return next((row.summary for row in rows if (row.summary or "").strip()), None)


def _after_read(
    document: DocumentSearchable, before: learned_revisions.Applied | None, organization_id: str | None
) -> None:
    from knowledge_layer.after_read import after_read
    from knowledge_layer.after_read import start

    step = after_read(document, before, organization_id)
    if step is not None:
        start(step)


def _settled(document: Document) -> Outcome:
    from agent.knowledge.factory import unregister_summary

    if document.state == "forgotten":
        unregister_summary(document.scope, document.name, permanent=True, document_id=document.id)
        return Outcome.REMOVED
    if not isinstance(document, (DocumentSearchable, *SETTLED_UNREAD)):
        return Outcome.UNSETTLED
    if isinstance(document, DocumentSearchable) and _write(document):
        return Outcome.WRITTEN
    unregister_summary(document.scope, document.name, document_id=document.id)
    return Outcome.REMOVED


def _write(document: DocumentSearchable) -> bool:
    from agent.knowledge.document_classification import MAX_TAGS
    from agent.knowledge.factory import adopt_document_id
    from agent.knowledge.factory import register_summary
    from agent.knowledge.factory import set_document_added_at
    from agent.knowledge.factory import set_document_capture
    from agent.knowledge.factory import set_document_folder_path
    from agent.knowledge.factory import set_document_page_count
    from agent.knowledge.factory import set_document_provenance
    from agent.knowledge.factory import set_document_reading
    from agent.knowledge.factory import set_document_revision_facts
    from agent.knowledge.title_block import normalise_revision_facts

    scope, name, key = document.scope, document.name, {"document_id": document.id}
    learned = document.learned
    understood = learned.document.facts if learned is not None and learned.document is not None else None
    passages = _passages(scope, name, document.id)
    summary = _summary(understood, passages)
    if not summary:
        return False
    corpus = _is_corpus(scope)
    if corpus:
        adopt_document_id(scope, name, document.id)
    tags = [understood.tag, *understood.disciplines][:MAX_TAGS] if understood is not None else None
    register_summary(scope, name, summary, tags=tags, topics=understood.topics if understood else None, **key)
    _write_person_facts(document)
    _write_mail_facts(document)
    if document.reading.facts.added is not None:
        set_document_added_at(scope, name, document.reading.facts.added, **key)
    pages = document.pages or (learned.coverage.pages if learned is not None else None)
    if not set_document_page_count(scope, name, pages or None, **key):
        raise NotWritten(f"the row of document {document.id} in {scope} was not written")
    sheet = normalise_revision_facts(learned.sheet.model_dump()) if learned and learned.sheet else None
    set_document_revision_facts(scope, name, sheet, **key)
    set_document_capture(scope, name, _capture(learned.capture if learned is not None else None), **key)
    dossier = _dossier(understood)
    set_document_reading(
        scope,
        name,
        dossier=dossier,
        references=_references(passages, dossier),
        coverage=_coverage(learned.coverage) if learned is not None else None,
        **key,
    )
    _write_doc_class(document, understood, corpus)
    set_document_folder_path(scope, name, document.folder.strip() or None, **key)
    set_document_provenance(scope, name, _provenance(document), **key)
    if corpus:
        _default_display_title(scope, name, document.id)
    return True


def _write_person_facts(document: Document) -> None:
    from agent.knowledge.factory import set_document_tags_by_person
    from agent.knowledge.factory import set_document_topics_by_person

    person, key = document.reading.facts, {"document_id": document.id}
    if person.tags is not None:
        set_document_tags_by_person(document.scope, document.name, person.tags, **key)
    if person.topics is not None:
        set_document_topics_by_person(document.scope, document.name, person.topics, **key)


def _write_mail_facts(document: Document) -> None:
    from agent.knowledge.factory_mail import set_document_mail_origin
    from agent.knowledge.factory_mail import set_document_mail_thread

    facts, key = document.reading.facts, {"document_id": document.id}
    thread, origin = facts.mail_thread, facts.mail_origin
    declared_without_them = facts.filed_mail and thread is None and origin is None
    if declared_without_them:
        return
    set_document_mail_thread(document.scope, document.name, thread.model_dump() if thread else None, **key)
    set_document_mail_origin(document.scope, document.name, origin.model_dump() if origin else None, **key)


def _capture(photo: Capture | None) -> dict[str, Any] | None:
    if photo is None:
        return None
    position = photo.position.model_dump() if photo.position is not None else {}
    told = {"captured_at": photo.captured_at, **position, "camera": photo.camera}
    return {fact: value for fact, value in told.items() if value is not None} or None


def _is_corpus(scope: str) -> bool:
    from knowledge_layer.vector_store import Physical
    from knowledge_layer.vector_store import physical_for_scope

    return physical_for_scope(scope) is Physical.CORPUS


def _passages(scope: str, name: str, document_id: str) -> list[Any]:
    from agent.knowledge.base import READING_ORDER
    from knowledge_layer.vector_store import document_chunks
    from knowledge_layer.vector_store import fetch
    from knowledge_layer.vector_store import reading_for_maintenance

    with reading_for_maintenance():
        return fetch(scope, document_chunks(name, document_id), PASSAGES_READ, READING_ORDER)


def _summary(understood: DocumentFacts | None, passages: list[Any]) -> str | None:
    from agent.knowledge.document_classification import fallback_summary_from_text

    stated = " ".join(understood.summary.split()) if understood is not None else ""
    if stated:
        return stated
    texts = [hit.text for hit in passages if hit.text]
    if not texts:
        return None
    return fallback_summary_from_text(f"{texts[0]}\n{texts[-1]}" if len(texts) > 1 else texts[0])


def _dossier(understood: DocumentFacts | None) -> dict[str, Any] | None:
    from pydantic import ValidationError

    from agent.knowledge.dossier import DossierReply
    from agent.knowledge.dossier import dossier_record

    if understood is None:
        return None
    try:
        reply = DossierReply.model_validate(
            {
                "document_type": understood.document_type,
                "title": understood.title,
                "summary": understood.summary,
                "parties": [party.model_dump() for party in understood.parties],
                "dates": [{"kind": entry.kind, "date": entry.date} for entry in understood.dates],
                "place": understood.place.model_dump(),
                "facts": [fact.model_dump() for fact in understood.facts],
            }
        )
    except ValidationError as exc:
        logger.warning("The file service's document facts do not fit the dossier (%d errors)", exc.error_count())
        return None
    return dossier_record(reply)


def _page(label: Any) -> int | None:
    try:
        number = int(str(label).strip())
    except TypeError, ValueError:
        return None
    return number if number > 0 else None


def _references(passages: list[Any], dossier: dict[str, Any] | None) -> list[dict[str, object]]:
    from agent.knowledge.dossier import own_document_type
    from knowledge_layer.references import extract_references

    return extract_references(
        ((hit.text, _page(hit.payload.get("page_label"))) for hit in passages),
        own_document_type=own_document_type(dossier),
    )


def _coverage(coverage: Coverage) -> dict[str, Any] | None:
    if coverage.pages <= 0:
        return None
    counts = coverage.model_dump()
    return {
        "pages": coverage.pages,
        "text": coverage.text,
        "transcribed": coverage.transcribed,
        "drawings": coverage.drawings,
        "drawings_read": coverage.drawings_read,
        "not_read": coverage.not_read,
        "reasons": {reason: counts[reason] for reason in REASONS if counts[reason] > 0},
    }


def _write_doc_class(document: Document, understood: DocumentFacts | None, corpus: bool) -> None:
    from agent.common.norm_registry import guess_doc_class
    from agent.knowledge.document_classification import DEFAULT_DOC_CLASS
    from agent.knowledge.document_classification import canonical_doc_class
    from agent.knowledge.factory import get_document_doc_class
    from agent.knowledge.factory import set_document_doc_class
    from agent.knowledge.factory import set_document_doc_class_suggestion

    scope, name, key = document.scope, document.name, {"document_id": document.id}
    explicit = canonical_doc_class(document.reading.facts.doc_class)
    stored = get_document_doc_class(scope, name, **key)
    doc_class = explicit or stored or (guess_doc_class(name) if corpus else None)
    if stored is None or explicit is not None:
        set_document_doc_class(scope, name, doc_class, **key)
    if not corpus:
        return
    undecided = explicit is None and stored is None and doc_class == DEFAULT_DOC_CLASS
    suggestion = canonical_doc_class(understood.document_class) if understood is not None and undecided else None
    set_document_doc_class_suggestion(scope, name, suggestion, **key)


def _provenance(document: Document) -> dict[str, str] | None:
    from agent.common.provenance import AgentProvenance
    from agent.common.provenance import provenance_metadata

    written = document.reading.facts.written_by_agent
    if written is None:
        return None
    return provenance_metadata(
        AgentProvenance(approved_by=written.approved_by, approved_at=written.approved_at, producer=written.producer)
    )


def _default_display_title(scope: str, name: str, document_id: str) -> None:
    from agent.common.norm_registry import guess_display_title
    from agent.knowledge.factory import get_document_display_title
    from agent.knowledge.factory import set_document_display_title

    if get_document_display_title(scope, name, document_id=document_id):
        return
    title = guess_display_title(name)
    if title:
        set_document_display_title(scope, name, title, document_id=document_id)
