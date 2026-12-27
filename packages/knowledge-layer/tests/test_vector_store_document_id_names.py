from __future__ import annotations

from types import SimpleNamespace
from unittest.mock import MagicMock

from knowledge_layer.search import document_key
from knowledge_layer.vector_store import DOCUMENT_ID_FIELD
from knowledge_layer.vector_store import INDEXED_FIELDS
from knowledge_layer.vector_store import LEGACY_DOCUMENT_ID_FIELD
from knowledge_layer.vector_store import chunk_metadata
from knowledge_layer.vector_store import ensure_payload_indexes
from qdrant_client import models


def test_a_hit_keeps_its_document_id_so_grouping_and_the_bff_join_by_it():
    metadata = chunk_metadata(
        {
            LEGACY_DOCUMENT_ID_FIELD: "doc-1",
            DOCUMENT_ID_FIELD: "doc-1",
            "office_id": "org-1",
            "project_id": "p-1",
            "file_name": "a.pdf",
        }
    )

    assert metadata == {DOCUMENT_ID_FIELD: "doc-1", "file_name": "a.pdf"}
    assert document_key(SimpleNamespace(metadata=metadata, file_name="a.pdf")) == ("id", "doc-1")


def test_ensure_payload_indexes_creates_the_document_id_index_on_a_collection_made_before_it():
    client = MagicMock()
    client.get_collection.return_value.payload_schema = {
        name: MagicMock() for name in INDEXED_FIELDS - {DOCUMENT_ID_FIELD}
    }

    assert ensure_payload_indexes(client, "office_v1") == [DOCUMENT_ID_FIELD]
    made = {call.args[1]: call.kwargs["field_schema"] for call in client.create_payload_index.call_args_list}
    assert made == {DOCUMENT_ID_FIELD: models.PayloadSchemaType.KEYWORD}
