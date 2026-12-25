from __future__ import annotations

import logging
import re
from collections.abc import Sequence
from typing import Any

from agent.citations.citation_keys import parse_citation_key
from agent.citations.entries import SourceEntry

logger = logging.getLogger(__name__)


_VALUE_ZAHL_RE = re.compile(
    r"\b\d+(?:[.,]\d+)?\s*(?:m²|m³|cm\b|mm\b|km\b|m\b|dB\b|%|°C\b|kWh\b|Stpl\.?\b|Stück\b|kg\b|\bh\b|min\b)",
    re.IGNORECASE,
)


_VALUE_KLASSE_RE = re.compile(
    r"\b(?:REI|EI?|R|F)\s*-?\s*\d{2,3}\b|\bGK\s*\d\b|\b\w*klasse\s+\d\b",
    re.IGNORECASE,
)


_VALUE_DEADLINE_RE = re.compile(
    r"\b\d+\s*(?:Tag|Woche|Monat|Jahr|Stunde|Minute|Sekunde)\w*\b"
    r"|\b(?:ein(?:e|er|em|en|es)?|zwei|drei|vier|fünf|sechs|sieben|acht|neun|zehn|elf|zwölf)"
    r"\s+(?:Tag|Woche|Monat|Jahr|Stunde|Minute|Sekunde)\w*\b"
    r"|\bbinnen\b|\bunverzüglich\b",
    re.IGNORECASE,
)


_VALUE_MIN_MATCHABLE_NAME_CHARS = 4


def _copyable_value_present(text: str) -> bool:
    if not text:
        return False
    return bool(_VALUE_ZAHL_RE.search(text) or _VALUE_KLASSE_RE.search(text) or _VALUE_DEADLINE_RE.search(text))


def _turn_source_names(turn_sources: Sequence[SourceEntry]) -> frozenset[str]:
    from agent.common.provenance import normalize_document_name

    names: set[str] = set()
    for entry in turn_sources or ():
        file_name, _page = parse_citation_key(entry.citation_key or "")
        base_name = file_name.rsplit("/", 1)[-1]
        names.update(normalize_document_name(value) for value in (base_name, entry.title))
    names.discard("")
    return frozenset(names)


def _names_turn_source(signal: str, names: frozenset[str]) -> bool:
    from agent.common.provenance import normalize_document_name

    named = normalize_document_name(signal)
    if len(named) < _VALUE_MIN_MATCHABLE_NAME_CHARS:
        return False
    return any(name in named or named in name for name in names if len(name) >= _VALUE_MIN_MATCHABLE_NAME_CHARS)


def drop_ungrounded_trailer_values(
    meta: dict[str, Any] | None,
    turn_sources: Sequence[SourceEntry],
) -> dict[str, Any] | None:
    if not meta:
        return None
    sources = list(turn_sources or [])
    if not sources:
        return meta
    names = _turn_source_names(sources)
    pruned = dict(meta)

    verdict = pruned.get("verdict")
    if isinstance(verdict, dict):
        reference = verdict.get("reference")
        document = reference.get("document") if isinstance(reference, dict) else None
        if _copyable_value_present(str(verdict.get("value") or "")) and not (
            isinstance(document, str) and _names_turn_source(document, names)
        ):
            pruned.pop("verdict", None)

    if not any(key != "v" for key in pruned):
        return None
    return pruned
