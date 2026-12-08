from __future__ import annotations

import logging
import threading
import time
from collections.abc import Callable
from collections.abc import Iterable
from collections.abc import Iterator
from collections.abc import Mapping
from collections.abc import Sequence
from typing import Any
from typing import Literal

import httpx
from qdrant_client import QdrantClient
from qdrant_client import models
from qdrant_client.http.exceptions import ResponseHandlingException
from qdrant_client.http.exceptions import UnexpectedResponse

from . import name_scope
from .config import REQUEST_TIMEOUT_SECONDS
from .config import qdrant_api_key
from .config import qdrant_url
from .payload import CHUNK_DOC_CLASS_FIELD
from .payload import ChunkRecord
from .payload import build_payload
from .payload import chunk_own_payload
from .payload import point_id
from .round_trips import TimedClient
from .schema import ALIASES
from .schema import BM25_MODEL
from .schema import BM25_OPTIONS
from .schema import CHUNK_ID_FIELD
from .schema import DENSE
from .schema import DOCUMENT_ID_FIELD
from .schema import LEXICAL
from .schema import SCOPE_FIELD
from .schema import TEXT_FIELD
from .schema import Physical
from .schema import bm25_length_of
from .schema import ensure_collection
from .schema import ensure_payload_indexes
from .schema import identity_mismatch
from .schema import physical_for_scope
from .schema import text_index_drift
from .scope import kind_filter
from .scope import scope_filter
from .selectors import document_chunks

logger = logging.getLogger(__name__)

UPSERT_BATCH = 64
SCROLL_PAGE = 256
PAYLOAD_BATCH = 128
FACET_LIMIT = 100_000
DELETE_BATCH = 1024

BM25_LENGTH_TTL_SECONDS = 300.0

RETRY_BACKOFF_SECONDS = (0.2, 0.8, 2.0)

PayloadKey = Literal["file_name", "document_id"]


def _transient(error: BaseException) -> bool:
    if isinstance(error, UnexpectedResponse):
        return error.status_code is not None and error.status_code >= 500
    if isinstance(error, ResponseHandlingException):
        return isinstance(error.source, (httpx.TransportError, ConnectionError, TimeoutError))
    return isinstance(error, (httpx.TransportError, ConnectionError, TimeoutError))


def _sleep(seconds: float) -> None:
    time.sleep(seconds)


def with_retry[T](label: str, work: Callable[[], T]) -> T:
    for pause in RETRY_BACKOFF_SECONDS:
        try:
            return work()
        except Exception as error:
            if not _transient(error):
                raise
            logger.warning("Qdrant %s failed transiently (%s); retrying in %.1f s", label, error, pause)
            _sleep(pause)
    return work()


def bm25(text: str, length: Mapping[str, float] | None = None) -> models.Document:
    return models.Document(text=text, model=BM25_MODEL, options={**BM25_OPTIONS, **dict(length or {})})


