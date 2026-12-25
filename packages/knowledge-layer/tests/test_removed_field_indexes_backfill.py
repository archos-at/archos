from __future__ import annotations

import json
import runpy
from pathlib import Path

import pytest
from knowledge_layer.vector_store import INDEXED_FIELDS
from knowledge_layer.vector_store import get_store
from knowledge_layer_testing.vector_store import record
from knowledge_layer_testing.vector_store import write
from qdrant_client import models

ROOT = Path(__file__).resolve().parents[3]
MANIFEST = ROOT / "apps" / "workspace" / "backfills" / "qdrant-removed-field-indexes" / "backfill.json"
SCOPE = "proj_removed_field_indexes"


def _script() -> dict:
    interpreter, script = json.loads(MANIFEST.read_text(encoding="utf-8"))["command"]
    assert interpreter == "python"
    return runpy.run_path(str(ROOT / script.removeprefix("/app/")), run_name="registered_backfill")


def _collection() -> str:
    client = get_store().client
    alias = get_store().alias(SCOPE)
    return next(entry.collection_name for entry in client.get_aliases().aliases if entry.alias_name == alias)


def _run(capsys, *extra: str) -> tuple[int, dict]:
    code = _script()["main"](list(extra))
    [line] = [json.loads(raw) for raw in capsys.readouterr().out.splitlines() if raw.startswith('{"event":')]
    return code, line


@pytest.fixture
def old_indexes(fresh_qdrant_store) -> str:
    write(SCOPE, [record("alt", "alt.pdf")])
    client, collection = get_store().client, _collection()
    fields = _script()["REMOVED_FIELDS"]
    for field in fields:
        client.create_payload_index(collection, field, field_schema=models.PayloadSchemaType.KEYWORD, wait=True)
    [point], _ = client.scroll(collection, limit=1)
    client.set_payload(collection, payload={field: "kept" for field in fields}, points=[point.id], wait=True)
    return collection


def test_no_removed_field_is_indexed_by_the_code():
    removed = _script()["REMOVED_FIELDS"]
    assert len(removed) == 11
    assert not removed & INDEXED_FIELDS


def test_the_indexes_go_and_the_payload_stays(old_indexes, capsys):
    client, removed = get_store().client, _script()["REMOVED_FIELDS"]
    before = set(client.get_collection(old_indexes).payload_schema)

    code, dry = _run(capsys)
    assert code == 0 and set(dry["indexes"][old_indexes]) == removed and dry["written"] == 0
    assert set(client.get_collection(old_indexes).payload_schema) == before
    assert _run(capsys, "--check")[0] == 1

    code, applied = _run(capsys, "--apply")
    assert code == 0 and applied["written"] >= len(removed) and applied["after"] == 0
    assert set(client.get_collection(old_indexes).payload_schema) == before - removed

    [point], _ = client.scroll(old_indexes, limit=1)
    assert {point.payload[field] for field in removed} == {"kept"}
    assert _run(capsys, "--check")[0] == 0
    assert _run(capsys, "--apply")[1]["before"] == 0


def test_it_stops_when_the_code_still_indexes_a_field(old_indexes, capsys, monkeypatch):
    from knowledge_layer import vector_store

    monkeypatch.setattr(vector_store, "INDEXED_FIELDS", INDEXED_FIELDS | {"parties"})

    code, line = _run(capsys, "--apply")
    assert code == 2 and line["event"] == "backfill.failed"
    assert "parties" in get_store().client.get_collection(old_indexes).payload_schema
