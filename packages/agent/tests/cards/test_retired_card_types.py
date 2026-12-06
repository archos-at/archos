from __future__ import annotations

import json
from unittest.mock import MagicMock

import pytest

from agent.cards.model_cards import REFUSED_RETIRED_TYPE
from agent.cards.model_cards import validate_model_card
from agent.cards.models import AnswerCard
from agent.cards.models import answer_card_adapter
from agent.cards.models import validate_cards
from agent.cards.registry import get_or_create_card_registry
from agent.cards.registry import reset_card_registry
from agent.cards.registry import set_card_registry
from agent.cards.retired_cards import RETIRED_CARD_REPLACEMENTS
from agent.cards.retired_cards import RETIRED_CARD_TYPES

RETIRED = sorted(RETIRED_CARD_TYPES)
GOOD = {"type": "ifc_model_picker", "title": "Welches Modell öffnen?"}


def _payload(card_type: str) -> dict:
    return {"type": card_type, "title": "Titel", "items": [{"label": "x"}]}


def test_the_set_is_the_one_the_product_owner_retired():
    assert RETIRED_CARD_TYPES == {
        "summary",
        "verdict_header",
        "key_takeaways",
        "callout",
        "follow_ups",
        "typed_table",
        "comparison_table",
        "requirement_checklist",
        "document_checklist",
        "deadline_timeline",
        "norm_chain",
        "change_impact",
        "diagram",
        "condition_tree",
        "process_map",
        "legal_basis",
        "fire_compartment",
        "thermal_envelope",
        "energy_performance",
        "acoustic_check",
        "parking_requirement",
        "density_check",
        "elevator_requirement",
    }


@pytest.mark.parametrize("card_type", RETIRED)
class TestEveryChannelRefusesIt:
    def test_it_is_no_union_member(self, card_type):
        members = {card.model_fields["type"].annotation.__args__[0] for card in AnswerCard.__args__}
        assert card_type not in members
        with pytest.raises(ValueError):
            answer_card_adapter.validate_python(_payload(card_type))

    def test_the_envelope_refuses_it_by_name_with_its_replacement(self, card_type):
        validated, refusal = validate_model_card(_payload(card_type))

        assert validated is None
        assert refusal is not None and refusal.kind == REFUSED_RETIRED_TYPE
        assert refusal.hint is None
        assert RETIRED_CARD_REPLACEMENTS[card_type] in refusal.message

    async def test_emit_card_refuses_it_with_its_replacement(self, card_type):
        from agent.cards.register import EmitCardConfig
        from agent.cards.register import emit_card

        registry = get_or_create_card_registry(f"conv-retired-{card_type}")
        registry.clear()
        token = set_card_registry(registry)
        try:
            async with emit_card(EmitCardConfig(), MagicMock()) as info:
                message = await info.single_fn(card_json=json.dumps(_payload(card_type)))
        finally:
            reset_card_registry(token)

        assert message.startswith("Error")
        assert RETIRED_CARD_REPLACEMENTS[card_type] in message
        assert registry.snapshot() == []

    def test_post_hoc_generation_drops_it(self, card_type):
        assert [card["type"] for card in validate_cards([_payload(card_type), GOOD])] == ["ifc_model_picker"]

    def test_a_surface_refuses_it_as_a_leaf_and_names_the_markdown(self, card_type):
        surface = {
            "type": "surface",
            "title": "Zwei Varianten",
            "components": [
                {
                    "id": "root",
                    "component": "Tabs",
                    "tabs": [{"title": "A", "child": "a"}, {"title": "B", "child": "b"}],
                },
                {"id": "a", "component": card_type, "title": "x"},
                {"id": "b", "component": "Text", "text": "| a | b |\n|---|---|\n| 1 | 2 |"},
            ],
        }
        validated, refusal = validate_model_card(surface)

        assert validated is None
        assert refusal is not None and "no longer exists" in refusal.detail


class TestRetiredContentIsKept:
    def test_a_legal_basis_becomes_its_title_and_a_quote_line(self):
        from agent.cards.retired_cards import retired_card_markdown

        markdown = retired_card_markdown(
            {
                "type": "legal_basis",
                "law": "OIB-RL 2",
                "article": "3.1",
                "original_text": "Fluchtwege führen ins Freie.",
            }
        )
        assert markdown == "**OIB-RL 2** · 3.1\n\n> „Fluchtwege führen ins Freie.“"

    def test_a_list_of_records_becomes_a_table_with_pipes_escaped(self):
        from agent.cards.retired_cards import retired_card_markdown

        markdown = retired_card_markdown({"type": "process_map", "steps": [{"name": "A|B"}, {"name": "C"}]})
        assert markdown == "| name |\n|---|\n| A\\|B |\n| C |"

    def test_a_live_type_or_an_empty_card_yields_nothing(self):
        from agent.cards.retired_cards import retired_card_markdown

        assert retired_card_markdown({"type": "stair_diagram", "title": "x"}) is None
        assert retired_card_markdown({"type": "typed_table"}) is None


def test_the_refusals_teach_no_dialect_block():
    for replacement in RETIRED_CARD_REPLACEMENTS.values():
        assert ":::" not in replacement and ":energy-class" not in replacement
