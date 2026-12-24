from __future__ import annotations

import logging
from dataclasses import dataclass
from typing import Any
from typing import Literal

from pydantic import ValidationError

from agent.cards.models import answer_card_adapter
from agent.cards.registry import CardRegistry
from agent.cards.registry import get_card_registry
from agent.common.merged_routes import input_in_slots
from agent.common.merged_routes import route_of
from agent.common.quoted_lines import MAX_NAME_CHARS
from agent.common.quoted_lines import one_line

from .client import ToolResult

logger = logging.getLogger(__name__)

PAGE_CARD_TYPE = "page"

PAGE_ADD = "wiki-add"

PAGE_COPY = "wiki-duplicate"

PAGE_EDIT = "wiki-edit"

PAGE_READ = "wiki-read"

PageChange = Literal["made", "changed"]

CHANGE_OF: dict[str, PageChange] = {PAGE_ADD: "made", PAGE_COPY: "made", PAGE_EDIT: "changed"}

PAGE_OPERATIONS = frozenset({*CHANGE_OF, PAGE_READ})

_NAMED_PAGES = "named_page"

_ON_ITS_CARD = (
    "The person sees the page as a card under your answer and opens it there; its address need not be repeated."
)


@dataclass(frozen=True)
class Page:
    id: str | None = None
    title: str | None = None
    icon: str | None = None

    def on_the_row(self) -> dict[str, str]:
        named = {"title": self.title, "document_id": self.id}
        return {field: value for field, value in named.items() if value}


def _text(value: Any) -> str | None:
    return (one_line(value)[:MAX_NAME_CHARS] or None) if isinstance(value, str) else None


def _record(value: Any) -> dict[str, Any]:
    return value if isinstance(value, dict) else {}


def _page_in(record: dict[str, Any]) -> Page:
    return Page(_text(record.get("id")), _text(record.get("title")), _text(record.get("icon")))


def _named_before(registry: CardRegistry, page_id: str) -> Page | None:
    return next((page for page in reversed(registry.held(_NAMED_PAGES)) if page.id == page_id), None)


def _with_known_name(page: Page) -> Page:
    registry = get_card_registry()
    if registry is None or page.id is None:
        return page
    if page.title is not None:
        registry.hold(_NAMED_PAGES, page)
        return page
    return _named_before(registry, page.id) or page


def asked_page(operation: str, given: dict[str, Any] | None) -> Page:
    route = route_of(operation, given)
    if route not in PAGE_OPERATIONS:
        return Page()
    slots = input_in_slots({"name": operation, "input": given or {}})
    if route == PAGE_ADD:
        return Page(title=_text(_record(slots.get("body")).get("title")))
    asked = _with_known_name(Page(_text(_record(slots.get("params")).get("id"))))
    return Page(title=asked.title) if route == PAGE_COPY else asked


def answered_page(structured: dict[str, Any] | None) -> Page:
    answer = _record(structured)
    return _with_known_name(_page_in(_record(answer.get("page")) or _record(answer.get("saved"))))


def emit_page_card(page: Page, change: PageChange) -> bool:
    registry = get_card_registry()
    if registry is None or page.id is None:
        return False
    cards = enumerate(registry.snapshot())
    shown = next(((at, card) for at, card in cards if _shows(card, page.id)), None)
    made = change == "made" or (shown is not None and shown[1].get("change") == "made")
    try:
        card = answer_card_adapter.validate_python(
            {
                "type": PAGE_CARD_TYPE,
                "document_id": page.id,
                "change": "made" if made else "changed",
                "title": page.title,
                "icon": page.icon,
            }
        ).model_dump(exclude_none=True)
    except ValidationError:
        logger.exception("Failed to build page card for %s", page.id)
        return False
    if shown is None:
        registry.add(card)
    else:
        registry.replace(shown[0], card)
    return True


def _shows(card: dict[str, Any], page_id: str) -> bool:
    return card.get("type") == PAGE_CARD_TYPE and card.get("document_id") == page_id


def show_page(result: ToolResult, arguments: dict[str, Any], text: str, outcome: dict[str, Any]) -> str:
    route = route_of(str(arguments.get("name") or "").strip(), arguments.get("input"))
    if route not in PAGE_OPERATIONS or result.is_error or "proposed" in outcome:
        return text
    page = answered_page(result.structured)
    if placed := page.on_the_row():
        outcome["placed"] = placed
    change = CHANGE_OF.get(route)
    if change is None or not emit_page_card(page, change):
        return text
    outcome["card"] = True
    return f"{text}\n\n{_ON_ITS_CARD}"
