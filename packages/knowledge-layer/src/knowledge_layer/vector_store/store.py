from __future__ import annotations

import functools
import logging
import re
import threading
import time
from collections.abc import Callable
from collections.abc import Iterable
from collections.abc import Iterator
from collections.abc import Mapping
from collections.abc import Sequence
from typing import Any

import httpx
from qdrant_client import QdrantClient
from qdrant_client import models
from qdrant_client.http.exceptions import ResponseHandlingException
from qdrant_client.http.exceptions import UnexpectedResponse

from knowledge_layer.searched_text import searched_text

from .config import REQUEST_TIMEOUT_SECONDS
from .config import qdrant_api_key
from .config import qdrant_url
from .payload import ChunkRecord
from .payload import build_payload
from .payload import point_id
from .schema import ALIASES
from .schema import BM25_FOLDED_STOPWORDS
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

logger = logging.getLogger(__name__)

UPSERT_BATCH = 64
SCROLL_PAGE = 256
FACET_LIMIT = 100_000
DELETE_BATCH = 1024

BM25_LENGTH_TTL_SECONDS = 300.0

RETRY_BACKOFF_SECONDS = (0.2, 0.8, 2.0)
READ_RETRY_BACKOFF_SECONDS = (0.2, 0.8)

_FOLDED_STOPWORD = re.compile(rf"\b(?:{'|'.join(sorted(BM25_FOLDED_STOPWORDS))})\b", re.IGNORECASE)


def _transient(error: BaseException) -> bool:
    if isinstance(error, UnexpectedResponse):
        return error.status_code is not None and error.status_code >= 500
    if isinstance(error, ResponseHandlingException):
        return isinstance(error.source, (httpx.TransportError, ConnectionError, TimeoutError))
    return isinstance(error, (httpx.TransportError, ConnectionError, TimeoutError))


def _dropped_connection(error: BaseException) -> bool:
    source = error.source if isinstance(error, ResponseHandlingException) else error
    return isinstance(source, (httpx.NetworkError, httpx.RemoteProtocolError))


def _sleep(seconds: float) -> None:
    time.sleep(seconds)


def with_retry[T](
    label: str,
    work: Callable[[], T],
    *,
    backoff: Sequence[float] = RETRY_BACKOFF_SECONDS,
    retries: Callable[[BaseException], bool] = _transient,
) -> T:
    for pause in backoff:
        try:
            return work()
        except Exception as error:
            if not retries(error):
                raise
            logger.warning("Qdrant %s failed transiently (%s); retrying in %.1f s", label, error, pause)
            _sleep(pause)
    return work()


def _reading_again(method: str) -> Callable[..., Any]:
    ask = getattr(QdrantClient, method)

    @functools.wraps(ask)
    def asked(self: QdrantClient, *args: Any, **kwargs: Any) -> Any:
        return with_retry(
            method,
            lambda: ask(self, *args, **kwargs),
            backoff=READ_RETRY_BACKOFF_SECONDS,
            retries=_dropped_connection,
        )

    return asked


class ReadRetryingClient(QdrantClient):
    count = _reading_again("count")
    scroll = _reading_again("scroll")
    facet = _reading_again("facet")
    query_points = _reading_again("query_points")
    get_aliases = _reading_again("get_aliases")
    get_collection = _reading_again("get_collection")
    collection_exists = _reading_again("collection_exists")


def bm25(text: str, length: Mapping[str, float] | None = None) -> models.Document:
    return models.Document(text=text, model=BM25_MODEL, options={**BM25_OPTIONS, **dict(length or {})})


def bm25_query(text: str, length: Mapping[str, float] | None = None) -> models.Document:
    return bm25(_FOLDED_STOPWORD.sub(" ", text), length)


def _refuse_channel(channel: models.Prefetch) -> None:
    query = channel.query
    if isinstance(query, (models.RrfQuery, models.FusionQuery)):
        raise ValueError(
            "a fusion inside a prefetch is computed per shard, so its ranks differ with the shard count: "
            "make the fusion the main query and rescore each channel before it (boost.boosted)"
        )
    _refuse_analysis(query)
    nested = channel.prefetch or []
    for inner in nested if isinstance(nested, list) else [nested]:
        _refuse_channel(inner)


def _refuse_analysis(query: Any) -> None:
    if isinstance(query, models.Document) and not BM25_OPTIONS.items() <= (query.options or {}).items():
        raise ValueError("a query analysed differently from the documents matches nothing: build it with bm25_query")


def _refuse_fusion(query: Any) -> None:
    if not isinstance(query, models.RrfQuery):
        return
    if query.rrf.k is None:
        raise ValueError("Qdrant's RRF k defaults to 2: set it (search.RRF_K)")
    if any(weight < 1 for weight in query.rrf.weights or []):
        raise ValueError(
            "an RRF weight scales the rank, so a channel weighted below 1 still votes nearly in full: "
            "scale the scores inside the channel instead (boost.ranking_formula)"
        )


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
    ) -> int:
        usable = [record for record in records if record.embedding is not None and len(record.embedding)]
        if not usable:
            return 0
        alias = self.ensure(scope, len(usable[0].embedding))
        length = self.bm25_length(scope)
        for start in range(0, len(usable), UPSERT_BATCH):
            batch = usable[start : start + UPSERT_BATCH]
            points = [self._point(scope, record, enrichment, length) for record in batch]
            with_retry(f"upsert into {scope}", lambda: self.client.upsert(alias, points, wait=True))
        return len(usable)

    @staticmethod
    def _point(
        scope: str,
        record: ChunkRecord,
        enrichment: Mapping[str, Any] | None,
        length: Mapping[str, float] | None = None,
    ) -> models.PointStruct:
        vector: dict[str, Any] = {DENSE: [float(value) for value in record.embedding]}
        if (record.text or "").strip():
            vector[LEXICAL] = bm25(searched_text(record.text), length)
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

    def query(
        self,
        alias: str,
        query: Any,
        *,
        limit: int,
        prefetch: Sequence[models.Prefetch] | None = None,
        with_payload: bool | Sequence[str] = True,
        **options: Any,
    ) -> list[models.ScoredPoint]:
        _refuse_fusion(query)
        _refuse_analysis(query)
        for channel in prefetch or ():
            _refuse_channel(channel)
        result = self.client.query_points(
            alias,
            query=query,
            prefetch=list(prefetch) if prefetch is not None else None,
            limit=limit,
            with_payload=with_payload if isinstance(with_payload, bool) else list(with_payload),
            **options,
        )
        return list(result.points)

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
    return ReadRetryingClient(
        url=qdrant_url(),
        api_key=qdrant_api_key(),
        timeout=REQUEST_TIMEOUT_SECONDS,
        cloud_inference=True,
        check_compatibility=False,
    )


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


__all__ = ["QdrantStore", "bm25", "bm25_query", "get_store", "make_client", "reset_store", "TEXT_FIELD"]
