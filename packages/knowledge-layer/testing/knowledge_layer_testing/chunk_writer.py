from __future__ import annotations

import re
import time
import uuid
from collections.abc import Mapping
from collections.abc import Sequence
from dataclasses import dataclass
from dataclasses import field
from typing import Any

from knowledge_layer.searched_text import searched_text
from knowledge_layer.vector_store import Physical
from knowledge_layer.vector_store import coerce_field
from knowledge_layer.vector_store import folder_ancestors
from knowledge_layer.vector_store import physical_for_scope
from knowledge_layer.vector_store import schema
from knowledge_layer.vector_store import store as store_module
from knowledge_layer.vector_store.payload import CHUNK_DOC_CLASS_FIELD
from knowledge_layer.vector_store.payload import paragraph_key
from qdrant_client import models

from agent.knowledge.base import reading_order
from agent.knowledge.document_classification import qdrant_doc_class

UPSERT_BATCH = 64

_PARAGRAPH_REF = re.compile(r"§+\s*(\d+(?:\.\d+)?(?:[a-z](?![a-z]))?)", re.IGNORECASE)
_POINT_NAMESPACE = uuid.UUID("5b0c7f8e-6b8a-4f0e-9a51-2c1d8f3e7a10")


@dataclass
class ChunkRecord:
    chunk_id: str
    text: str
    embedding: list[float]
    metadata: dict[str, Any] = field(default_factory=dict)
    ordinal: int | None = None


def _point_id(chunk_id: str) -> str:
    try:
        return str(uuid.UUID(chunk_id))
    except ValueError:
        return str(uuid.uuid5(_POINT_NAMESPACE, chunk_id))


def _paragraph_refs(text: str) -> list[str]:
    return list(dict.fromkeys(paragraph_key(number) for number in _PARAGRAPH_REF.findall(text)))


def build_payload(scope: str, record: ChunkRecord, document: Mapping[str, Any] | None = None) -> dict[str, Any]:
    fields = {**record.metadata, **{key: value for key, value in (document or {}).items() if value is not None}}
    if physical_for_scope(scope) is Physical.CORPUS and schema.COUNTRY_FIELD not in fields:
        fields.setdefault(schema.RELEASED_FIELD, False)
    folder = fields.pop("folder_path", None)
    stored = {key: coerce_field(key, value) for key, value in fields.items()}
    payload = {key: value for key, value in stored.items() if value is not None}
    if "doc_class" in payload:
        payload["doc_class"] = qdrant_doc_class(payload["doc_class"])
    if record.ordinal is not None:
        payload[schema.CHUNK_ORDINAL_FIELD] = record.ordinal
    return {
        schema.INDEXED_AT_FIELD: int(time.time()),
        **payload,
        "folder_ancestors": folder_ancestors(folder),
        schema.SCOPE_FIELD: scope,
        schema.TEXT_FIELD: record.text,
        schema.TEXT_STEM_FIELD: searched_text(record.text),
        schema.CHUNK_ID_FIELD: record.chunk_id,
        schema.READING_ORDER_FIELD: reading_order(payload.get("page_label")),
        schema.PARAGRAPH_FIELD: _paragraph_refs(record.text),
        CHUNK_DOC_CLASS_FIELD: qdrant_doc_class(record.metadata.get("doc_class") or ""),
    }


def upsert(
    store: store_module.QdrantStore,
    scope: str,
    records: Sequence[ChunkRecord],
    document: Mapping[str, Any] | None = None,
) -> int:
    if not records:
        return 0
    alias = store.ensure(scope, len(records[0].embedding))
    length = store.bm25_length(scope)
    for start in range(0, len(records), UPSERT_BATCH):
        points = [_point(scope, record, document, length) for record in records[start : start + UPSERT_BATCH]]
        store.client.upsert(alias, points, wait=True)
    return len(records)


def _point(
    scope: str, record: ChunkRecord, document: Mapping[str, Any] | None, length: Mapping[str, float]
) -> models.PointStruct:
    vector: dict[str, Any] = {schema.DENSE: record.embedding}
    if record.text.strip():
        vector[schema.LEXICAL] = store_module.bm25(searched_text(record.text), length)
    return models.PointStruct(
        id=_point_id(record.chunk_id), vector=vector, payload=build_payload(scope, record, document)
    )
