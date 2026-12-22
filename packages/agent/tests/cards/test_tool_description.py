import pytest

from agent.cards.card_doctrine import render_card_doctrine
from agent.cards.catalog import CHAT_ONLY_CARD_TYPES
from agent.cards.catalog import SYSTEM_CARD_TYPES
from agent.cards.catalog import model_facing_card_types
from agent.cards.catalog import render_card_details
from agent.cards.models import AnswerCard
from agent.cards.models import answer_card_adapter
from agent.cards.register import _CARD_EXAMPLES
from agent.cards.register import _build_tool_description
from agent.cards.register import _shape_hint_for
from agent.cards.retired_cards import RETIRED_CARD_TYPES

_CARD_TYPES = [getattr(c.model_fields["type"].annotation, "__args__", ("?",))[0] for c in AnswerCard.__args__]


_EXAMPLE_EXEMPT = {
    "ifc_schedule",
    "ifc_element",
    "ifc_diff",
    "stair_diagram",
    "dimension_diagram",
    "setback_plan",
    "egress_diagram",
    "guardrail_check",
    "fire_access_plan",
    "memory_proposal",
    "document_grid",
    "document_draft",
    "file_operation_proposal",
    "operation_proposal",
    "task_created",
    "canvas_activity",
    "look",
    "revision_compare",
}


class TestWorkedExamples:
    @pytest.mark.parametrize("card_type", list(_CARD_EXAMPLES))
    def test_example_validates(self, card_type):
        answer_card_adapter.validate_python(_CARD_EXAMPLES[card_type])

    def test_every_card_type_has_example_or_is_exempt(self):
        documented = set(_CARD_EXAMPLES) | _EXAMPLE_EXEMPT
        missing = [t for t in _CARD_TYPES if t not in documented]
        assert not missing, f"New card type(s) need a worked example or an _EXAMPLE_EXEMPT entry: {missing}"


class TestToolDescription:
    def test_lists_every_card_type(self):
        desc = _build_tool_description()
        for card_type in _CARD_TYPES:
            if card_type in SYSTEM_CARD_TYPES | CHAT_ONLY_CARD_TYPES:
                continue
            assert f'"{card_type}"' in desc

    def test_system_cards_are_not_advertised(self):
        desc = _build_tool_description()
        for card_type in SYSTEM_CARD_TYPES:
            assert f'"{card_type}"' not in desc
        assert "memory_proposal" not in desc


class TestTheDoctrineStaysCalibrated:
    def test_the_craft_comes_off_when_the_surface_cannot_act_on_it(self):
        rows_only = render_card_doctrine(include_craft=False)
        assert "-> calculation" in rows_only
        assert "there is no result field" not in rows_only
        assert "there is no result field" in render_card_doctrine()


class TestShapeHint:
    @pytest.mark.parametrize("card_type", sorted(model_facing_card_types()))
    def test_the_hint_is_what_describe_card_returns(self, card_type):
        hint = _shape_hint_for(card_type)
        assert hint is not None
        assert card_type in hint
        assert hint == render_card_details([card_type])
        if card_type in CHAT_ONLY_CARD_TYPES:
            return  # a surface's entry is the COMPOSE rule (test_surface_card.py)
        assert "shape:" in hint
        assert "Every text field is PLAIN TEXT" in hint

    def test_unknown_type_returns_none(self):
        assert _shape_hint_for("not_a_real_card") is None

    @pytest.mark.parametrize("card_type", sorted(SYSTEM_CARD_TYPES | RETIRED_CARD_TYPES))
    def test_a_card_the_model_may_not_emit_is_taught_no_shape(self, card_type):
        assert _shape_hint_for(card_type) is None


class TestTheDescriptionStaysAffordable:
    MAX_TOKENS = 2_900

    def test_the_tool_description_stays_under_the_ceiling(self):
        tiktoken = pytest.importorskip("tiktoken")
        encoding = tiktoken.get_encoding("cl100k_base")

        cost = len(encoding.encode(_build_tool_description()))

        assert cost <= self.MAX_TOKENS, (
            f"emit_card's description is {cost} tokens, over the {self.MAX_TOKENS} ceiling. "
            "Every turn pays this whether or not a card is emitted. If you added a card type, "
            "its trigger line AND its craft belong in `cards.card_doctrine._CARD_TRIGGERS`, together — "
            "so what to cut is prose that repeats what another row already says, never the craft "
            "moved back out into a prompt where nothing counts it."
        )
