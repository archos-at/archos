from __future__ import annotations

import asyncio
import logging
import threading
from collections.abc import Sequence
from contextlib import suppress
from typing import Any

from agent.common.db_utils import ensure_schema
from agent.common.db_utils import redact_db_url
from agent.knowledge.document_metadata_store import DocumentMetadataStore

logger = logging.getLogger(__name__)


def _create_job_events_table(conn) -> None:
    from sqlalchemy import Column
    from sqlalchemy import DateTime
    from sqlalchemy import Index
    from sqlalchemy import Integer
    from sqlalchemy import MetaData
    from sqlalchemy import String
    from sqlalchemy import Table
    from sqlalchemy import Text
    from sqlalchemy.sql import func

    metadata = MetaData()
    Table(
        "job_events",
        metadata,
        Column("id", Integer, primary_key=True, autoincrement=True),
        Column("job_id", String(64), nullable=False, index=True),
        Column("event_type", String(64), nullable=False),
        Column("event_data", Text, nullable=True),
        Column("created_at", DateTime, server_default=func.now()),
        Index("idx_job_events_job_id_id", "job_id", "id"),
        Index("idx_job_events_created_at", "created_at"),
    )
    metadata.create_all(conn)


def _events_query(
    job_id: str, after_id: int, limit: int, event_types: Sequence[str] | None
) -> tuple[Any, dict[str, Any]]:
    from sqlalchemy import bindparam
    from sqlalchemy import text

    params: dict[str, Any] = {"job_id": job_id, "after_id": after_id, "limit": limit}
    if event_types is None:
        return (
            text(
                "SELECT id, event_data FROM job_events "
                "WHERE job_id = :job_id AND id > :after_id "
                "ORDER BY id LIMIT :limit"
            ),
            params,
        )
    params["event_types"] = list(event_types)
    statement = text(
        "SELECT id, event_data FROM job_events "
        "WHERE job_id = :job_id AND id > :after_id AND event_type IN :event_types "
        "ORDER BY id LIMIT :limit"
    ).bindparams(bindparam("event_types", expanding=True))
    return statement, params


