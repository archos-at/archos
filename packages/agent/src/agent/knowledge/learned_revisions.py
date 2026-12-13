from __future__ import annotations

import contextlib
import threading
import time
from collections.abc import Iterable
from dataclasses import dataclass
from datetime import UTC
from datetime import datetime

from sqlalchemy import BigInteger
from sqlalchemy import Column
from sqlalchemy import MetaData
from sqlalchemy import Table
from sqlalchemy import Text
from sqlalchemy import select
from sqlalchemy import text
from sqlalchemy.dialects import postgresql
from sqlalchemy.dialects import sqlite
from sqlalchemy.schema import CreateTable

from agent.common.db_utils import ensure_schema
from agent.common.db_utils import present_columns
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
    Column("state", Text, nullable=False),
    Column("file", Text, nullable=True),
    Column("previous_summary", Text, nullable=True),
)
ADDED_COLUMNS = {
    "file": "ALTER TABLE document_learned_revisions ADD COLUMN file TEXT",
    "previous_summary": "ALTER TABLE document_learned_revisions ADD COLUMN previous_summary TEXT",
}

IN_FLIGHT_STATES = ("queued", "reading", "waiting")
FINDABLE = "findable"
IN_FLIGHT_SECONDS = 30 * 60

_initialized: set[str] = set()
_INIT_LOCK = threading.Lock()


@dataclass(frozen=True)
class Applied:
    collection: str
    file_name: str
    revision: int
    changed_microseconds: int
    state: str
    file: str | None = None
    previous_summary: str | None = None

    def covers(self, revision: int, changed: datetime) -> bool:
        return revision <= self.revision and microseconds(changed) <= self.changed_microseconds


def microseconds(moment: datetime) -> int:
    aware = moment if moment.tzinfo is not None else moment.replace(tzinfo=UTC)
    return int(aware.timestamp() * 1_000_000)


def _create(conn) -> None:
    conn.execute(CreateTable(applied, if_not_exists=True))
    present = present_columns(conn, applied.name)
    for column, statement in ADDED_COLUMNS.items():
        if column not in present:
            conn.execute(text(statement))


@contextlib.contextmanager
def _transaction():
    from agent.knowledge.factory import _get_document_metadata_store

    url = _get_document_metadata_store().db_url
    engine = DocumentMetadataStore._get_or_create_sync_engine(url)
    with _INIT_LOCK:
        if url not in _initialized:
            ensure_schema(engine, applied.name, _create)
            _initialized.add(url)
    with engine.begin() as conn:
        yield conn


def last_applied(document_id: str) -> Applied | None:
    with _transaction() as conn:
        row = conn.execute(select(applied).where(applied.c.document_id == document_id)).first()
    if row is None:
        return None
    return Applied(
        row.collection,
        row.file_name,
        int(row.revision),
        int(row.changed_microseconds),
        row.state,
        row.file,
        row.previous_summary,
    )


def applied_state(state: str, searchable_passages: int) -> str:
    return FINDABLE if state in IN_FLIGHT_STATES and searchable_passages > 0 else state


def in_flight_files(collections: Iterable[str]) -> dict[str, list[str]]:
    return _files_in(collections, IN_FLIGHT_STATES)


def findable_files(collections: Iterable[str]) -> dict[str, list[str]]:
    return _files_in(collections, (FINDABLE,))


def _files_in(collections: Iterable[str], states: tuple[str, ...]) -> dict[str, list[str]]:
    wanted = list(dict.fromkeys(collections))
    if not wanted:
        return {}
    since = int((time.time() - IN_FLIGHT_SECONDS) * 1_000_000)
    statement = (
        select(applied.c.collection, applied.c.file_name)
        .where(applied.c.collection.in_(wanted))
        .where(applied.c.state.in_(states))
        .where(applied.c.changed_microseconds >= since)
        .order_by(applied.c.changed_microseconds)
    )
    found: dict[str, list[str]] = {}
    with _transaction() as conn:
        for row in conn.execute(statement):
            found.setdefault(row.collection, []).append(row.file_name)
    return found


def record(
    document_id: str,
    collection: str,
    file_name: str,
    revision: int,
    changed: datetime,
    state: str,
    file: str | None = None,
    previous_summary: str | None = None,
) -> None:
    values = {
        "file": file,
        "previous_summary": previous_summary,
        "collection": collection,
        "file_name": file_name,
        "revision": revision,
        "changed_microseconds": microseconds(changed),
        "state": state,
    }
    with _transaction() as conn:
        insert = postgresql.insert if conn.dialect.name == "postgresql" else sqlite.insert
        conn.execute(
            insert(applied)
            .values(document_id=document_id, **values)
            .on_conflict_do_update(index_elements=[applied.c.document_id], set_=values)
        )
