from __future__ import annotations

import hashlib
import os
from pathlib import Path
from typing import Any

from agent_testing.file_service import StandIn
from sqlalchemy import delete

from agent import corpus_store


def install(monkeypatch, tmp_path: Path) -> None:
    monkeypatch.setenv("SUMMARY_DB", os.environ.get("TEST_CORPUS_DB") or f"sqlite:///{tmp_path / 'corpus.db'}")
    with corpus_store._transaction() as conn:
        conn.execute(delete(corpus_store._files))


def list_file(name: str, data: bytes) -> corpus_store.FileRow:
    return corpus_store.record(name, hashlib.sha256(data).hexdigest(), len(data))


def hold(stand_in: StandIn, name: str, data: bytes, **held: Any) -> corpus_store.FileRow:
    row = list_file(name, data)
    stand_in.hold(row.file_id, data=data, organisation=corpus_store.PLATFORM_ORGANIZATION, sha256=row.sha256, **held)
    return row
