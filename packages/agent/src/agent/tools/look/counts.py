from __future__ import annotations

import logging
import re
from collections.abc import Sequence
from typing import Any

from agent.cards.look_card import MAX_COUNT_RINGS
from agent.cards.look_card import MAX_LOOK_COUNTS
from agent.cards.models import answer_card_adapter
from agent.cards.registry import get_card_registry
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


def note_count(document_id: str, file_name: str, found: Count) -> bool:
    registry = get_card_registry()
    if registry is None or not document_id or not (found.boxes or found.unsure):
        return False
    rings = [{"region": box} for box in map(clamp_region, found.boxes) if box is not None]
    rings += [{"region": box, "unsure": True} for box in map(clamp_region, found.unsure) if box is not None]
    count: dict[str, Any] = {
        "page": found.page,
        "total": found.total,
        "unsure": len(found.unsure),
        "rings": rings[:MAX_COUNT_RINGS],
    }
    if found.looked_for:
        count["what"] = found.looked_for[:80]
    if (within := clamp_region(found.within)) is not None and within != [0.0, 0.0, 1.0, 1.0]:
        count["within"] = within
    registry.hold(HELD, {"document": {"id": document_id, "name": file_name, "shelf": "stored"}, "count": count})
    return True


def take_counts() -> list[dict[str, Any]]:
    registry = get_card_registry()
    return registry.take_held(HELD) if registry is not None else []


def _numbers(content: str) -> set[int]:
    return {int(number) for number in re.findall(r"(?<![\d.,])\d{1,5}(?![\d,]|\.\d)", content)}


def _same(count: dict[str, Any]) -> tuple[Any, ...]:
    return count["page"], (count.get("what") or "").casefold(), tuple(count.get("within") or ())


def stated_counts(held: Sequence[dict[str, Any]], content: str) -> list[dict[str, Any]]:
    latest = {(document_key(e["document"]), _same(e["count"])): e for e in held}
    entries = list(latest.values())
    said = _numbers(content)
    if sum(e["count"]["total"] for e in entries) in said and len(entries) > 1:
        return entries
    return [e for e in entries if {e["count"]["total"], e["count"]["total"] + e["count"]["unsure"]} & said]


def place_counts(content: str, held: Sequence[dict[str, Any]]) -> int:
    registry = get_card_registry()
    if registry is None or not held:
        return 0
    try:
        return sum(_land(registry, e["document"], e["count"]) for e in stated_counts(held, content))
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
