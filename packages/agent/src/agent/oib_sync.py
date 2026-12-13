from __future__ import annotations

import hashlib
import logging
import uuid
from dataclasses import dataclass
from dataclasses import replace
from enum import StrEnum

from agent import corpus_store
from agent.common import file_service
from agent.common import files_contract
from agent.common.source_kinds import BASE_CORPUS_COLLECTION
from agent.knowledge.factory import get_ingestor
from agent.knowledge.leader_lock import keyed_lock

logger = logging.getLogger(__name__)

COLLECTION_NAME = BASE_CORPUS_COLLECTION

SYNC_LOCK_KEY = "oib-sync"

HOME = BASE_CORPUS_COLLECTION
MEDIA = "application/pdf"

CORPUS_ROUND = 5
ROUNDS_PER_CORPUS_ROUND = 100_000


@dataclass(frozen=True)
class SyncResult:
    enqueued: int
    ingested_recorded: int
    failed: int
    total: int


class JobProgress(StrEnum):
    NONE = "none"
    WAITING = "waiting"
    RUNNING = "running"
    DONE = "done"
    FAILED = "failed"


_PROGRESS_OF_STATE: dict[str, JobProgress] = {
    "queued": JobProgress.WAITING,
    "waiting": JobProgress.WAITING,
    "reading": JobProgress.RUNNING,
    "searchable": JobProgress.DONE,
    "kept": JobProgress.FAILED,
    "held": JobProgress.FAILED,
    "failed": JobProgress.FAILED,
}


@dataclass(frozen=True)
class Settled:
    rows: dict[str, corpus_store.FileRow]
    progress: dict[str, JobProgress]
    recorded: int


def document_id(name: str) -> str:
    return str(uuid.uuid5(corpus_store.IDS, f"document\0{name}"))


def round_of(row: corpus_store.FileRow) -> int:
    return CORPUS_ROUND * ROUNDS_PER_CORPUS_ROUND + row.mark_generation


def row_key(name: str) -> str | None:
    from agent.knowledge.factory import get_documents

    keyed = document_id(name)
    return keyed if get_documents(COLLECTION_NAME, [], document_ids=[keyed]) else None


def _file_lock(name: str):
    return keyed_lock(f"oib-file:{name}")


def _collection_is_empty(catalog) -> bool:
    try:
        info = catalog.get_collection(COLLECTION_NAME)
    except Exception as exc:
        logger.debug("Could not probe collection %s: %s", COLLECTION_NAME, exc)
        return False
    if info is None:
        return True
    return getattr(info, "chunk_count", None) == 0 or getattr(info, "file_count", None) == 0


def corpus_catalog():
    from knowledge_layer.catalog import KnowledgeCatalog  # noqa: F401

    return get_ingestor("llamaindex")


def _indexed_names(catalog) -> set[str]:
    if catalog.get_collection(COLLECTION_NAME) is None:
        return set()
    return {info.file_name for info in catalog.list_files(COLLECTION_NAME)}


def _declared(row: corpus_store.FileRow) -> files_contract.Document | None:
    declared = file_service.document(corpus_store.PLATFORM_ORGANIZATION, document_id(row.file_name))
    if declared is None or declared.file != row.file_id or declared.round != round_of(row):
        return None
    return declared


def progress_of(row: corpus_store.FileRow) -> JobProgress:
    declared = _declared(row)
    return JobProgress.NONE if declared is None else _PROGRESS_OF_STATE[declared.state]


def _apply_learned(document: files_contract.Document) -> None:
    from knowledge_layer.learned import apply

    apply(document)


def _settled_state(row: corpus_store.FileRow) -> JobProgress:
    declared = _declared(row)
    if declared is None:
        return JobProgress.NONE
    state = _PROGRESS_OF_STATE[declared.state]
    if state not in (JobProgress.DONE, JobProgress.FAILED):
        return state
    try:
        _apply_learned(declared)
    except Exception:  # noqa: BLE001 - the next cycle writes it; the file stays unrecorded until then
        logger.warning("What the file service learned about %s could not be written", row.file_name, exc_info=True)
        return JobProgress.WAITING
    return state


def settle(rows: dict[str, corpus_store.FileRow]) -> Settled:
    settled: dict[str, corpus_store.FileRow] = {}
    progress: dict[str, JobProgress] = {}
    recorded = 0
    for name, row in rows.items():
        settled[name] = row
        if not row.needs_ingestion(CORPUS_ROUND):
            continue
        state = _settled_state(row)
        if state == JobProgress.DONE:
            if corpus_store.mark_ingested(name, row.sha256, CORPUS_ROUND):
                settled[name] = replace(row, ingested_sha256=row.sha256, chunk_format_version=CORPUS_ROUND)
                recorded += 1
                continue
            state = JobProgress.WAITING
        progress[name] = state
    return Settled(settled, progress, recorded)


def settle_what_is_known(rows: dict[str, corpus_store.FileRow]) -> Settled:
    try:
        return settle(rows)
    except file_service.FileServiceError as error:
        logger.warning("The file service did not say how far the corpus is read: %s", error)
        return Settled(rows, {}, 0)


def _doc_class(name: str, explicit: str | None) -> str:
    from agent.common.norm_registry import guess_doc_class
    from agent.knowledge.factory import get_document_doc_class

    stored = get_document_doc_class(COLLECTION_NAME, name, document_id=document_id(name))
    return explicit or stored or get_document_doc_class(COLLECTION_NAME, name) or guess_doc_class(name)


