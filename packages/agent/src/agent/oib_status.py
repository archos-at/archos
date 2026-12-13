import logging
from datetime import datetime
from enum import StrEnum

from pydantic import BaseModel
from pydantic import Field

from agent import corpus_store
from agent import oib_sync
from agent.knowledge.schema import FileInfo

logger = logging.getLogger(__name__)


class OibFileState(StrEnum):
    INGESTED = "ingested"
    """In the corpus, the index was built from its current bytes, chunks present."""

    STALE = "stale"
    """In the corpus but changed (or the chunking pipeline changed) since its last
    successful ingestion; the indexed content reflects the old version until the
    next sync cycle."""

    PENDING = "pending"
    """In the corpus but never read; the search does not know it yet. The file service is
    reading it, or the next sync cycle declares it."""

    FAILED = "failed"
    """The file service could not read it, or holds it. It is not declared again until its
    bytes change (upload it again) or an admin re-indexes it."""

    REMOVED = "removed"
    """Indexed, but the corpus does not list it (chunks left by a half-finished
    delete or a restored vector store). Deleting the document clears them."""

    INCONSISTENT = "inconsistent"
    """The table records a successful ingest but the collection holds no chunks
    for the file (e.g. the vector store was wiped)."""


class OibFileEntry(BaseModel):
    file_name: str = Field(..., description="PDF filename (unique within the corpus).")
    state: OibFileState = Field(..., description="Lifecycle status relative to the index.")
    size_bytes: int | None = Field(
        None, description="Size of the stored file; None for an indexed file not in the corpus."
    )
    chunk_count: int = Field(0, ge=0, description="Number of indexed chunks the RAG can retrieve.")
    ingested_sha256: str | None = Field(None, description="Hash recorded at the last successful ingestion.")
    current_sha256: str | None = Field(None, description="Hash of the stored file.")
    country_id: str | None = Field(
        None,
        description=(
            "The country a release marked the file with (ADR-0173): its entitled offices read it. "
            "None for a file no release marked or one a rollback left unreleased; 'ZZ' for a rollback from before "
            "the released flag."
        ),
    )
    ingested_at: datetime | None = Field(None, description="Completion time of the last ingestion, if tracked.")
    summary: str | None = Field(None, description="One-sentence document summary, if one was generated.")
    doc_class: str | None = Field(
        None, description="Explicit per-document classification ('Dokumentart'), if one was set/guessed."
    )
    doc_class_suggestion: str | None = Field(
        None,
        description=(
            "A Dokumentart the decision model read from the text when the file name gave no hint "
            "(ADR-0064, use 8). Offered to the platform owner; never applied on its own."
        ),
    )
    display_title: str | None = Field(
        None,
        description=(
            "Effective user-facing document name: the stored admin override, else the default derived "
            "from the OIB filename convention. None only for a document with neither (a non-OIB upload)."
        ),
    )


class OibStatusSummary(BaseModel):
    total_files: int = 0
    ingested: int = 0
    stale: int = 0
    pending: int = 0
    failed: int = 0
    removed: int = 0
    inconsistent: int = 0
    total_chunks: int = Field(0, description="Total chunks in the collection (all files).")


class OibKnowledgeStatus(BaseModel):
    collection_name: str
    collection_exists: bool
    collection_updated_at: datetime | None = None
    summary: OibStatusSummary
    files: list[OibFileEntry]


def _load_suggestions(collection_name: str, file_names: list[str]) -> dict[str, str]:
    try:
        from agent.knowledge.factory import get_document_doc_class_suggestions

        names = {oib_sync.document_id(name): name for name in file_names}
        found = get_document_doc_class_suggestions(collection_name, file_names, document_ids=list(names))
        return {names.get(key, key): suggestion for key, suggestion in found.items()}
    except Exception as e:
        logger.debug("Dokumentart suggestions unavailable for %s: %s", collection_name, e)
        return {}


def _load_summaries(collection_name: str) -> dict[str, tuple[str | None, str | None, str | None]]:
    try:
        from agent.knowledge.factory import get_available_documents

        return {
            doc.file_name: (doc.summary, doc.doc_class, doc.display_title)
            for doc in get_available_documents(collection_name)
        }
    except Exception as e:
        logger.debug("Document metadata unavailable for %s: %s", collection_name, e)
        return {}


