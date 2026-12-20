from __future__ import annotations

import logging
import re
import unicodedata
from collections.abc import Iterable
from collections.abc import Iterator
from collections.abc import Sequence
from contextlib import contextmanager
from contextvars import ContextVar
from types import SimpleNamespace
from typing import Any
from uuid import uuid4

from agent.cards.look_card import MAX_LOOK_ITEMS
from agent.cards.models import answer_card_adapter
from agent.cards.registry import extend_or_add
from agent.cards.registry import get_card_registry
from agent.common.answer_places import AnswerPlace
from agent.common.answer_places import answer_places
from agent.common.page_region_words import where_on_the_page
from agent.common.retrieval_status import emit_look_step

logger = logging.getLogger(__name__)

CARD_TYPE = "look"
HELD = "look"


def _key(name: str | None) -> str:
    return unicodedata.normalize("NFC", name or "").strip().casefold()


def document_key(document: dict[str, Any]) -> str:
    if document.get("id"):
        return f"id:{document['id']}"
    return f"{document.get('shelf', 'stored')}:{_key(document.get('name'))}"


def clamp_region(region: Any) -> list[float] | None:
    if region is None:
        return None
    try:
        x, y, w, h = (min(1.0, max(0.0, float(share))) for share in region)
    except TypeError, ValueError:
        return None
    w, h = min(w, 1 - x), min(h, 1 - y)
    if w <= 0 or h <= 0:
        return None
    return [round(x, 4), round(y, 4), round(w, 4), round(h, 4)]


def _where(region: list[float] | None) -> str | None:
    if region is None:
        return None
    x, y, w, h = region
    return where_on_the_page(SimpleNamespace(x=x, y=y, w=w, h=h))


def _hold(document: dict[str, Any], item: dict[str, Any], read: str = "") -> int | None:
    registry = get_card_registry()
    if registry is None:
        return None
    entry: dict[str, Any] = {"document": document, "item": item}
    if read:
        entry["read"] = read
    return registry.hold(HELD, entry)


def looked_document(resolved: Any) -> dict[str, Any]:
    target = getattr(resolved, "target", None)
    document_id = getattr(target, "document_id", None) if target is not None else None
    base = target is None and not getattr(resolved, "collection", "")
    document: dict[str, Any] = {"name": resolved.file_name, "shelf": "base" if base else "stored"}
    if document_id:
        document["id"] = document_id
    return document


def note_look(
    resolved: Any,
    page: int,
    region: Any = None,
    question: str = "",
    reading: str = "",
    revision_id: str | None = None,
    read: str = "",
) -> None:
    try:
        document = looked_document(resolved)
        box = clamp_region(region)
        item: dict[str, Any] = {
            "origin": "look",
            "page": max(1, int(page or 1)),
            "frame": "page",
            "scope": "region" if box is not None else "overview",
        }
        optional = {
            "region": box,
            "revision_id": revision_id,
            "question": (question or "").strip()[:200] or None,
            "reading": (reading or "").strip()[:300] or None,
            "where": _where(box),
        }
        item.update({key: value for key, value in optional.items() if value is not None})
        look = {"document": document, "item": item, "read": (read or "").strip(), "shown": _may_show(resolved)}
        door = _looked_for_the_door.get()
        if get_card_registry() is None and door is not None:
            door.append(look)
            return
        show_look(look)
    except Exception:  # noqa: BLE001 - showing a look is never worth the look
        logger.warning("A look could not be recorded for the card and the Herleitung", exc_info=True)


def show_look(look: dict[str, Any]) -> None:
    document, item = look["document"], look["item"]
    number = _hold(document, item, read=str(look.get("read") or ""))
    if not look.get("shown"):
        return
    emit_look_step(
        number if number is not None else uuid4().hex[:8],
        document_name=document["name"],
        document_id=document.get("id"),
        revision_id=item.get("revision_id"),
        shelf=document["shelf"],
        page=item["page"],
        region=item.get("region"),
        where=item.get("where"),
        question=item.get("question"),
        reading=item.get("reading"),
    )


_looked_for_the_door: ContextVar[list[dict[str, Any]] | None] = ContextVar("looked_for_the_door", default=None)


