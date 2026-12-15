from __future__ import annotations

import typing
from typing import Any

import pytest
from langchain_core.messages import AIMessage
from langchain_core.messages import ToolMessage
from pydantic import BaseModel

from agent.cards import ifc_cards
from agent.cards.catalog import MODEL_BACKED_CARD_TYPES
from agent.cards.registry import CardRegistry
from agent.cards.registry import reset_card_registry
from agent.cards.registry import set_card_registry
from agent.core import envelope_cards
from agent.core.envelope_cards import register_answer_cards

RETURNED = "2O2Fr$t4X7Zf8NOew3FLOH"
INVENTED = "3vB2YO$MX4xv5uCqZZG05x"

ELEMENT = {"type": "ifc_element", "title": "Aussenwand Nord", "global_id": RETURNED}
VIEWER = {
    "type": "ifc_viewer",
    "title": "Fluchtweg",
    "highlights": [{"global_ids": [RETURNED], "label": "Tür", "status": "fail"}],
}
SCHEDULE = {"type": "ifc_schedule", "title": "Flächenaufstellung"}


@pytest.fixture
def registry():
    registry = CardRegistry()
    token = set_card_registry(registry)
    yield registry
    reset_card_registry(token)


def _query_result(text: str, *, status: str = "success") -> ToolMessage:
    return ToolMessage(content=text, tool_call_id="call-1", name="bim_model_query", status=status)


async def _registered(card: dict[str, Any], turn: list[Any], registry: CardRegistry) -> list[str]:
    await register_answer_cards([card], "Die Wand.\n\n[[card:1]]", turn, None)
    return [str(kept["type"]) for kept in registry.snapshot()]


class TestAModelCardIsKeptOnlyWithIdsATurnReturned:
    async def test_an_element_no_tool_returned_is_dropped_with_no_tools(self, registry):
        assert await _registered({**ELEMENT, "global_id": INVENTED}, [], registry) == []

    async def test_an_element_a_query_returned_is_kept(self, registry):
        turn = [AIMessage(content=""), _query_result(f"- IfcWall „Aussenwand Nord“ · EG · GlobalId {RETURNED}")]
        assert await _registered(ELEMENT, turn, registry) == ["ifc_element"]

    async def test_an_id_only_in_a_failed_tool_result_does_not_count(self, registry):
        assert await _registered(ELEMENT, [_query_result(f"error near {RETURNED}", status="error")], registry) == []

    async def test_a_viewer_with_one_invented_highlight_is_dropped(self, registry):
        card = {**VIEWER, "highlights": [*VIEWER["highlights"], {"global_ids": [INVENTED], "label": "x"}]}
        assert await _registered(card, [_query_result(f"GlobalId {RETURNED}")], registry) == []

    async def test_a_viewer_whose_highlights_a_query_returned_is_kept(self, registry):
        assert await _registered(VIEWER, [_query_result(f"GlobalId {RETURNED}")], registry) == ["ifc_viewer"]

    async def test_a_model_card_that_names_no_element_is_left_alone(self, registry):
        assert await _registered(SCHEDULE, [], registry) == ["ifc_schedule"]

    async def test_the_drop_is_counted_as_unsourced(self, registry, monkeypatch):
        emitted: list[Any] = []
        monkeypatch.setattr(envelope_cards, "emit_scores", lambda scores, writer: emitted.extend(scores))
        await _registered({**ELEMENT, "global_id": INVENTED}, [], registry)
        (score,) = emitted
        assert score.value == "dropped" and score.metadata == {"card_type": "ifc_element", "reason": "unsourced"}


def _id_fields(model: type[BaseModel], seen: set[type]) -> set[str]:
    if model in seen:
        return set()
    seen.add(model)
    found: set[str] = set()
    for name, field in model.model_fields.items():
        if "global_id" in name:
            found.add(f"{model.__name__}.{name}")
        for inner in _models_in(field.annotation):
            found |= _id_fields(inner, seen)
    return found


def _models_in(annotation: Any) -> list[type[BaseModel]]:
    if isinstance(annotation, type) and issubclass(annotation, BaseModel):
        return [annotation]
    return [model for arg in typing.get_args(annotation) for model in _models_in(arg)]


def _card_type(card: type[BaseModel]) -> str:
    return typing.get_args(card.model_fields["type"].annotation)[0]


def test_every_id_a_model_card_can_carry_is_one_the_check_reads():
    cards = [
        card
        for card in vars(ifc_cards).values()
        if isinstance(card, type) and issubclass(card, BaseModel) and "type" in card.model_fields
    ]
    backed = [card for card in cards if _card_type(card) in MODEL_BACKED_CARD_TYPES]
    seen: set[type] = set()
    found = set().union(*(_id_fields(card, seen) for card in backed))
    assert len(backed) == len(MODEL_BACKED_CARD_TYPES)
    assert found == {"IfcElementCard.global_id", "IfcHighlight.global_ids"}, (
        "a model card gained a GlobalId field: read it in envelope_cards._model_ids, then add it here"
    )