class EventStore:
    _tables_initialized: set[str] = set()

    def __init__(self, db_url: str = "sqlite+aiosqlite:///./jobs.db", job_id: str | None = None):
        self.db_url = db_url
        self.job_id = job_id
        self._is_postgres = db_url.startswith("postgres")
        self._sync_engine = self._get_or_create_sync_engine(db_url)
        self._ensure_table_exists(db_url)

    @classmethod
    def _get_or_create_sync_engine(cls, db_url: str):
        return DocumentMetadataStore._get_or_create_sync_engine(db_url)

    @classmethod
    async def dispose_all_engines_async(cls):
        caches = DocumentMetadataStore._sync_engine_cache, DocumentMetadataStore._async_engine_cache
        with DocumentMetadataStore._cache_lock:
            sync_engines, async_engines = [[engine for engine, _ in cache.values()] for cache in caches]
            for cache in caches:
                cache.clear()
            cls._tables_initialized.clear()

        for engine in sync_engines:
            with suppress(RuntimeError, OSError):
                engine.dispose()
        for engine in async_engines:
            with suppress(RuntimeError, OSError):
                await engine.dispose()

    def store(self, event: dict):
        import json

        from sqlalchemy import text

        event_type = event.get("type", "unknown")
        event_json = json.dumps(event)

        try:
            with self._sync_engine.connect() as conn:
                if self._is_postgres:
                    result = conn.execute(
                        text(
                            "INSERT INTO job_events (job_id, event_type, event_data) "
                            "VALUES (:job_id, :event_type, :event_data) RETURNING id"
                        ),
                        {
                            "job_id": self.job_id,
                            "event_type": event_type,
                            "event_data": event_json,
                        },
                    )
                    event_id = result.scalar()

                    channel = f"job_events_{self.job_id.replace('-', '_')}"
                    payload = json.dumps({"id": event_id, "type": event_type})
                    conn.execute(text("SELECT pg_notify(:channel, :payload)"), {"channel": channel, "payload": payload})
                else:
                    conn.execute(
                        text(
                            "INSERT INTO job_events (job_id, event_type, event_data) "
                            "VALUES (:job_id, :event_type, :event_data)"
                        ),
                        {
                            "job_id": self.job_id,
                            "event_type": event_type,
                            "event_data": event_json,
                        },
                    )

                conn.commit()
                logger.debug("Stored event %s for job %s", event_type, self.job_id)
        except Exception as e:
            logger.warning("Failed to store event %s for job %s: %s", event_type, self.job_id, e)

    def store_batch(self, events: list[dict]):
        if not events:
            return

        import json

        from sqlalchemy import text

        rows = []
        for event in events:
            rows.append(
                {
                    "job_id": self.job_id,
                    "event_type": event.get("type", "unknown"),
                    "event_data": json.dumps(event),
                }
            )

        try:
            with self._sync_engine.connect() as conn:
                if self._is_postgres:
                    channel = f"job_events_{self.job_id.replace('-', '_')}"
                    for row in rows:
                        result = conn.execute(
                            text(
                                "INSERT INTO job_events (job_id, event_type, event_data) "
                                "VALUES (:job_id, :event_type, :event_data) RETURNING id"
                            ),
                            row,
                        )
                        event_id = result.scalar()
                        payload = json.dumps({"id": event_id, "type": row["event_type"]})
                        conn.execute(
                            text("SELECT pg_notify(:channel, :payload)"),
                            {"channel": channel, "payload": payload},
                        )
                else:
                    conn.execute(
                        text(
                            "INSERT INTO job_events (job_id, event_type, event_data) "
                            "VALUES (:job_id, :event_type, :event_data)"
                        ),
                        rows,
                    )

                conn.commit()
                logger.debug("Stored batch of %d events for job %s", len(events), self.job_id)
        except Exception as e:
            logger.warning("Failed to store batch of %d events for job %s: %s", len(events), self.job_id, e)

    @classmethod
    def _ensure_table_exists(cls, db_url: str):
        if db_url in cls._tables_initialized:
            return

        ensure_schema(cls._get_or_create_sync_engine(db_url), "job_events", _create_job_events_table)

        cls._tables_initialized.add(db_url)
        logger.info("Ensured job_events table in %s", redact_db_url(db_url))

    @classmethod
    def get_events(
        cls,
        db_url: str,
        job_id: str,
        after_id: int = 0,
        limit: int = 100,
        event_types: Sequence[str] | None = None,
    ) -> list[dict]:
        import json

        try:
            cls._ensure_table_exists(db_url)
            engine = cls._get_or_create_sync_engine(db_url)
            with engine.connect() as conn:
                statement, params = _events_query(job_id, after_id, limit, event_types)
                result = conn.execute(statement, params)
                events = []
                for row in result:
                    try:
                        event = json.loads(row[1])
                        event["_id"] = row[0]
                        events.append(event)
                    except json.JSONDecodeError:
                        logger.warning("Malformed event data for job %s, event id %d", job_id, row[0])
                return events
        except Exception as e:
            logger.warning("Failed to get events for job %s: %s", job_id, e)
            return []

    @classmethod
    async def get_events_async(
        cls,
        db_url: str,
        job_id: str,
        after_id: int = 0,
        limit: int = 100,
        event_types: Sequence[str] | None = None,
    ) -> list[dict]:
        return await asyncio.to_thread(cls.get_events, db_url, job_id, after_id, limit, event_types)

    @classmethod
    def is_postgres(cls, db_url: str) -> bool:
        return db_url.startswith("postgres")


class BatchingEventStore:
    FLUSH_INTERVAL_MS = 200
    MAX_BATCH_SIZE = 10

    def __init__(self, event_store: EventStore):
        self._store = event_store
        self._buffer: list[dict] = []
        self._lock = threading.Lock()
        self._timer: threading.Timer | None = None

    @property
    def job_id(self) -> str | None:
        return self._store.job_id

    def store(self, event: dict):
        with self._lock:
            self._buffer.append(event)
            if len(self._buffer) >= self.MAX_BATCH_SIZE:
                self._flush_locked()
            elif self._timer is None:
                self._timer = threading.Timer(self.FLUSH_INTERVAL_MS / 1000, self._flush)
                self._timer.daemon = True
                self._timer.start()

    def _flush_locked(self):
        if self._timer:
            self._timer.cancel()
            self._timer = None
        if not self._buffer:
            return
        batch = self._buffer[:]
        self._buffer.clear()
        self._store.store_batch(batch)

    def _flush(self):
        with self._lock:
            self._flush_locked()

    def flush(self):
        self._flush()