@contextmanager
def looking_for_the_door() -> Iterator[list[dict[str, Any]]]:
    looked: list[dict[str, Any]] = []
    token = _looked_for_the_door.set(looked)
    try:
        yield looked
    finally:
        _looked_for_the_door.reset(token)


def _may_show(resolved: Any) -> bool:
    from agent.knowledge.restricted_use import may_name

    return may_name(getattr(resolved, "collection", "") or None)


def note_reference(
    document: dict[str, str],
    page: int,
    *,
    region: Sequence[float] | None = None,
    point: Sequence[float] | None = None,
    label: str = "",
) -> None:
    try:
        box = clamp_region(region)
        item: dict[str, Any] = {"origin": "reference", "page": max(1, int(page or 1)), "frame": "page"}
        if box is not None:
            item.update(scope="region", region=box, where=_where(box))
        elif point is not None:
            item.update(scope="point", point=[round(min(1.0, max(0.0, float(v))), 4) for v in point][:2])
        else:
            return
        if text := (label or "").strip()[:80]:
            item["label"] = text
        looked: dict[str, Any] = {"name": document.get("name") or "", "shelf": "stored"}
        if document.get("id"):
            looked["id"] = document["id"]
        _hold(looked, item)
    except Exception:  # noqa: BLE001 - showing a gesture is never worth the gesture
        logger.warning("A canvas reference could not be recorded for the look card", exc_info=True)


def take_looks() -> list[dict[str, Any]]:
    registry = get_card_registry()
    return registry.take_held(HELD) if registry is not None else []


def _cited_names(cited: Iterable[Any]) -> set[str]:
    from agent.citations.wire import source_entry_to_wire

    names: set[str] = set()
    for source in cited:
        entry = getattr(source, "entry", source)
        try:
            file_name = source_entry_to_wire(entry).get("file_name")
        except Exception:  # noqa: BLE001 - an unreadable source names no document
            continue
        if file_name:
            names.add(_key(str(file_name).rsplit("/", 1)[-1]))
    return names


_NOTHING_FOUND_RE = re.compile(
    r"\b(?:nothing|none|not\s+(?:visible|legible|readable|shown|present|found|recognisable|recognizable)"
    r"|no\s+\w+(?:\s+\w+)?\s+(?:visible|found|shown|present|legible))\b"
    r"|\bnichts\b|\bnicht\s+(?:erkennbar|sichtbar|lesbar|vorhanden|zu\s+sehen|zu\s+erkennen|gefunden)\b"
    r"|\bkein\w*\s+(?:\w+\s+){0,2}(?:erkennbar|sichtbar|lesbar|vorhanden|gefunden)\b",
    re.IGNORECASE,
)


def reports_nothing(reading: str | None) -> bool:
    return not (reading or "").strip() or _NOTHING_FOUND_RE.search(reading or "") is not None


def _evidence(entry: dict[str, Any]) -> bool:
    return entry["item"]["origin"] == "look" and not reports_nothing(entry["item"].get("reading"))


def relied_on(held: Sequence[dict[str, Any]], cited_names: set[str]) -> list[dict[str, Any]]:
    looked = {
        document_key(e["document"]): e["document"] for e in held if e["item"]["origin"] == "look" and _evidence(e)
    }
    relied = {key for key, document in looked.items() if _key(document.get("name")) in cited_names}
    crops = {document_key(e["document"]) for e in held if _evidence(e) and e["item"].get("scope") == "region"}
    return [
        entry
        for entry in held
        if entry["item"]["origin"] == "reference"
        or (
            _evidence(entry)
            and document_key(entry["document"]) in relied
            and (entry["item"].get("scope") == "region" or document_key(entry["document"]) not in crops)
        )
    ]


def relied_readings(held: Sequence[dict[str, Any]], cited: Iterable[Any] = ()) -> list[str]:
    try:
        looks = [e for e in held if e["item"]["origin"] == "look"]
        names = _cited_names(cited)
        mine = [e for e in looks if _key(e["document"].get("name")) in names] or looks
    except Exception:  # noqa: BLE001 - provenance is never worth the answer
        logger.warning("Could not decide which readings the answer relies on", exc_info=True)
        return []
    return [str(e.get("read") or e["item"]["reading"]) for e in mine if e.get("read") or e["item"].get("reading")]


