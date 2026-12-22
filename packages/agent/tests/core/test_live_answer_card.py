from __future__ import annotations

import copy

from agent.cards.registry import CardRegistry
from agent.cards.registry import reset_card_registry
from agent.cards.registry import set_card_registry
from agent.citations.entries import SourceEntry
from agent.citations.registry import SourceRegistry
from agent.core.live_answer import LiveAnswer

_BASIS = {"id": "a", "component": "ifc_model_picker", "title": "Haus A", "note": "GK 4."}


def _registry() -> SourceRegistry:
    registry = SourceRegistry()
    registry.add(
        SourceEntry(
            citation_key="oib-rl_2_ausgabe_mai_2023.pdf, p.12",
            source_type="knowledge_layer",
            collection="base_corpus",
            tool_name="knowledge_search",
        )
    )
    return registry


def _surface(text: str) -> dict:
    return {
        "type": "surface",
        "title": "Tragende Wände",
        "components": [
            {
                "id": "root",
                "component": "Tabs",
                "tabs": [{"title": "GK 4", "child": "a"}, {"title": "Wand", "child": "t"}],
            },
            copy.deepcopy(_BASIS),
            {"id": "t", "component": "Text", "text": text},
        ],
    }


def _with_tool_cards(*cards: dict) -> tuple[CardRegistry, object]:
    registry = CardRegistry()
    for card in cards:
        registry.add(card)
    return registry, set_card_registry(registry)


def test_a_card_streams_after_a_tool_registered_one_and_the_tools_head_the_list():
    _cards, token = _with_tool_cards({"type": "document_draft", "path": "a.md"})
    try:
        live = LiveAnswer(_registry())
        assert live.tool_cards() == [{"type": "document_draft", "path": "a.md"}]
        assert live.card(_surface("REI 60.")) is not None
    finally:
        reset_card_registry(token)


def test_a_marker_a_tool_handed_out_keeps_its_number():
    _cards, token = _with_tool_cards({"type": "document_draft"})
    try:
        live = LiveAnswer(_registry(), handed={1})
        assert live.place("[[card:1]] [[card:2]]") == "[[card:1]] [[card:2]]"
    finally:
        reset_card_registry(token)


def test_without_tool_cards_the_markers_are_untouched():
    assert LiveAnswer(_registry()).place("[[card:1]] [[card:2]]") == "[[card:1]] [[card:2]]"


def test_the_tool_cards_are_read_once_per_call():
    cards, token = _with_tool_cards({"type": "document_draft"})
    try:
        live = LiveAnswer(_registry())
        assert live.place("[[card:1]]") == "[[card:2]]"
        cards.add({"type": "task_created"})
        assert len(live.tool_cards()) == 1 and live.place("[[card:1]]") == "[[card:2]]"
    finally:
        reset_card_registry(token)
