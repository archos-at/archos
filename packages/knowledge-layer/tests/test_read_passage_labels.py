from __future__ import annotations

import asyncio
from types import SimpleNamespace

from knowledge_layer.read_passage import labels
from knowledge_layer.read_passage.models import Fetched
from knowledge_layer.read_passage.models import PassageTarget

TARGET = PassageTarget(collection="base_at", file_name="oib-begriffsbestimmungen-2019.pdf", shelf="base")


def _chunk(clause_id: str) -> SimpleNamespace:
    return SimpleNamespace(metadata={"clause_id": clause_id})


def _stored(clause: str, held: list[str], monkeypatch) -> tuple[str | None, list[dict]]:
    asked: list[dict] = []

    async def fetch_all(targets, filters_for, query, top_k):
        asked.extend(filters_for(target) for target in targets)
        return Fetched(chunks=[_chunk(each) for each in held], failures=[], structural=True)

    monkeypatch.setattr(labels, "_fetch_all", fetch_all)
    return asyncio.run(labels.stored_clause([TARGET], clause)), asked


def test_the_printed_heading_reads_the_passage_stored_under_the_scanned_path(monkeypatch):
    held = ["OIB-RICHTLINIEN › Begriffsbestimmungen", "-Richtlinien › Begriffsbestimmungen"]

    stored, asked = _stored("Begriffsbestimmungen", held, monkeypatch)

    assert stored == "-Richtlinien › Begriffsbestimmungen"
    assert asked == [{"$and": [TARGET.selector, {"clause_title": {"$eq": "Begriffsbestimmungen"}}]}]


def test_a_label_no_stored_path_prints_as_finds_nothing(monkeypatch):
    stored, _asked = _stored(
        "Begriffsbestimmungen › Aufenthaltsraum", ["Begriffsbestimmungen › Aufenthaltsraum"], monkeypatch
    )

    assert stored is None
