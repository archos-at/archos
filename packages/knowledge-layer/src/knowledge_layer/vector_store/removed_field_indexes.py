# drop after release 2027-W02: deletes the payload indexes of fields no passage is filtered by any more

from __future__ import annotations

from collections.abc import Mapping

from qdrant_client import QdrantClient
from qdrant_client.http.exceptions import UnexpectedResponse

REMOVED_FIELDS = frozenset(
    {
        "added_at",
        "document_date",
        "dossier_facts",
        "folder_path",
        "image_format",
        "image_index",
        "image_key",
        "pages_not_read",
        "parties",
        "project_id",
        "stored_image_index",
    }
)

FieldsByCollection = Mapping[str, list[str]]


def find_removed_field_indexes(client: QdrantClient) -> FieldsByCollection:
    names = sorted(entry.name for entry in client.get_collections().collections)
    return {name: fields for name in names if (fields := _indexed(client, name))}


def delete_field_indexes(client: QdrantClient, found: FieldsByCollection) -> None:
    for collection, fields in found.items():
        for field in fields:
            client.delete_payload_index(collection, field, wait=True)


def _indexed(client: QdrantClient, collection: str) -> list[str]:
    try:
        schema = client.get_collection(collection).payload_schema or {}
    except UnexpectedResponse as exc:
        if exc.status_code == 404:
            return []
        raise
    return sorted(REMOVED_FIELDS & set(schema))
