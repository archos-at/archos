import uuid
from datetime import datetime
from enum import StrEnum
from typing import Any

from pydantic import BaseModel
from pydantic import Field
from pydantic import model_validator


class ContentType(StrEnum):
    TEXT = "text"
    TABLE = "table"
    CHART = "chart"
    IMAGE = "image"
    DRAWING = "drawing"


class Chunk(BaseModel):
    chunk_id: str = Field(..., description="Unique ID for citation tracking.")
    content: str = Field(
        ...,
        description="The main text. If this is a visual/table, this MUST be the summary or caption.",
    )
    score: float = Field(0.0, ge=0.0, le=1.0, description="Similarity score (0.0 to 1.0).")

    file_name: str = Field(..., description="Original filename (for example, 'Q3_Report.pdf').")
    page_number: int | None = Field(
        None,
        ge=1,
        description="The page number (1-based). None if not applicable (for example, JSON/TXT).",
    )
    display_citation: str = Field(
        ...,
        description="User-facing citation label. Adapters MUST populate this.",
    )

    content_type: ContentType = Field(
        ...,
        description="The semantic category of this chunk.",
    )
    content_subtype: str | None = Field(
        None,
        description="Granular subtype (for example, 'bar_chart', 'pie_chart').",
    )

    structured_data: str | None = Field(
        None,
        description="Raw code/data representation for Code Interpreter analysis.",
    )

    image_storage_uri: str | None = Field(
        None,
        description="Internal S3/SeaweedFS URI for system access.",
    )
    image_url: str | None = Field(
        None,
        description="Presigned HTTP URL for frontend display.",
    )

    retrieval_rank: int | None = Field(
        None,
        ge=0,
        description=(
            "0-based rank of this chunk within the collection that produced it, after "
            "intra-collection fusion. None when the producing backend did not stamp one."
        ),
    )
    fusion_score: float | None = Field(
        None,
        description=(
            "Diagnostic reciprocal-rank-fusion score from the cross-collection merge. "
            "Never displayed to the user or the LLM; `score` remains the true similarity."
        ),
    )

    metadata: dict[str, Any] = Field(
        default_factory=dict,
        description="Passthrough for extra backend-specific metadata.",
    )

    @model_validator(mode="before")
    @classmethod
    def ensure_content_string(cls, data: Any) -> Any:
        if isinstance(data, dict):
            if data.get("content") is None:
                data["content"] = ""
        return data


class RetrievalResult(BaseModel):
    chunks: list[Chunk] = Field(default_factory=list)
    total_tokens: int = Field(0, ge=0, description="Estimated token count for context management.")
    query: str = Field(..., description="The original query that produced these results.")
    backend: str = Field(..., description="The backend that produced these results.")
    success: bool = Field(default=True, description="Whether retrieval succeeded.")
    error_message: str | None = Field(default=None, description="Error details if retrieval failed.")


class FileStatus(StrEnum):
    UPLOADING = "uploading"
    INGESTING = "ingesting"
    SUCCESS = "success"
    FAILED = "failed"


_FILE_ID_NAMESPACE = uuid.UUID("6f1c0a52-3b7e-4d8a-9c41-5e2d7a90b3f6")


def stable_file_id(collection_name: str, file_name: str, document_id: str | None = None) -> str:
    if document_id:
        return str(uuid.uuid5(_FILE_ID_NAMESPACE, f"{collection_name}\x00id\x00{document_id}"))
    return str(uuid.uuid5(_FILE_ID_NAMESPACE, f"{collection_name}\x00{file_name}"))


class CollectionInfo(BaseModel):
    name: str = Field(..., description="Unique collection name.")
    description: str | None = Field(None, description="Human-readable description.")
    file_count: int = Field(0, ge=0, description="Number of files in this collection.")
    chunk_count: int = Field(0, ge=0, description="Total number of chunks/vectors.")
    created_at: datetime | None = Field(None, description="When the collection was created.")
    updated_at: datetime | None = Field(None, description="Last modification time.")
    backend: str = Field(..., description="Backend that manages this collection.")
    metadata: dict[str, Any] = Field(
        default_factory=dict,
        description="Backend-specific metadata (e.g., embedding model, vector dimensions).",
    )


