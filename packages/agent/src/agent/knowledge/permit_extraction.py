from __future__ import annotations

from collections.abc import Iterable
from typing import Any

LEGACY_RECORD_KINDS: dict[str, str] = {
    "bewilligung": "approval",
    "nachforderung": "information_request",
    "ablehnung": "refusal",
    "sonstiges": "other",
}
LEGACY_REQUIREMENT_KINDS: dict[str, str] = {
    "auflage": "condition",
    "nachforderung": "information_request",
    "hinweis": "note",
}


def canonical_record_kind(value: object) -> str:
    text = str(value)
    return LEGACY_RECORD_KINDS.get(text, text)


def canonical_requirement_kind(value: object) -> str:
    text = str(value)
    return LEGACY_REQUIREMENT_KINDS.get(text, text)


def pages_with_markers(pages: Iterable[tuple[Any, str]]) -> str:
    parts: list[str] = []
    last_label = None
    for label, text in pages:
        body = (text or "").strip()
        if not body:
            continue
        label = str(label).strip() if label not in (None, "") else None
        if label and label != last_label:
            parts.append(f"[Seite {label}]")
            last_label = label
        parts.append(body)
    return "\n\n".join(parts)


def llm_model_name(llm: Any) -> str:
    for attr in ("model_name", "model"):
        value = getattr(llm, attr, None)
        if isinstance(value, str) and value:
            return value
    return "unknown"
