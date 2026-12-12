import json
import logging
import uuid
from typing import Any

from agent.knowledge.schema import CollectionInfo
from agent.knowledge.schema import FileInfo

from .listing import LISTING_FIELDS
from .listing import files_from_payloads
from .listing import from_epoch
from .stored_names import _stored_name_matches

logger = logging.getLogger(__name__)

_LISTING_PAGE = 2048


def bump_collection_version(collection_name: str) -> None:
    from agent.knowledge import collection_version as _collection_version

    _collection_version.bump(collection_name)


def _int_or(value: Any, default: int) -> int:
    try:
        return int(value)
    except TypeError, ValueError:
        return default


def _drawing_data(raw: Any) -> Any:
    if not raw:
        return None
    try:
        return json.loads(raw)
    except TypeError, ValueError:
        return None


def _visual_detail(meta: dict[str, Any], text: str) -> dict[str, Any]:
    body = text.split("\n\n", 1)[1] if "\n\n" in text else text
    return {
        "page": _int_or(meta.get("page_label") or 0, 0),
        "content_type": meta.get("content_type"),
        "drawing_type": meta.get("drawing_type") or "",
        "scale": meta.get("drawing_scale") or "",
        "text": body.strip(),
        "segment": _int_or(meta.get("segment_index") or 0, 0),
        "segment_count": max(1, _int_or(meta.get("segment_count") or 1, 1)),
        "structured": _drawing_data(meta.get("drawing_data")),
    }