def _list_collection_files(ingestor, collection_name: str) -> dict[str, FileInfo]:
    try:
        return {info.file_name: info for info in ingestor.list_files(collection_name)}
    except Exception as e:
        logger.warning("Could not list files in collection %s: %s", collection_name, e)
        return {}


def _state_of(
    row: corpus_store.FileRow, chunk_count: int, progress: oib_sync.JobProgress | None = None
) -> OibFileState:
    if progress == oib_sync.JobProgress.FAILED:
        return OibFileState.FAILED
    if row.ingested_sha256 is None:
        return OibFileState.PENDING
    if row.needs_ingestion(oib_sync.CORPUS_ROUND):
        return OibFileState.STALE
    return OibFileState.INGESTED if chunk_count > 0 else OibFileState.INCONSISTENT


def _entry_for_row(
    row: corpus_store.FileRow, info: FileInfo | None, progress: oib_sync.JobProgress | None
) -> OibFileEntry:
    chunk_count = info.chunk_count if info else 0
    return OibFileEntry(
        file_name=row.file_name,
        state=_state_of(row, chunk_count, progress),
        size_bytes=row.size_bytes,
        chunk_count=chunk_count,
        ingested_sha256=row.ingested_sha256,
        current_sha256=row.sha256,
        ingested_at=info.ingested_at if info else None,
    )


def _entry_for_orphan(name: str, info: FileInfo) -> OibFileEntry:
    return OibFileEntry(
        file_name=name,
        state=OibFileState.REMOVED,
        chunk_count=info.chunk_count,
        ingested_at=info.ingested_at,
    )


def _with_metadata(entries: list[OibFileEntry], collection_name: str) -> None:
    from agent.common.norm_registry import guess_display_title

    summaries = _load_summaries(collection_name)
    suggestions = _load_suggestions(collection_name, [entry.file_name for entry in entries])
    for entry in entries:
        summary, doc_class, stored_title = summaries.get(entry.file_name, (None, None, None))
        entry.summary = summary
        entry.doc_class = doc_class
        entry.doc_class_suggestion = suggestions.get(entry.file_name)
        entry.display_title = stored_title or guess_display_title(entry.file_name)


def get_status(ingestor=None) -> OibKnowledgeStatus:
    collection_name = oib_sync.COLLECTION_NAME
    if ingestor is None:
        ingestor = oib_sync.corpus_catalog()

    settled = oib_sync.settle_what_is_known(corpus_store.list_files())
    rows = settled.rows
    collection_info = ingestor.get_collection(collection_name)
    collection_files = _list_collection_files(ingestor, collection_name) if collection_info else {}

    entries = [
        _entry_for_row(row, collection_files.get(name), settled.progress.get(name)) for name, row in rows.items()
    ]
    entries.extend(_entry_for_orphan(name, info) for name, info in collection_files.items() if name not in rows)
    _with_metadata(entries, collection_name)
    marks = corpus_store.list_marks()
    for entry in entries:
        mark = marks.get(entry.file_name)
        entry.country_id = mark.country_id if mark and mark.released is not False else None

    counts = OibStatusSummary(
        total_files=len(entries),
        ingested=sum(1 for e in entries if e.state == OibFileState.INGESTED),
        stale=sum(1 for e in entries if e.state == OibFileState.STALE),
        pending=sum(1 for e in entries if e.state == OibFileState.PENDING),
        failed=sum(1 for e in entries if e.state == OibFileState.FAILED),
        removed=sum(1 for e in entries if e.state == OibFileState.REMOVED),
        inconsistent=sum(1 for e in entries if e.state == OibFileState.INCONSISTENT),
        total_chunks=collection_info.chunk_count if collection_info else 0,
    )

    return OibKnowledgeStatus(
        collection_name=collection_name,
        collection_exists=collection_info is not None,
        collection_updated_at=collection_info.updated_at if collection_info else None,
        summary=counts,
        files=sorted(entries, key=lambda e: e.file_name),
    )
