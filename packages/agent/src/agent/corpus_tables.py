from __future__ import annotations

from sqlalchemy import BigInteger
from sqlalchemy import Boolean
from sqlalchemy import Column
from sqlalchemy import DateTime
from sqlalchemy import Integer
from sqlalchemy import MetaData
from sqlalchemy import Table
from sqlalchemy import Text
from sqlalchemy import func
from sqlalchemy import text
from sqlalchemy.schema import CreateTable

from agent.common.db_utils import present_columns

_METADATA = MetaData()
files = Table(
    "oib_corpus_files",
    _METADATA,
    Column("file_name", Text, primary_key=True),
    Column("sha256", Text, nullable=False),
    Column("size_bytes", BigInteger, nullable=False),
    Column("uploaded_at", DateTime(timezone=True), nullable=False, server_default=func.now()),
    Column("ingested_sha256", Text, nullable=True),
    Column("chunk_format_version", Integer, nullable=True),
    Column("mark_generation", Integer, nullable=False, server_default="0"),
    Column("job_mark_generation", Integer, nullable=True),
)

ADDED_FILE_COLUMNS = {"mark_generation": "INTEGER NOT NULL DEFAULT 0", "job_mark_generation": "INTEGER"}
DROPPED_FILE_COLUMNS = ("storage_key",)

marks = Table(
    "oib_corpus_marks",
    _METADATA,
    Column("file_name", Text, primary_key=True),
    Column("country_id", Text, nullable=True),
    Column("edition_id", Text, nullable=True),
    Column("released", Boolean, nullable=True),
    Column("marked_at", DateTime(timezone=True), nullable=False, server_default=func.now()),
)


ADDED_MARK_COLUMNS = {"released": "BOOLEAN"}


def _create(conn, table: Table, added: dict[str, str], dropped: tuple[str, ...] = ()) -> None:
    conn.execute(CreateTable(table, if_not_exists=True))
    present = present_columns(conn, table.name)
    for name, column_type in added.items():
        if name not in present:
            # nosemgrep: python.sqlalchemy.security.audit.avoid-sqlalchemy-text.avoid-sqlalchemy-text
            conn.execute(text(f"ALTER TABLE {table.name} ADD COLUMN {name} {column_type}"))
    for name in dropped:
        if name in present:
            # nosemgrep: python.sqlalchemy.security.audit.avoid-sqlalchemy-text.avoid-sqlalchemy-text
            conn.execute(text(f"ALTER TABLE {table.name} DROP COLUMN {name}"))


def create_files(conn) -> None:
    _create(conn, files, ADDED_FILE_COLUMNS, DROPPED_FILE_COLUMNS)


def create_marks(conn) -> None:
    _create(conn, marks, ADDED_MARK_COLUMNS)