class CollectionCatalog:
    @staticmethod
    def _store():
        from knowledge_layer.vector_store import get_store

        return get_store()

    def _chunk_ids_of(self, collection_name: str, stored_names: list[str]) -> list[tuple[str, str]]:
        from knowledge_layer.vector_store import named_chunks

        if not stored_names:
            return []
        return [
            (chunk_id, stored)
            for chunk_id, stored, _claimed in self._chunks_matching(collection_name, named_chunks(stored_names))
        ]

    def _chunks_of_document(
        self, collection_name: str, document_id: str, stored_names: list[str]
    ) -> list[tuple[str, str, bool]]:
        from knowledge_layer.vector_store import DOCUMENT_ID_FIELD

        by_id: dict[str, Any] = {DOCUMENT_ID_FIELD: {"$eq": document_id}}
        if not stored_names:
            return self._chunks_matching(collection_name, by_id)
        unclaimed = {
            "$and": [{"file_name": {"$in": sorted(set(stored_names))}}, {DOCUMENT_ID_FIELD: {"$exists": False}}]
        }
        return self._chunks_matching(collection_name, {"$or": [by_id, unclaimed]})

    def _chunks_matching(self, collection_name: str, filters: dict[str, Any]) -> list[tuple[str, str, bool]]:
        from knowledge_layer.vector_store import CHUNK_ID_FIELD
        from knowledge_layer.vector_store import DOCUMENT_ID_FIELD

        records = self._store().scroll(
            collection_name,
            filters,
            fields=[CHUNK_ID_FIELD, "file_name", DOCUMENT_ID_FIELD],
            page_size=_LISTING_PAGE,
        )
        return [
            (
                str((record.payload or {}).get(CHUNK_ID_FIELD) or record.id),
                str((record.payload or {}).get("file_name")),
                bool((record.payload or {}).get(DOCUMENT_ID_FIELD)),
            )
            for record in records
        ]

    def _collection_info(self, name: str, chunk_count: int | None = None) -> CollectionInfo:
        from knowledge_layer.vector_store import INDEXED_AT_FIELD

        store = self._store()
        count = store.count(name) if chunk_count is None else chunk_count
        files = len(store.file_counts(name)) if count else 0
        return CollectionInfo(
            name=name,
            file_count=files,
            chunk_count=count,
            created_at=from_epoch(store.newest(name, INDEXED_AT_FIELD, oldest=True) if count else None),
            updated_at=from_epoch(store.newest(name, INDEXED_AT_FIELD) if count else None),
            backend=self.backend_name,
            metadata={"embed_model": self.embed_model_name},
        )

    def create_collection(
        self,
        name: str,
        description: str | None = None,
        metadata: dict[str, Any] | None = None,
    ) -> CollectionInfo:
        info = self._collection_info(name)
        return info.model_copy(update={"description": description}) if description else info

    def delete_collection(self, name: str) -> bool:
        try:
            self._store().delete_scope(name)

            from agent.knowledge import clear_collection_summaries

            clear_collection_summaries(name)
            bump_collection_version(name)

            logger.info(f"Deleted collection: {name}")
            return True

        except Exception as e:
            logger.error(f"Failed to delete collection {name}: {e}")
            return False

    def list_collections(self) -> list[CollectionInfo]:
        from knowledge_layer.vector_store import Physical

        store = self._store()
        counts: dict[str, int] = {}
        for physical in Physical:
            counts.update(store.scope_counts(physical))
        result = [self._collection_info(name, count) for name, count in sorted(counts.items())]
        logger.info(f"Listed {len(result)} collections")
        return result

    def get_collection(self, name: str) -> CollectionInfo:
        return self._collection_info(name)

    def _listed(self, file_id: str, collection_name: str) -> FileInfo | None:
        try:
            uuid.UUID(file_id)
        except ValueError:
            return None
        return next((f for f in self.list_files(collection_name) if f.file_id == file_id), None)

    def delete_file(self, file_id: str, collection_name: str, *, permanent: bool = False) -> bool:
        listed = self._listed(file_id, collection_name)
        if listed is not None and listed.document_id:
            return self.delete_document(listed.document_id, listed.file_name, collection_name, permanent=permanent)
        file_name = listed.file_name if listed is not None else file_id
        chunks = self._chunk_ids_of(collection_name, self._spellings_in(collection_name, file_name))
        names = [file_name, *sorted({stored for _, stored in chunks} - {file_name})]
        return self._purge(collection_name, chunks, names=names, permanent=permanent)

    def delete_document(
        self,
        document_id: str,
        file_name: str,
        collection_name: str,
        *,
        permanent: bool = False,
        by_id_only: bool = False,
    ) -> bool:
        spellings = [] if by_id_only else self._spellings_in(collection_name, file_name, unclaimed=True)
        found = self._chunks_of_document(collection_name, document_id, spellings)
        chunks = [(chunk_id, stored) for chunk_id, stored, _claimed in found]
        names = [file_name, *sorted({stored for _, stored in chunks} - {file_name})]
        return self._purge(
            collection_name,
            chunks,
            names=names,
            document_id=document_id,
            permanent=permanent,
            unstamped_names=not by_id_only,
        )

    def _spellings_in(self, collection_name: str, file_name: str, *, unclaimed: bool = False) -> list[str]:
        store = self._store()
        names = store.unclaimed_file_names(collection_name) if unclaimed else store.file_counts(collection_name)
        return sorted(stored for stored in names if stored == file_name or _stored_name_matches(file_name, stored))

    def _purge(
        self,
        collection_name: str,
        chunks: list[tuple[str, str]],
        *,
        names: list[str],
        document_id: str | None = None,
        permanent: bool,
        unstamped_names: bool = True,
    ) -> bool:
        from agent.knowledge import unregister_summary

        file_name = names[0]
        if chunks:
            self._store().delete_chunks(collection_name, [chunk_id for chunk_id, _ in chunks])
            bump_collection_version(collection_name)
            logger.info(f"Deleted {len(chunks)} chunks for file {file_name}")
        else:
            logger.warning(f"No chunks found for file_name={file_name}; clearing its summary")
        if document_id:
            unregister_summary(collection_name, file_name, permanent=permanent, document_id=document_id)
        for name in names if unstamped_names else []:
            unregister_summary(collection_name, name, permanent=permanent)
        return bool(chunks)

    def _indexed_files(self, collection_name: str) -> dict[str, FileInfo]:
        records = self._store().scroll(collection_name, None, fields=LISTING_FIELDS, page_size=_LISTING_PAGE)
        return files_from_payloads(collection_name, (record.payload for record in records))

    def list_files(self, collection_name: str) -> list[FileInfo]:
        try:
            result = list(self._indexed_files(collection_name).values())
            logger.info(f"Listed {len(result)} files in {collection_name}")
            return result
        except Exception as e:
            logger.error(f"Failed to list files in {collection_name}: {e}")
            return []

    def get_file_status(self, file_id: str, collection_name: str) -> FileInfo | None:
        return next((f for f in self.list_files(collection_name) if f.file_id == file_id), None)

    def get_document_visual_details(
        self, collection_name: str, file_name: str, *, document_id: str | None = None
    ) -> list[dict[str, Any]]:
        from knowledge_layer import vector_store

        visual = {
            **vector_store.document_chunks(file_name, document_id),
            "content_type": {"$in": ["drawing", "image", "chart"]},
        }
        try:
            records = list(self._store().scroll(collection_name, visual, *vector_store.office_read(collection_name)))
        except Exception as e:
            logger.warning("Visual details lookup failed for %s in %s: %s", file_name, collection_name, e)
            return []

        items: list[dict[str, Any]] = []
        for record in records:
            meta = record.payload or {}
            text = meta.get(vector_store.TEXT_FIELD) or ""
            if text:
                items.append(_visual_detail(meta, text))

        items.sort(key=lambda it: (it["page"], it["content_type"], it["segment"]))
        return items
