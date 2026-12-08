from __future__ import annotations

import contextlib
import os
import threading
import uuid
from collections.abc import Iterable
from dataclasses import dataclass
from pathlib import Path

from sqlalchemy import delete
from sqlalchemy import func
from sqlalchemy import select
from sqlalchemy import update
from sqlalchemy.dialects import postgresql
from sqlalchemy.dialects import sqlite

from agent.common.db_utils import ensure_schema
from agent.common.stored_file import StoredFile
from agent.corpus_tables import ADDED_FILE_COLUMNS as _ADDED_FILE_COLUMNS  # noqa: F401 - a test drops them
from agent.corpus_tables import create_files as _create_files
from agent.corpus_tables import create_marks as _create_marks
from agent.corpus_tables import files as _files
from agent.corpus_tables import marks as _marks
from agent.knowledge.document_metadata_store import DocumentMetadataStore

PLATFORM_ORGANIZATION = "platform"

IDS = uuid.UUID("6f1f3c52-5d0e-4d7b-9a55-0c1e7d0b6a11")

_initialized: set[str] = set()
_INIT_LOCK = threading.Lock()


class CorpusStoreError(RuntimeError): ...


class CorpusFileImmutable(CorpusStoreError):
    def __init__(self, name: str):
        super().__init__(f"the base corpus keeps other bytes as {name}; remove that file first, or use another name")
        self.file_name = name


@dataclass(frozen=True)
class FileRow:
    file_name: str
    sha256: str
    size_bytes: int
    ingested_sha256: str | None = None
    chunk_format_version: int | None = None
    mark_generation: int = 0
    job_mark_generation: int | None = None

    def needs_ingestion(self, chunk_format_version: int) -> bool:
        return self.ingested_sha256 != self.sha256 or self.chunk_format_version != chunk_format_version

    @property
    def file_id(self) -> str:
        return file_id_of(self.file_name, self.sha256)

    @property
    def stored(self) -> StoredFile:
        return StoredFile(PLATFORM_ORGANIZATION, self.file_id)


def file_id_of(name: str, sha256: str) -> str:
    return str(uuid.uuid5(IDS, f"file\0{name}\0{sha256}"))


def is_valid_name(name: str) -> bool:
    return bool(name) and Path(name).name == name and name.lower().endswith(".pdf")


def require_name(name: str) -> None:
    if not is_valid_name(name):
        raise CorpusStoreError(f"not a corpus file name: {name!r}")


def _db_url() -> str:
    url = os.environ.get("SUMMARY_DB") or os.environ.get("NAT_JOB_STORE_DB_URL")
    if not url:
        raise CorpusStoreError("the base corpus needs SUMMARY_DB (the shared knowledge database)")
    return url


def _ensure_table(url: str) -> None:
    with _INIT_LOCK:
        if url in _initialized:
            return
        engine = DocumentMetadataStore._get_or_create_sync_engine(url)
        ensure_schema(engine, _files.name, _create_files)
        ensure_schema(engine, _marks.name, _create_marks)
        _initialized.add(url)


@contextlib.contextmanager
def _transaction():
    url = _db_url()
    _ensure_table(url)
    with DocumentMetadataStore._get_or_create_sync_engine(url).begin() as conn:
        yield conn


def _row_from(record) -> FileRow:
    return FileRow(
        file_name=record.file_name,
        sha256=record.sha256,
        size_bytes=int(record.size_bytes),
        ingested_sha256=record.ingested_sha256,
        chunk_format_version=None if record.chunk_format_version is None else int(record.chunk_format_version),
        mark_generation=int(record.mark_generation),
        job_mark_generation=None if record.job_mark_generation is None else int(record.job_mark_generation),
    )


def list_files() -> dict[str, FileRow]:
    with _transaction() as conn:
        return {record.file_name: _row_from(record) for record in conn.execute(select(_files))}


def get_file(name: str) -> FileRow | None:
    with _transaction() as conn:
        record = conn.execute(select(_files).where(_files.c.file_name == name)).first()
    return _row_from(record) if record is not None else None


