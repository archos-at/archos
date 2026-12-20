from __future__ import annotations

import logging
import re
from collections.abc import Iterator
from collections.abc import Sequence
from contextlib import contextmanager
from contextvars import ContextVar
from typing import Any

from agent.cards.look_card import MAX_COUNT_RINGS
from agent.cards.look_card import MAX_LOOK_COUNTS
from agent.cards.models import answer_card_adapter
from agent.cards.registry import get_card_registry
from agent.drawings.sheet_count import MAX_LISTED
from agent.drawings.sheet_count import Count

from .cards import CARD_TYPE
from .cards import clamp_region
from .cards import document_key

logger = logging.getLogger(__name__)

HELD = "count"

RINGED = (
    "Every place found is ringed on the plan, dashed where it is to check, once the answer states the number: "
    "there is no need to highlight them."
)
PARTLY_RINGED = (
    "Only some of the places found are ringed on the plan, dashed where it is to check, once the answer "
    "states the number; the others are not marked, so say that only some are ringed."
)


def _ringed(found: Count, kept: int) -> str:
    listed = len(found.boxes) + len(found.unsure)
    every = len(found.boxes) >= found.total and len(found.unsure) < MAX_LISTED and kept == listed
    return RINGED if every else PARTLY_RINGED


def _room_for(registry: Any, document: dict[str, Any], count: dict[str, Any]) -> bool:
    key = document_key(document)
    held = {_same(e["count"]) for e in registry.held(HELD) if document_key(e["document"]) == key}
    return _same(count) in held or len(held) < MAX_LOOK_COUNTS


_counted_for_the_door: ContextVar[list[dict[str, Any]] | None] = ContextVar("counted_for_the_door", default=None)


@contextmanager
def counting_for_the_door() -> Iterator[list[dict[str, Any]]]:
    counted: list[dict[str, Any]] = []
    token = _counted_for_the_door.set(counted)
    try:
        yield counted
    finally:
        _counted_for_the_door.reset(token)


def note_count(document_id: str, file_name: str, found: Count, revision_id: str | None = None) -> str:
    registry = get_card_registry()
    door = _counted_for_the_door.get()
    if (registry is None and door is None) or not document_id or not (found.boxes or found.unsure):
        return ""
    rings = [{"region": box} for box in map(clamp_region, found.boxes) if box is not None]
    rings += [{"region": box, "unsure": True} for box in map(clamp_region, found.unsure) if box is not None]
    count: dict[str, Any] = {
        "page": found.page,
        "total": found.total,
        "unsure": len(found.unsure),
        "rings": rings[:MAX_COUNT_RINGS],
    }
    if revision_id:
        count["revision_id"] = revision_id
    if found.looked_for:
        count["what"] = found.looked_for[:80]
    if (within := clamp_region(found.within)) is not None and within != [0.0, 0.0, 1.0, 1.0]:
        count["within"] = within
    document = {"id": document_id, "name": file_name, "shelf": "stored"}
    held: dict[str, Any] = {"document": document, "count": count}
    if found.with_example > found.total and (example := clamp_region(found.example)) is not None:
        held["example"] = example
    if found.symbol is not None and found.symbol.meaning:
        held["meaning"] = found.symbol.meaning
    ringed = _ringed(found, len(count["rings"]))
    if registry is None and door is not None:
        door.append({**held, "ringed": ringed == RINGED})
        return ""
    return hold_count(held, ringed)


def hold_count(held: dict[str, Any], ringed: str) -> str:
    registry = get_card_registry()
    if registry is None or not _room_for(registry, held["document"], held["count"]):
        return ""
    registry.hold(HELD, held)
    return ringed


def hold_door_count(counted: dict[str, Any]) -> str:
    document, count = counted.get("document"), counted.get("count")
    if not isinstance(document, dict) or not isinstance(count, dict) or not document.get("id"):
        return ""
    held = {key: value for key, value in counted.items() if key != "ringed"}
    return hold_count(held, RINGED if counted.get("ringed") else PARTLY_RINGED)


def take_counts() -> list[dict[str, Any]]:
    registry = get_card_registry()
    return registry.take_held(HELD) if registry is not None else []