class FileInfo(BaseModel):
    file_id: str = Field(..., description="Unique file identifier.")
    file_name: str = Field(..., description="Original filename.")
    collection_name: str = Field(..., description="Collection this file belongs to.")
    document_id: str | None = Field(
        None,
        description=(
            "The workspace document (documents.id) these chunks belong to: a user document's identity, which "
            "its file name is not. None for the base corpus and for chunks written before documents carried it."
        ),
    )
    status: FileStatus = Field(default=FileStatus.UPLOADING, description="Current processing status.")
    file_size: int | None = Field(None, ge=0, description="File size in bytes.")
    chunk_count: int = Field(0, ge=0, description="Number of chunks created from this file.")
    uploaded_at: datetime | None = Field(None, description="When the file was uploaded.")
    ingested_at: datetime | None = Field(None, description="When ingestion completed.")
    expiration_date: datetime | None = Field(None, description="When the file will be auto-deleted.")
    error_message: str | None = Field(None, description="Error message if processing failed.")
    summary: str | None = Field(None, description="One-sentence summary of the document content, if generated.")
    tags: list[str] | None = Field(
        None,
        description="Controlled ingestion-generated tags (document type + OIB discipline), if classified.",
    )
    folder_path: str | None = Field(
        None,
        description=(
            "Materialised folder path the document is filed under "
            "(e.g. 'Brandschutz/Fluchtwege'). None means the project root."
        ),
    )
    topics: list[str] | None = Field(
        None,
        description=(
            "Open topics (Themen) the agent recognised in the document, or set by a person; "
            "free terms such as 'Attika', beside the controlled tags."
        ),
    )
    capture: dict[str, Any] | None = Field(
        None,
        description=(
            "What the camera wrote into a photo: captured_at (ISO 8601), latitude, longitude, camera; "
            "present keys only. Coordinates are for the BFF and the people who may open the file, "
            "never for a model."
        ),
    )
    dossier: dict[str, Any] | None = Field(
        None,
        description=(
            "What the ingest read the document to be: document_type, title, summary, parties, dates, place and "
            "facts with page and quote."
        ),
    )
    doc_references: list[dict[str, Any]] | None = Field(
        None,
        description="What the document points at: norms, laws, plans, named documents, each with its pages.",
    )
    coverage: dict[str, Any] | None = Field(
        None,
        description="How much of the document was read: pages, read as text, transcribed, drawings read, not read.",
    )
    superseded_by: str | None = Field(
        None,
        description=(
            "File name of the newer Fassung in this collection that a PERSON confirmed replaces this one. "
            "The agent never sets it on its own."
        ),
    )
    superseded_by_id: str | None = Field(
        None,
        description=(
            "documents.id of that newer Fassung, when both are workspace documents; it names the Fassung "
            "where its file name may not."
        ),
    )
    supersedes: list[str] | None = Field(
        None,
        description="File names this document replaces by a person's confirmation (the reverse of superseded_by).",
    )
    revision_suggestion: dict[str, Any] | None = Field(
        None,
        description=(
            "The agent's open suggestion that this document is a newer Fassung of another: of (the older file name), "
            "confidence (0..1), reason (German, short), basis ('title_block', 'name', 'content' or 'sheet'). "
            "Absent once dismissed."
        ),
    )
    newer_suggestion: dict[str, Any] | None = Field(
        None,
        description=(
            "The next newer state of this document that was read and no person has confirmed or refused yet: by and "
            "by_id (the newer document), confidence, reason, basis as in revision_suggestion, and doubts, what keeps "
            "the two from being plainly one sheet ('title', 'type', 'name', 'place', 'number', 'index', 'order', "
            "'reading'); no doubts, no key."
        ),
    )
    revision_facts: dict[str, Any] | None = Field(
        None,
        description=(
            "What the title block (Plankopf) of the first drawing page that has one says, read during ingestion: "
            "document_number, revision (the Index as printed), revision_date (ISO), scale, title and the page "
            "they were read on; present keys only. Absent when no page has a legible title block."
        ),
    )
    change_summary: str | None = Field(
        None,
        description="German bullet lines on what changed against the Fassung it replaces (change_basis).",
    )
    change_basis: str | None = Field(
        None,
        description="File name the change_summary compared against (this file's own name: its previous upload).",
    )
    metadata: dict[str, Any] = Field(
        default_factory=dict,
        description="File-specific metadata (e.g., page count, content types).",
    )


class AvailableDocument(BaseModel):
    file_name: str
    document_id: str | None = None
    superseded_by_id: str | None = None
    summary: str | None = None
    tags: list[str] | None = None
    doc_class: str | None = None
    display_title: str | None = None
    folder_path: str | None = None
    topics: list[str] | None = None
    capture: dict[str, Any] | None = None
    superseded_by: str | None = None
    supersedes: list[str] | None = None
    revision_suggestion: dict[str, Any] | None = None
    revision_facts: dict[str, Any] | None = None
    change_summary: str | None = None
    change_basis: str | None = None
    page_count: int | None = None
    dossier: dict[str, Any] | None = None
    doc_references: list[dict[str, Any]] | None = None
    coverage: dict[str, Any] | None = None
    mail_thread: dict[str, Any] | None = None
    mail_origin: dict[str, Any] | None = None
    added_at: str | None = None
    collection: str | None = None
    shelf: str | None = None
