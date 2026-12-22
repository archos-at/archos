from __future__ import annotations

import re
from pathlib import Path

from knowledge_layer.vector_store import schema

WRITER = (Path(__file__).resolve().parents[3] / "apps/files/service/src/outside/index.rs").read_text(encoding="utf-8")


def _fields(name: str) -> set[str]:
    listed = re.search(rf"^const {name}: \[&str; \d+\] = \[(.*?)\];", WRITER, re.DOTALL | re.MULTILINE)
    assert listed, f"index.rs declares no {name}"
    return set(re.findall(r'"([^"]+)"', listed[1]))


def _value(name: str) -> str:
    found = re.search(rf"^const {name}: [^=]+ = \"?([^\";]+)\"?;", WRITER, re.MULTILINE)
    assert found, f"index.rs declares no {name}"
    return found[1]


def test_the_file_service_and_the_search_index_the_same_payload_fields():
    assert _fields("KEYWORD_FIELDS") | {_value("TENANT_FIELD")} == set(schema.KEYWORD_FIELDS)
    assert _fields("INTEGER_FIELDS") == set(schema.INTEGER_FIELDS)
    assert _fields("DATETIME_FIELDS") == set(schema.DATETIME_FIELDS)
    assert _fields("BOOL_FIELDS") == set(schema.BOOL_FIELDS)
    assert (_value("TEXT_FIELD"), _value("STEMMED_FIELD")) == schema.TEXT_FIELDS


def test_documents_are_analysed_and_written_as_the_search_asks_them():
    assert (_value("BM25_MODEL"), _value("STEMMER_LANGUAGE")) == (schema.BM25_MODEL, schema.BM25_OPTIONS["language"])
    assert '("ascii_folding".to_owned(), true.into())' in WRITER
    assert (_value("DENSE"), _value("LEXICAL")) == (schema.DENSE, schema.LEXICAL)
    assert int(_value("WRITE_CONSISTENCY")) == schema.WRITE_CONSISTENCY_FACTOR == 1