class QdrantStore:
    def __init__(self, client: QdrantClient, identity: Mapping[str, str] | None = None):
        self.client = client
        self.identity = dict(identity or {})
        self._ensured: set[Physical] = set()
        self._present: set[Physical] = set()
        self._verified: set[Physical] = set()
        self._indexed: set[tuple[Physical, str]] = set()
        self._sound_text: set[Physical] = set()
        self._bm25_lengths: dict[Physical, tuple[float, dict[str, float]]] = {}
        self._ensure_lock = threading.Lock()

    @staticmethod
    def alias(scope: str) -> str:
        return ALIASES[physical_for_scope(scope)]

    def ensure(self, scope: str, dense_size: int) -> str:
        physical = physical_for_scope(scope)
        if physical not in self._ensured:
            with self._ensure_lock:
                if physical not in self._ensured:
                    ensure_collection(self.client, physical, dense_size, self.identity)
                    self._ensured.add(physical)
        return ALIASES[physical]

    def exists(self, scope: str) -> bool:
        physical = physical_for_scope(scope)
        if physical in self._ensured or physical in self._present:
            return True
        alias = ALIASES[physical]
        if any(entry.alias_name == alias for entry in self.client.get_aliases().aliases):
            self._ensure_indexes(alias)
            self._present.add(physical)
            return True
        return False

    def _ensure_indexes(self, alias: str) -> None:
        try:
            ensure_payload_indexes(self.client, alias)
        except Exception:  # noqa: BLE001 - see the docstring; the refusal surfaces on the query
            logger.error("Qdrant %s: could not create missing payload indexes", alias, exc_info=True)

    def bm25_length(self, scope: str) -> dict[str, float]:
        physical = physical_for_scope(scope)
        cached = self._bm25_lengths.get(physical)
        now = time.monotonic()
        if cached is not None and cached[0] > now:
            return dict(cached[1])
        if not self.exists(scope):
            return {}
        length = bm25_length_of(self.client.get_collection(ALIASES[physical]).config.metadata)
        self._bm25_lengths[physical] = (now + BM25_LENGTH_TTL_SECONDS, length)
        return dict(length)

    def check_identity(self, scope: str) -> None:
        physical = physical_for_scope(scope)
        if not self.identity or physical in self._verified or not self.exists(scope):
            return
        mismatch = identity_mismatch(self.client.get_collection(ALIASES[physical]).config.metadata, self.identity)
        if mismatch:
            raise RuntimeError(f"{ALIASES[physical]}: {mismatch}")
        self._verified.add(physical)

    def upsert(
        self,
        scope: str,
        records: Sequence[ChunkRecord],
        enrichment: Mapping[str, Any] | None = None,
        *,
        insert_only: bool = False,
    ) -> int:
        usable = [record for record in records if record.embedding is not None and len(record.embedding)]
        if not usable:
            return 0
        alias = self.ensure(scope, len(usable[0].embedding))
        mode = models.UpdateMode.INSERT_ONLY if insert_only else None
        length = self.bm25_length(scope)
        for start in range(0, len(usable), UPSERT_BATCH):
            batch = usable[start : start + UPSERT_BATCH]
            points = [self._point(scope, record, enrichment, length) for record in batch]
            with_retry(f"upsert into {scope}", lambda: self.client.upsert(alias, points, wait=True, update_mode=mode))
            if insert_only:
                self._merge_own_payloads(alias, scope, batch)
        return len(usable)

    def _merge_own_payloads(self, alias: str, scope: str, records: Sequence[ChunkRecord]) -> None:
        operations = [
            models.SetPayloadOperation(
                set_payload=models.SetPayload(
                    payload=chunk_own_payload(scope, record), points=[point_id(record.chunk_id)]
                )
            )
            for record in records
        ]
        self._batch(alias, f"merge payloads in {scope}", operations)

    def _batch(self, alias: str, label: str, operations: Sequence[Any]) -> None:
        for start in range(0, len(operations), PAYLOAD_BATCH):
            chunk = list(operations[start : start + PAYLOAD_BATCH])
            with_retry(label, lambda: self.client.batch_update_points(alias, chunk, wait=True))

    @staticmethod
    def _point(
        scope: str,
        record: ChunkRecord,
        enrichment: Mapping[str, Any] | None,
        length: Mapping[str, float] | None = None,
    ) -> models.PointStruct:
        vector: dict[str, Any] = {DENSE: [float(value) for value in record.embedding]}
        if (record.text or "").strip():
            vector[LEXICAL] = bm25(record.text, length)
        return models.PointStruct(
            id=point_id(record.chunk_id), vector=vector, payload=build_payload(scope, record, enrichment)
        )

    def _delete(self, scope: str, *conditions: models.Condition) -> None:
        if not self.exists(scope):
            return
        selector = models.FilterSelector(filter=scope_filter([scope], None, *conditions, kind="any"))
        with_retry(
            f"delete in {scope}", lambda: self.client.delete(self.alias(scope), points_selector=selector, wait=True)
        )

    def delete_chunks(self, scope: str, chunk_ids: Sequence[str]) -> None:
        ids = list(dict.fromkeys(str(chunk_id) for chunk_id in chunk_ids if chunk_id))
        for start in range(0, len(ids), DELETE_BATCH):
            batch = ids[start : start + DELETE_BATCH]
            self._delete(scope, models.FieldCondition(key=CHUNK_ID_FIELD, match=models.MatchAny(any=batch)))

    def delete_file(self, scope: str, file_name: str, matches: Callable[[str], bool] | None = None) -> None:
        names = {file_name}
        if matches is not None:
            names.update(name for name in self.file_names(scope) if matches(name))
        self._delete(scope, models.FieldCondition(key="file_name", match=models.MatchAny(any=sorted(names))))

    def delete_scope(self, scope: str) -> None:
        self._delete(scope)

    @staticmethod
    def _document_filter(
        scope: str, value: str, key: PayloadKey = "file_name", name: str | None = None
    ) -> models.Filter:
        if key == "document_id" and name and not name_scope.NAMES_SKIP_IDENTIFIED_POINTS:
            return scope_filter([scope], document_chunks(name, value))
        if key == "document_id":
            return scope_filter(
                [scope], None, models.FieldCondition(key=DOCUMENT_ID_FIELD, match=models.MatchValue(value=value))
            )
        if key != "file_name":
            raise ValueError(f"A document is addressed by file_name or document_id, not {key!r}")
        named: list[models.Condition] = [models.FieldCondition(key="file_name", match=models.MatchValue(value=value))]
        if name_scope.NAMES_SKIP_IDENTIFIED_POINTS:
            named.append(models.IsEmptyCondition(is_empty=models.PayloadField(key=DOCUMENT_ID_FIELD)))
        return scope_filter([scope], None, *named)

    def set_file_payloads(
        self,
        scope: str,
        payloads: Mapping[str, Mapping[str, Any]],
        *,
        key: PayloadKey = "file_name",
        names: Mapping[str, str] | None = None,
    ) -> None:
        payloads = {value: dict(values) for value, values in payloads.items() if value and values}
        if not payloads or not self.exists(scope):
            return
        names = names or {}
        operations = [
            models.SetPayloadOperation(
                set_payload=models.SetPayload(
                    payload=values, filter=self._document_filter(scope, value, key, names.get(value))
                )
            )
            for value, values in payloads.items()
        ]
        self._batch(self.alias(scope), f"set payloads in {scope}", operations)

    def rewrite_file_name(
        self, scope: str, document_id: str, file_name: str, *, previous_name: str | None = None
    ) -> int:
        if not document_id or not file_name.strip() or not self.exists(scope):
            return 0
        selector = self._document_filter(scope, document_id, "document_id", previous_name)
        alias = self.alias(scope)
        found = self.client.count(alias, count_filter=selector, exact=True).count
        if found:
            with_retry(
                f"rename a document in {scope}",
                lambda: self.client.set_payload(alias, payload={"file_name": file_name}, points=selector, wait=True),
            )
        return found

    def restore_chunk_doc_classes(
        self,
        scope: str,
        documents: Iterable[str],
        *,
        key: PayloadKey = "file_name",
        names: Mapping[str, str] | None = None,
    ) -> None:
        values = sorted({value for value in documents if value})
        if not values or not self.exists(scope):
            return
        alias = self.alias(scope)
        operations: list[Any] = []
        for value in values:
            selector = self._document_filter(scope, value, key, (names or {}).get(value))
            page, _next = self.client.scroll(
                alias,
                scroll_filter=selector,
                limit=1,
                with_payload=[CHUNK_DOC_CLASS_FIELD, "doc_class"],
                with_vectors=False,
            )
            payload = dict(page[0].payload or {}) if page else {}
            if CHUNK_DOC_CLASS_FIELD not in payload:
                continue
            own = payload[CHUNK_DOC_CLASS_FIELD] or None
            if own == payload.get("doc_class"):
                continue
            if own:
                operations.append(
                    models.SetPayloadOperation(
                        set_payload=models.SetPayload(payload={"doc_class": own}, filter=selector)
                    )
                )
            else:
                operations.append(
                    models.DeletePayloadOperation(
                        delete_payload=models.DeletePayload(keys=["doc_class"], filter=selector)
                    )
                )
        self._batch(alias, f"restore doc_class in {scope}", operations)

    def _facet_counts(self, alias: str, key: str, facet_filter: models.Filter | None) -> dict[str, int]:
        response = self.client.facet(alias, key=key, facet_filter=facet_filter, limit=FACET_LIMIT, exact=True)
        if len(response.hits) >= FACET_LIMIT:
            logger.warning("Qdrant %s: more than %d values of %s; the list is truncated", alias, FACET_LIMIT, key)
        return {str(hit.value): int(hit.count) for hit in response.hits}

    def _facet(self, alias: str, key: str, facet_filter: models.Filter | None) -> list[str]:
        return list(self._facet_counts(alias, key, facet_filter))

    def file_names(self, scope: str) -> list[str]:
        if not self.exists(scope):
            return []
        return self._facet(self.alias(scope), "file_name", scope_filter([scope]))

    def file_counts(self, scope: str) -> dict[str, int]:
        if not self.exists(scope):
            return {}
        return self._facet_counts(self.alias(scope), "file_name", scope_filter([scope]))

    def unclaimed_file_names(self, scope: str) -> list[str]:
        if not self.exists(scope):
            return []
        unclaimed = models.IsEmptyCondition(is_empty=models.PayloadField(key=DOCUMENT_ID_FIELD))
        return self._facet(self.alias(scope), "file_name", scope_filter([scope], None, unclaimed))

    def scopes(self, physical: Physical) -> list[str]:
        return list(self.scope_counts(physical))

    def scope_counts(self, physical: Physical) -> dict[str, int]:
        alias = ALIASES[physical]
        if not any(entry.alias_name == alias for entry in self.client.get_aliases().aliases):
            return {}
        return self._facet_counts(alias, SCOPE_FIELD, kind_filter("chunk"))

    def chunk_ids(self, scope: str) -> Iterable[str]:
        if not self.exists(scope):
            return
        query_filter = scope_filter([scope])
        offset: Any = None
        while True:
            page, offset = self.client.scroll(
                self.alias(scope),
                scroll_filter=query_filter,
                limit=SCROLL_PAGE * 8,
                offset=offset,
                with_payload=[CHUNK_ID_FIELD],
                with_vectors=False,
            )
            for record in page:
                yield str((record.payload or {}).get(CHUNK_ID_FIELD) or record.id)
            if offset is None:
                return

    def set_scope_payload(self, scope: str, payload: Mapping[str, Any]) -> bool:
        if not payload or not self.exists(scope):
            return False
        if self.count(scope) == 0:
            return False
        selector = scope_filter([scope])
        with_retry(
            f"set payload on {scope}",
            lambda: self.client.set_payload(self.alias(scope), payload=dict(payload), points=selector, wait=True),
        )
        return True

    def facet_counts(
        self, scope: str, key: str, filters: dict[str, Any] | None = None, *extra: models.Condition | models.Filter
    ) -> dict[str, int]:
        if not self.exists(scope):
            return {}
        return self._facet_counts(self.alias(scope), key, scope_filter([scope], filters, *extra))

    def count(self, scope: str, filters: dict[str, Any] | None = None, *extra: models.Condition) -> int:
        if not self.exists(scope):
            return 0
        result = self.client.count(self.alias(scope), count_filter=scope_filter([scope], filters, *extra), exact=True)
        return result.count

    def scroll(
        self,
        scope: str,
        filters: dict[str, Any] | None = None,
        *extra: models.Condition | models.Filter,
        limit: int | None = None,
        fields: Sequence[str] | None = None,
        page_size: int = SCROLL_PAGE,
    ) -> Iterator[models.Record]:
        if not self.exists(scope):
            return
        query_filter = scope_filter([scope], filters, *extra)
        offset: Any = None
        seen = 0
        while True:
            page, offset = self.client.scroll(
                self.alias(scope),
                scroll_filter=query_filter,
                limit=page_size,
                offset=offset,
                with_payload=list(fields) if fields is not None else True,
                with_vectors=False,
            )
            for record in page:
                yield record
                seen += 1
                if limit is not None and seen >= limit:
                    return
            if offset is None:
                return

    def scroll_ordered(
        self,
        scope: str,
        filters: dict[str, Any] | None,
        order_by: str,
        limit: int,
        *extra: models.Condition | models.Filter,
        descending: bool = False,
        fields: Sequence[str] | None = None,
    ) -> list[models.Record]:
        if not self.exists(scope):
            return []
        direction = models.Direction.DESC if descending else models.Direction.ASC
        page, _next = self.client.scroll(
            self.alias(scope),
            scroll_filter=scope_filter([scope], filters, *extra),
            limit=limit,
            order_by=models.OrderBy(key=order_by, direction=direction),
            with_payload=list(fields) if fields is not None else True,
            with_vectors=False,
        )
        return list(page)

    def newest(self, scope: str, field: str, *, oldest: bool = False) -> int | None:
        page = self.scroll_ordered(scope, None, field, 1, descending=not oldest, fields=[field])
        value = (page[0].payload or {}).get(field) if page else None
        return int(value) if value is not None else None

    def has_index(self, scope: str, field: str) -> bool:
        physical = physical_for_scope(scope)
        if (physical, field) in self._indexed:
            return True
        present = self.client.get_collection(ALIASES[physical]).payload_schema or {}
        self._indexed.update((physical, name) for name in present)
        return field in present

    def text_index_sound(self, scope: str) -> bool:
        physical = physical_for_scope(scope)
        if physical in self._sound_text:
            return True
        text = (self.client.get_collection(ALIASES[physical]).payload_schema or {}).get(TEXT_FIELD)
        if text is None or text_index_drift(text.params):
            return False
        self._sound_text.add(physical)
        return True

    def health(self) -> bool:
        try:
            self.client.get_aliases()
            return True
        except Exception:  # noqa: BLE001 - a health probe reports, it does not raise
            return False


_store: QdrantStore | None = None
_store_lock = threading.Lock()


def make_client() -> QdrantClient:
    client = QdrantClient(
        url=qdrant_url(),
        api_key=qdrant_api_key(),
        timeout=REQUEST_TIMEOUT_SECONDS,
        cloud_inference=True,
        check_compatibility=False,
    )
    return TimedClient(client)  # type: ignore[return-value]


def get_store(identity: Mapping[str, str] | None = None) -> QdrantStore:
    global _store
    with _store_lock:
        if _store is None:
            _store = QdrantStore(make_client(), identity)
        elif identity and not _store.identity:
            _store.identity = dict(identity)
        return _store


def reset_store() -> None:
    global _store
    with _store_lock:
        _store = None


__all__ = ["QdrantStore", "bm25", "get_store", "make_client", "reset_store", "TEXT_FIELD"]
