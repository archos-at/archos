from __future__ import annotations

import re
from collections.abc import Mapping
from datetime import UTC
from datetime import date
from datetime import datetime
from typing import Any

from agent.knowledge.document_classification import canonical_doc_class

from .legacy_names import LEGACY_DOCUMENT_ID_FIELD
from .prefilter import FOLDER_FIELD
from .schema import BOOL_FIELDS
from .schema import CHUNK_ID_FIELD
from .schema import CHUNK_ORDINAL_FIELD
from .schema import DATETIME_FIELDS
from .schema import FACT_KEYS
from .schema import INDEXED_AT_FIELD
from .schema import INTEGER_FIELDS
from .schema import KEYWORD_FIELDS
from .schema import LEGACY_CHUNKING
from .schema import LEGACY_FIELDS
from .schema import PARAGRAPH_FIELD
from .schema import PROJECT_FACTS_FIELD
from .schema import PROJECT_STATUS_FIELD
from .schema import READING_ORDER_FIELD
from .schema import SCOPE_FIELD
from .schema import TEXT_FIELD
from .schema import TEXT_STEM_FIELD

LIST_FIELDS = frozenset({"tags", "topics", FOLDER_FIELD, PARAGRAPH_FIELD, "references", "dossier_facts", "parties"})

CHUNK_DOC_CLASS_FIELD = "chunk_doc_class"

_TRUE_STRINGS = frozenset({"true", "1", "yes", "ja"})
_FALSE_STRINGS = frozenset({"false", "0", "no", "nein", ""})


def paragraph_key(number: str) -> str:
    return f"§ {number.strip().rstrip('.')}".casefold()


def _as_bool(value: Any) -> bool | None:
    if isinstance(value, bool):
        return value
    if isinstance(value, str):
        folded = value.strip().casefold()
        if folded in _TRUE_STRINGS:
            return True
        if folded in _FALSE_STRINGS:
            return False
        return None
    if isinstance(value, (int, float)):
        return bool(value)
    return None


def _as_int(value: Any) -> int | None:
    try:
        return int(float(value))
    except TypeError, ValueError:
        return None


def as_rfc3339(value: Any) -> str | None:
    if isinstance(value, datetime):
        moment = value
    elif isinstance(value, date):
        moment = datetime(value.year, value.month, value.day)
    elif isinstance(value, str) and value.strip():
        text = value.strip()
        if re.fullmatch(r"\d{4}:\d{2}:\d{2}.*", text):
            text = text[:10].replace(":", "-") + text[10:]
        try:
            moment = datetime.fromisoformat(text)
        except ValueError:
            return None
    else:
        return None
    if moment.tzinfo is None:
        moment = moment.replace(tzinfo=UTC)
    return moment.astimezone(UTC).strftime("%Y-%m-%dT%H:%M:%SZ")


def coerce_field(key: str, value: Any) -> Any:
    if value is None:
        return None
    if key in INTEGER_FIELDS:
        return _as_int(value)
    if key in BOOL_FIELDS:
        return _as_bool(value)
    if key in DATETIME_FIELDS:
        return as_rfc3339(value)
    if key in LIST_FIELDS:
        items = value if isinstance(value, (list, tuple, set)) else [value]
        return [str(item) for item in items if item is not None and str(item)]
    if key in KEYWORD_FIELDS:
        return str(value)
    return value


def reference_value(kind: str, key: str) -> str:
    return f"{kind}:{key}".casefold()


PROJECT_STATUSES = ("active", "paused", "closed")


def _fact_values(key: str, value: Any) -> list[Any]:
    items = value if isinstance(value, (list, tuple, set)) else [value]
    if key == "building_class":
        return sorted({number for number in (_as_int(item) for item in items) if number is not None})
    return list(dict.fromkeys(str(item) for item in items if item is not None and str(item).strip()))


def project_payload(facts: Mapping[str, Any] | None, status: str) -> dict[str, Any]:
    if status not in PROJECT_STATUSES:
        raise ValueError(f"project status {status!r} is not one of {', '.join(PROJECT_STATUSES)}")
    shaped: dict[str, Any] = {}
    for key in FACT_KEYS:
        values = _fact_values(key, (facts or {}).get(key))
        if key == "federal_state":
            if values:
                shaped[key] = values[0]
        else:
            shaped[key] = values
    return {PROJECT_FACTS_FIELD: shaped, PROJECT_STATUS_FIELD: status}


STORE_ONLY_FIELDS = frozenset(
    {TEXT_FIELD, TEXT_STEM_FIELD, SCOPE_FIELD, CHUNK_ID_FIELD, READING_ORDER_FIELD}
    | {"office_id", "project_id", LEGACY_DOCUMENT_ID_FIELD}
    | {
        CHUNK_ORDINAL_FIELD,
        "folder_path",
        FOLDER_FIELD,
        "tags",
        "topics",
        "superseded",
        PROJECT_FACTS_FIELD,
        PROJECT_STATUS_FIELD,
        PARAGRAPH_FIELD,
        CHUNK_DOC_CLASS_FIELD,
        INDEXED_AT_FIELD,
        *DATETIME_FIELDS,
    }
)


def chunk_metadata(payload: Mapping[str, Any]) -> dict[str, Any]:
    metadata = {key: value for key, value in payload.items() if key not in STORE_ONLY_FIELDS}
    if CHUNK_DOC_CLASS_FIELD in payload:
        metadata.pop("doc_class", None)
        if payload[CHUNK_DOC_CLASS_FIELD]:
            metadata["doc_class"] = payload[CHUNK_DOC_CLASS_FIELD]
    if isinstance(metadata.get("doc_class"), str):
        metadata["doc_class"] = canonical_doc_class(metadata["doc_class"]) or metadata["doc_class"]
    return _english_clause_keys(metadata)


def _english_clause_keys(metadata: dict[str, Any]) -> dict[str, Any]:
    for new, old in LEGACY_FIELDS.items():
        if old in metadata and not old.startswith(PROJECT_FACTS_FIELD):
            legacy = metadata.pop(old)
            metadata.setdefault(new, legacy)
    chunking = metadata.get("chunking")
    if isinstance(chunking, str):
        metadata["chunking"] = {old: new for new, old in LEGACY_CHUNKING.items()}.get(chunking, chunking)
    return metadata