def record(name: str, sha256: str, size_bytes: int) -> FileRow:
    require_name(name)
    values = {"sha256": sha256, "size_bytes": size_bytes}
    with _transaction() as conn:
        insert = postgresql.insert if conn.dialect.name == "postgresql" else sqlite.insert
        conn.execute(
            insert(_files)
            .values(file_name=name, **values)
            .on_conflict_do_update(index_elements=[_files.c.file_name], set_={**values, "uploaded_at": func.now()})
        )
        return _row_from(conn.execute(select(_files).where(_files.c.file_name == name)).one())


def forget(name: str) -> None:
    require_name(name)
    with _transaction() as conn:
        conn.execute(delete(_files).where(_files.c.file_name == name))
        conn.execute(delete(_marks).where(_marks.c.file_name == name))


@dataclass(frozen=True)
class FileMark:
    country_id: str | None = None
    edition_id: str | None = None
    released: bool | None = None

    @classmethod
    def of(cls, record) -> FileMark:
        return cls(country_id=record.country_id, edition_id=record.edition_id, released=record.released)


def set_mark(name: str, mark: FileMark) -> None:
    require_name(name)
    values = {"country_id": mark.country_id, "edition_id": mark.edition_id, "released": mark.released}
    with _transaction() as conn:
        insert = postgresql.insert if conn.dialect.name == "postgresql" else sqlite.insert
        conn.execute(
            insert(_marks)
            .values(file_name=name, **values)
            .on_conflict_do_update(index_elements=[_marks.c.file_name], set_={**values, "marked_at": func.now()})
        )
        conn.execute(
            update(_files).where(_files.c.file_name == name).values(mark_generation=_files.c.mark_generation + 1)
        )


def begin_job(name: str) -> FileMark | None:
    with _transaction() as conn:
        conn.execute(
            update(_files).where(_files.c.file_name == name).values(job_mark_generation=_files.c.mark_generation)
        )
        record = conn.execute(select(_marks).where(_marks.c.file_name == name)).first()
    return FileMark.of(record) if record is not None else None


LEGACY_CORPUS_COUNTRY = "AT"
_BACKFILL_DONE = "__legacy_country_backfill_done__"


def legacy_unmarked() -> list[str]:
    with _transaction() as conn:
        if conn.execute(select(_marks.c.file_name).where(_marks.c.file_name == _BACKFILL_DONE)).first():
            return []
        rows = conn.execute(
            select(_files.c.file_name)
            .outerjoin(_marks, _marks.c.file_name == _files.c.file_name)
            .where(_marks.c.file_name.is_(None))
        )
        return sorted(row.file_name for row in rows)


def record_legacy_backfill() -> None:
    with _transaction() as conn:
        insert = postgresql.insert if conn.dialect.name == "postgresql" else sqlite.insert
        conn.execute(
            insert(_marks).values(file_name=_BACKFILL_DONE).on_conflict_do_nothing(index_elements=[_marks.c.file_name])
        )


def get_mark(name: str) -> FileMark | None:
    with _transaction() as conn:
        record = conn.execute(select(_marks).where(_marks.c.file_name == name)).first()
    return FileMark.of(record) if record is not None else None


def released_to(name: str, countries: Iterable[str]) -> bool:
    mark = get_mark(name)
    return mark is not None and mark.released is not False and mark.country_id in set(countries)


def list_marks() -> dict[str, FileMark]:
    with _transaction() as conn:
        return {record.file_name: FileMark.of(record) for record in conn.execute(select(_marks))}


def mark_ingested(name: str, sha256: str, chunk_format_version: int) -> bool:
    with _transaction() as conn:
        result = conn.execute(
            update(_files)
            .where(
                _files.c.file_name == name,
                _files.c.sha256 == sha256,
                _files.c.job_mark_generation == _files.c.mark_generation,
            )
            .values(ingested_sha256=sha256, chunk_format_version=chunk_format_version)
        )
    return result.rowcount == 1


def read_again(name: str | None = None) -> None:
    statement = update(_files).values(mark_generation=_files.c.mark_generation + 1)
    if name is not None:
        statement = statement.where(_files.c.file_name == name)
    with _transaction() as conn:
        conn.execute(statement)


def forget_ingested(name: str | None = None) -> None:
    statement = update(_files).values(ingested_sha256=None, chunk_format_version=None)
    if name is not None:
        statement = statement.where(_files.c.file_name == name)
    with _transaction() as conn:
        conn.execute(statement)