def place_look_cards(held: Sequence[dict[str, Any]], cited: Iterable[Any] = ()) -> int:
    registry = get_card_registry()
    if registry is None or not held:
        return 0
    try:
        kept = relied_on(held, _cited_names(cited))
    except Exception:  # noqa: BLE001 - cards are an enhancement, never the answer
        logger.warning("Could not decide which looks the answer relies on", exc_info=True)
        return 0
    return sum(_land(registry, entry["document"], entry["item"]) for entry in kept)


def _land(registry: Any, document: dict[str, Any], item: dict[str, Any]) -> bool:
    key = document_key(document)

    def owns(card: dict[str, Any]) -> bool:
        return card.get("type") == CARD_TYPE and document_key(card.get("document") or {}) == key

    def build(items: list[dict[str, Any]]) -> dict[str, Any]:
        card = {"type": CARD_TYPE, "document": document, "items": items}
        return answer_card_adapter.validate_python(card).model_dump(exclude_none=True)

    return extend_or_add(registry, item, owns=owns, build=build, max_items=MAX_LOOK_ITEMS) is not None


Read = dict[tuple[str, int | None], str]


def _read_revisions(held: Sequence[dict[str, Any]]) -> Read:
    read: Read = {}
    for entry in held:
        revision = entry["item"].get("revision_id")
        if entry["item"]["origin"] == "look" and revision:
            key = document_key(entry["document"])
            read[(key, entry["item"].get("page"))] = read[(key, None)] = revision
    return read


def _with_revision(item: dict[str, Any], revision: str | None) -> dict[str, Any]:
    return {**item, "revision_id": revision} if revision else item


def _answer_item(place: AnswerPlace) -> dict[str, Any] | None:
    item: dict[str, Any] = {"origin": "answer", "letter": place.letter, "page": place.page, "frame": "page"}
    if place.point is not None:
        return {**item, "scope": "point", "point": [round(share, 4) for share in place.point]}
    box = clamp_region(place.region)
    return {**item, "scope": "region", "region": box, "where": _where(box)} if box is not None else None


Found = tuple[dict[str, Any], str | None]
Looked = dict[str, Found]


def _looked_now(held: Sequence[dict[str, Any]], page: int, read: Read) -> Looked:
    looked: Looked = {}
    for entry in held:
        if entry["item"]["origin"] == "look":
            key = document_key(entry["document"])
            revision = read.get((key, page)) or read.get((key, None))
            looked[key] = (entry["document"], revision)
    return looked


def _looked_before(earlier: Sequence[dict[str, Any]], page: int) -> Looked:
    return {
        document_key(look["document"]): (look["document"], look.get("revision_id"))
        for look in earlier
        if look["page"] == page
    }


def _file_key(name: str) -> str:
    return _key(name.rsplit("/", 1)[-1])


def _found(tiers: Sequence[Looked], name: str, opened: str | None) -> Found | None:
    if opened and (found := next((tier[opened] for tier in tiers if opened in tier), None)):
        return found
    return next(
        (
            found
            for tier in tiers
            for found in tier.values()
            if _key(found[0].get("name")) == name and not (opened and found[0].get("id"))
        ),
        None,
    )


def _opened(name: str | None, focus: str | None, focus_id: str | None) -> str | None:
    return f"id:{focus_id}" if focus_id and focus and name == _file_key(focus) else None


Beside = tuple[str | None, str | None]


def _beside(place: AnswerPlace, tiers: Sequence[Looked], focus: str | None, beside: Beside) -> Found | None:
    name, document_id = beside
    if place.document is not None or focus is not None or not name:
        return None
    here, before, now = tiers
    searched = (here, now) if now else (before,)
    return _found(searched, _file_key(name), f"id:{document_id}" if document_id else None)


def _place_document(
    place: AnswerPlace,
    tiers: tuple[Looked, Looked, Looked],
    focus: str | None,
    focus_id: str | None,
    beside: Beside = (None, None),
) -> Found | None:
    named = place.document or focus
    name = _file_key(named) if named else None
    if name and (found := _found(tiers, name, _opened(name, focus, focus_id))):
        return found
    if found := _beside(place, tiers, focus, beside):
        return found
    _, before, now = tiers
    sole = now or (before if focus is None else {})
    return next(iter(sole.values())) if place.document is None and len(sole) == 1 else None