def _declaration(row: corpus_store.FileRow, doc_class: str | None) -> files_contract.Declared:
    mark = corpus_store.begin_job(row.file_name) or corpus_store.FileMark()
    facts = files_contract.Facts(
        doc_class=_doc_class(row.file_name, doc_class),
        country=mark.country_id,
        edition=mark.edition_id,
        released=mark.released,
    )
    return files_contract.Declared(
        file=row.file_id,
        scope=COLLECTION_NAME,
        name=row.file_name,
        wanted="searchable",
        round=round_of(row),
        reading=files_contract.Reading(
            priority="bulk", facts=facts, screening=files_contract.ScreeningOff(check="off")
        ),
    )


def _request_locked(name: str, doc_class: str | None) -> bool:
    row = corpus_store.get_file(name)
    if row is None:
        raise LookupError(f"{name} is no longer in the base corpus")
    if not row.needs_ingestion(CORPUS_ROUND) or progress_of(row) != JobProgress.NONE:
        return False
    file_service.declare(corpus_store.PLATFORM_ORGANIZATION, document_id(name), _declaration(row, doc_class))
    logger.info("Declared %s to the file service as document %s", name, document_id(name))
    return True


def request_ingestion(name: str, doc_class: str | None = None) -> bool:
    with _file_lock(name):
        return _request_locked(name, doc_class)


def store_and_request(name: str, data: bytes, doc_class: str | None = None) -> bool:
    corpus_store.require_name(name)
    with _file_lock(name):
        held = corpus_store.get_file(name)
        sha256 = hashlib.sha256(data).hexdigest()
        if held is None:
            stored = corpus_store.file_id_of(name, sha256)
            file_service.store_file(corpus_store.PLATFORM_ORGANIZATION, stored, HOME, data, media=MEDIA)
            corpus_store.record(name, sha256, len(data))
        elif held.sha256 != sha256:
            raise corpus_store.CorpusFileImmutable(name)
        return _request_locked(name, doc_class)


def remove_document(name: str) -> bool:
    if not corpus_store.is_valid_name(name):
        return False
    with _file_lock(name):
        catalog = corpus_catalog()
        row = corpus_store.get_file(name)
        if row is None and name not in _indexed_names(catalog):
            return False

        file_service.forget_document(corpus_store.PLATFORM_ORGANIZATION, document_id(name))
        if row is not None:
            file_service.forget_file(corpus_store.PLATFORM_ORGANIZATION, row.file_id)
        catalog.delete_document(document_id(name), name, COLLECTION_NAME, permanent=True)
        corpus_store.forget(name)
    logger.info("Removed OIB document %s", name)
    return True


def mark_for_reingest(name: str, mark: corpus_store.FileMark | None = None) -> bool:
    if not corpus_store.is_valid_name(name):
        return False
    with _file_lock(name):
        row = corpus_store.get_file(name)
        if row is None:
            return False
        marked = mark is not None and corpus_store.get_mark(name) != mark
        if marked:
            corpus_store.set_mark(name, mark)
        if marked or progress_of(row) not in (JobProgress.WAITING, JobProgress.RUNNING):
            corpus_store.read_again(name)
        corpus_store.forget_ingested(name)
    return True


def _forget_everything_if_the_index_was_reset(rows: dict[str, corpus_store.FileRow]) -> dict[str, corpus_store.FileRow]:
    if not any(row.ingested_sha256 for row in rows.values()) or not _collection_is_empty(corpus_catalog()):
        return rows
    logger.warning(
        "OIB sync: the table lists ingested files but collection %s is empty/missing "
        "(vector store reset or repointed) — forcing a full re-ingest",
        COLLECTION_NAME,
    )
    corpus_store.read_again()
    corpus_store.forget_ingested()
    return corpus_store.list_files()


def declare_mark(name: str) -> bool:
    with _file_lock(name):
        row = corpus_store.get_file(name)
        declared = None if row is None else file_service.document(corpus_store.PLATFORM_ORGANIZATION, document_id(name))
        if row is None or declared is None or declared.file != row.file_id:
            return False
        marked = _declaration(row, None).model_copy(update={"round": declared.round})
        file_service.declare(corpus_store.PLATFORM_ORGANIZATION, document_id(name), marked)
    return True


def backfill_legacy_marks() -> int:
    names = corpus_store.legacy_unmarked()
    mark = corpus_store.FileMark(country_id=corpus_store.LEGACY_CORPUS_COUNTRY, released=True)
    for name in names:
        corpus_store.set_mark(name, mark)
    corpus_store.record_legacy_backfill()
    for name in names:
        try:
            declare_mark(name)
        except file_service.FileServiceError:
            logger.warning("The country of %s reaches the index with its next declaration", name, exc_info=True)
    if names:
        logger.info("Marked %d base-corpus file(s) from before the country field as %s", len(names), mark.country_id)
    return len(names)


def sync() -> SyncResult:
    with keyed_lock(SYNC_LOCK_KEY):
        backfill_legacy_marks()
        rows = _forget_everything_if_the_index_was_reset(corpus_store.list_files())
        settled = settle(rows)
        failed = sum(1 for state in settled.progress.values() if state == JobProgress.FAILED)
        enqueued = 0
        for name in sorted(n for n, state in settled.progress.items() if state == JobProgress.NONE):
            try:
                enqueued += request_ingestion(name)
            except LookupError:
                logger.info("%s left the corpus before its job was queued", name)
            except file_service.FileServiceError as error:
                if error.code != files_contract.RefusalCode.no_such_file:
                    raise
                logger.error("%s is listed in the base corpus, but the file service holds no bytes for it", name)
                failed += 1
        result = SyncResult(
            enqueued=enqueued, ingested_recorded=settled.recorded, failed=failed, total=len(settled.rows)
        )
        logger.info("OIB sync: %s", result)
        return result
