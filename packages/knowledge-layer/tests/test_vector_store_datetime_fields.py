from __future__ import annotations

from unittest.mock import MagicMock

import pytest
from knowledge_layer.vector_store import as_rfc3339
from knowledge_layer.vector_store import chunk_metadata
from knowledge_layer.vector_store import coerce_field
from knowledge_layer.vector_store import schema
from knowledge_layer.vector_store import translate
from knowledge_layer_testing.chunk_writer import ChunkRecord
from knowledge_layer_testing.chunk_writer import build_payload
from qdrant_client import models


class TestSchema:
    def test_ensure_payload_indexes_creates_the_datetime_indexes_on_a_live_collection(self):
        old_fields = schema.INDEXED_FIELDS - set(schema.DATETIME_FIELDS)
        client = MagicMock()
        client.get_collection.return_value.payload_schema = {name: MagicMock() for name in old_fields}

        created = schema.ensure_payload_indexes(client, "piloti_office_v1")

        assert created == sorted(schema.DATETIME_FIELDS)
        made = {call.args[1]: call.kwargs["field_schema"] for call in client.create_payload_index.call_args_list}
        assert made == {name: models.PayloadSchemaType.DATETIME for name in schema.DATETIME_FIELDS}


class TestCoercion:
    @pytest.mark.parametrize(
        ("raw", "expected"),
        [
            ("2026-01-31", "2026-01-31T00:00:00Z"),
            ("2026-01-31T10:00:00+02:00", "2026-01-31T08:00:00Z"),
            ("2026-01-31T10:00:00Z", "2026-01-31T10:00:00Z"),
            ("2026:01:31 10:15:00", "2026-01-31T10:15:00Z"),
        ],
    )
    def test_a_date_becomes_rfc3339_utc(self, raw, expected):
        assert as_rfc3339(raw) == expected
        assert coerce_field("document_date", raw) == expected

    @pytest.mark.parametrize("raw", ["", "  ", "Frühling 2026", "2026-13-40", 20260131, True, None])
    def test_an_unparsable_value_is_dropped_not_raised(self, raw):
        assert coerce_field("added_at", raw) is None

    def test_a_chunk_with_an_unparsable_date_is_written_without_it(self):
        record = ChunkRecord("c1", "Text", [0.1], {"file_name": "a.pdf"})
        payload = build_payload("proj_a", record, {"document_date": "bald", "added_at": "2026-02-01"})

        assert "document_date" not in payload
        assert payload["added_at"] == "2026-02-01T00:00:00Z"


class TestTheChunk:
    def test_the_dates_are_the_stores_not_the_chunks(self):
        record = ChunkRecord("c1", "Text", [0.1], {"file_name": "a.pdf"})
        enriched = build_payload("proj_a", record, {"document_date": "2026-03-05", "added_at": "2026-04-01"})

        assert not set(schema.DATETIME_FIELDS) & set(chunk_metadata(enriched))


class TestRangeFilter:
    def test_a_date_only_bound_compiles_to_a_datetime_range(self):
        (condition,) = translate({"document_date": {"$gte": "2026-01-01"}}).must[0:1] or []
        range_ = condition.must[0].range if isinstance(condition, models.Filter) else condition.range

        assert range_ == models.DatetimeRange(gte="2026-01-01T00:00:00Z")

    def test_a_closed_interval_on_added_at(self):
        flt = translate({"$and": [{"added_at": {"$gte": "2026-01-01"}}, {"added_at": {"$lt": "2026-02-01"}}]})

        ranges = []

        def walk(part):
            if isinstance(part, models.Filter):
                for child in (part.must or []) + (part.should or []):
                    walk(child)
            else:
                ranges.append(part.range)

        walk(flt)
        assert ranges == [
            models.DatetimeRange(gte="2026-01-01T00:00:00Z"),
            models.DatetimeRange(lt="2026-02-01T00:00:00Z"),
        ]

    def test_an_unreadable_date_raises_rather_than_matching_everything(self):
        with pytest.raises(ValueError, match="needs an ISO 8601 date"):
            translate({"document_date": {"$gte": "letztes Jahr"}})