_SENTENCES = re.compile(r"(?<=[.!?])\s+(?=[A-ZÄÖÜ])|\n+")
_NUMBER = re.compile(r"(?<![\d.,/])(?<!\d:)\d{1,5}(?![\d,/]|[.:]\d)")
_PAGE_OR_NUMBER_BEFORE = re.compile(
    r"\b(?:seite|s\.|page|p\.|blatt|nr\.|index|maßstab|raum|zimmer|room|top|achse|axis)\s*$", re.IGNORECASE
)
_UNIT_AFTER = re.compile(r"\s*(?:m²|m2|m³|m\b|cm|mm|%|€|°|\.\s*(?:og|ug|dg|stock|geschoss))", re.IGNORECASE)
_ENDINGS = ("en", "es", "e", "n", "s")
_WORDS = {
    **dict.fromkeys(("zwei", "two"), 2),
    **dict.fromkeys(("drei", "three"), 3),
    **dict.fromkeys(("vier", "four"), 4),
    **dict.fromkeys(("fünf", "five"), 5),
    **dict.fromkeys(("sechs", "six"), 6),
    **dict.fromkeys(("sieben", "seven"), 7),
    **dict.fromkeys(("acht", "eight"), 8),
    **dict.fromkeys(("neun", "nine"), 9),
    **dict.fromkeys(("zehn", "ten"), 10),
    **dict.fromkeys(("elf", "eleven"), 11),
    **dict.fromkeys(("zwölf", "twelve"), 12),
}
_NUMBER_WORD = re.compile(r"\b(?:" + "|".join(_WORDS) + r")\b", re.IGNORECASE)


def _stem(words: str) -> str:
    word = max(re.findall(r"\w+", words.casefold()), key=len, default="")
    ending = next((end for end in _ENDINGS if word.endswith(end) and len(word) - len(end) >= 2), "")
    return word[: len(word) - len(ending)]


def _counted_numbers(sentence: str) -> set[int]:
    found = [(match, int(match.group())) for match in _NUMBER.finditer(sentence)]
    found += [(match, _WORDS[match.group().casefold()]) for match in _NUMBER_WORD.finditer(sentence)]
    return {
        number
        for match, number in found
        if not _PAGE_OR_NUMBER_BEFORE.search(sentence[: match.start()])
        and not _UNIT_AFTER.match(sentence[match.end() :])
    }


def _said(content: str, entries: Sequence[dict[str, Any]]) -> set[int]:
    sentences = [sentence for sentence in _SENTENCES.split(content) if sentence.strip()]
    stems = {_stem(word) for e in entries for word in (e["count"].get("what"), e.get("meaning")) if word} - {""}
    naming = [sentence for sentence in sentences if any(stem in sentence.casefold() for stem in stems)]
    return {number for sentence in naming or sentences for number in _counted_numbers(sentence)}


def _same(count: dict[str, Any]) -> tuple[Any, ...]:
    return count["page"], (count.get("what") or "").casefold(), tuple(count.get("within") or ())


Reading = tuple[int, dict[str, Any]]


def _readings(entry: dict[str, Any]) -> list[Reading]:
    count = entry["count"]
    options = [count]
    if "example" in entry:
        rings = [{"region": entry["example"]}, *count["rings"]][:MAX_COUNT_RINGS]
        options.append({**count, "total": count["total"] + 1, "rings": rings})
    return [(said, option) for option in options for said in (option["total"], option["total"] + option["unsure"])]


def _summed(readings: Sequence[list[Reading]], said: set[int]) -> list[dict[str, Any]] | None:
    for variant in range(4):
        chosen = [options[variant if variant < len(options) else variant % 2] for options in readings]
        if sum(number for number, _ in chosen) in said:
            return [count for _, count in chosen]
    return None


def stated_counts(held: Sequence[dict[str, Any]], content: str) -> list[tuple[dict[str, Any], dict[str, Any]]]:
    latest = {(document_key(e["document"]), _same(e["count"])): e for e in held}
    entries = list(latest.values())
    said = _said(content, entries)
    readings = [_readings(e) for e in entries]
    summed = _summed(readings, said) if len(entries) > 1 else None
    counts = summed or [next((count for number, count in options if number in said), None) for options in readings]
    return [(e["document"], count) for e, count in zip(entries, counts, strict=True) if count is not None]


def place_counts(content: str, held: Sequence[dict[str, Any]]) -> int:
    registry = get_card_registry()
    if registry is None or not held:
        return 0
    try:
        return sum(_land(registry, document, count) for document, count in stated_counts(held, content))
    except Exception:  # noqa: BLE001 - the rings on the page are never worth the answer
        logger.warning("The places a count found could not be kept with the answer", exc_info=True)
        return 0


def _land(registry: Any, document: dict[str, Any], count: dict[str, Any]) -> bool:
    key = document_key(document)
    cards = registry.snapshot()
    index = next(
        (i for i, card in enumerate(cards) if card.get("type") == CARD_TYPE and document_key(card["document"]) == key),
        None,
    )
    card = dict(cards[index]) if index is not None else {"type": CARD_TYPE, "document": document, "items": []}
    counts = list(card.get("counts") or [])
    if len(counts) >= MAX_LOOK_COUNTS:
        return False
    card["counts"] = [*counts, count]
    built = answer_card_adapter.validate_python(card).model_dump(exclude_none=True)
    if index is None:
        registry.add(built)
    else:
        registry.replace(index, built)
    return True
