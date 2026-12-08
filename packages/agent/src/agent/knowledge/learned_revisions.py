from __future__ import annotations

import contextlib
import threading
from dataclasses import dataclass
from datetime import UTC
from datetime import datetime

from sqlalchemy import BigInteger
from sqlalchemy import Column
from sqlalchemy import MetaData
from sqlalchemy import Table
from sqlalchemy import Text
from sqlalchemy import select
from sqlalchemy.dialects import postgresql
from sqlalchemy.dialects import sqlite
from sqlalchemy.schema import CreateTable

from agent.common.db_utils import ensure_schema
from agent.knowledge.document_metadata_store import DocumentMetadataStore

_METADATA = MetaData()
applied = Table(
    "document_learned_revisions",
    _METADATA,
    Column("document_id", Text, primary_key=True),
    Column("collection", Text, nullable=False),
    Column("file_name", Text, nullable=False),
    Column("revision", BigInteger, nullable=False),
    Column("changed_microseconds", BigInteger, nullable=False),
)

_initialized: set[str] = set()
_INIT_LOCK = threading.Lock()


@dataclass(frozen=True)
class Applied:
    collection: str
    file_name: str
    revision: int
    changed_microseconds: int

    def covers(self, revision: int, changed: datetime) -> bool:
        return revision <= self.revision and microseconds(changed) <= self.changed_microseconds


def microseconds(moment: datetime) -> int:
    aware = moment if moment.tzinfo is not None else moment.replace(tzinfo=UTC)
    return int(aware.timestamp() * 1_000_000)


@contextlib.contextmanager
def _transaction():
    from agent.knowledge.factory import _get_document_metadata_store

    url = _get_document_metadata_store().db_url
    engine = DocumentMetadataStore._get_or_create_sync_engine(url)
    with _INIT_LOCK:
        if url not in _initialized:
            ensure_schema(engine, applied.name, lambda conn: conn.execute(CreateTable(applied, if_not_exists=True)))
            _initialized.add(url)
    with engine.begin() as conn:
        yield conn


def last_applied(document_id: str) -> Applied | None:
    with _transaction() as conn:
        row = conn.execute(select(applied).where(applied.c.document_id == document_id)).first()
    if row is None:
        return None
    return Applied(row.collection, row.file_name, int(row.revision), int(row.changed_microseconds))


def record(document_id: str, collection: str, file_name: str, revision: int, changed: datetime) -> None:
    values = {
        "collection": collection,
        "file_name": file_name,
        "revision": revision,
        "changed_microseconds": microseconds(changed),
    }
    with _transaction() as conn:
        insert = postgresql.insert if conn.dialect.name == "postgresql" else sqlite.insert
        conn.execute(
            insert(applied)
            .values(document_id=document_id, **values)
            .on_conflict_do_update(index_elements=[applied.c.document_id], set_=values)
        )