def _land_place(
    registry: Any,
    place: AnswerPlace,
    held: Sequence[dict[str, Any]],
    earlier: Sequence[dict[str, Any]],
    focus: str | None,
    focus_id: str | None,
    read: Read,
    beside: Beside = (None, None),
) -> bool:
    item = _answer_item(place)
    if item is None:
        return False
    page = place.page
    here = _looked_now([entry for entry in held if entry["item"].get("page") == page], page, read)
    tiers = (here, _looked_before(earlier, page), _looked_now(held, page, read))
    found = _place_document(place, tiers, focus, focus_id, beside)
    return found is not None and _land(registry, found[0], _with_revision(item, found[1]))


def _land_asked(
    registry: Any, asked: Any, held: Sequence[dict[str, Any]], focus: str | None, focus_id: str | None, read: Read
) -> bool:
    name = _file_key(focus or "")
    found = _found((_looked_now(held, asked.page, read),), name, _opened(name, focus, focus_id))
    box = clamp_region(asked.box)
    if found is None or box is None:
        return False
    item = {"origin": "answer", "page": asked.page, "frame": "page", "scope": "region", "region": box}
    return _land(registry, found[0], _with_revision({**item, "where": _where(box)}, found[1]))


ANSWER_LOOKS = "answer_looks"


def kept_looks(held: Sequence[dict[str, Any]]) -> list[dict[str, Any]]:
    pages: dict[tuple[str, int], dict[str, Any]] = {}
    for entry in held:
        item = entry["item"]
        if item["origin"] == "look":
            look = {"document": entry["document"], "page": item["page"]}
            pages[(document_key(entry["document"]), item["page"])] = _with_revision(look, item.get("revision_id"))
    return list(pages.values())


def _is_look(value: Any) -> bool:
    return isinstance(value, dict) and isinstance(value.get("document"), dict) and isinstance(value.get("page"), int)


def _kept_on(message: Any) -> list[dict[str, Any]]:
    metadata = getattr(message, "response_metadata", None)
    looks = metadata.get(ANSWER_LOOKS) if isinstance(metadata, dict) else None
    return [look for look in looks if _is_look(look)] if isinstance(looks, list) else []


def earlier_looks(messages: Iterable[Any]) -> list[dict[str, Any]]:
    pages = {(document_key(look["document"]), look["page"]): look for message in messages for look in _kept_on(message)}
    return list(pages.values())


def place_answer_places(
    content: str,
    held: Sequence[dict[str, Any]],
    focus: str | None = None,
    asked: Any = None,
    earlier: Sequence[dict[str, Any]] = (),
    focus_id: str | None = None,
    beside: Beside = (None, None),
) -> int:
    registry = get_card_registry()
    if registry is None or not (held or earlier):
        return 0
    try:
        read = _read_revisions(held)
        landed = sum(
            _land_place(registry, place, held, earlier, focus, focus_id, read, beside)
            for place in answer_places(content)
        )
        if landed or asked is None:
            return landed
        return int(_land_asked(registry, asked, held, focus, focus_id, read))
    except Exception:  # noqa: BLE001 - the letters on the page are never worth the answer
        logger.warning("The places the answer names could not be kept with it", exc_info=True)
        return 0


def drawing_value_status(
    held: Sequence[dict[str, Any]], content: str, cited: Iterable[Any], readings: Sequence[str] = ()
) -> tuple[bool, bool]:
    try:
        from agent.citations.wire import source_entry_to_wire

        drawn = [
            source.entry
            for source in cited
            if getattr(source, "number", None) is not None and (source.entry.read or source.entry.regions)
        ]
        files = [source_entry_to_wire(entry).get("file_name") for entry in drawn]
        names = {_key(str(name).rsplit("/", 1)[-1]) for name in files if name}
        text = content.casefold()
        stated = bool(drawn) or any(reading and reading.casefold() in text for reading in readings)
        if not stated:
            return False, False
        crops = [e for e in held if e["item"]["origin"] == "look" and e["item"].get("scope") == "region"]
        return True, any(not names or _key(e["document"].get("name")) in names for e in crops)
    except Exception:  # noqa: BLE001 - a score is never worth the answer
        logger.warning("Could not decide whether a drawing value was looked at", exc_info=True)
        return False, False
