import pytest

from agent.cards.card_examples import CARD_EXAMPLES
from agent.cards.catalog import CHAT_ONLY_CARD_TYPES
from agent.cards.catalog import SYSTEM_CARD_TYPES
from agent.cards.catalog import model_facing_card_types
from agent.cards.catalog import render_card_details
from agent.cards.catalog import render_card_index
from agent.cards.catalog import shape_hint_for
from agent.cards.models import AnswerCard
from agent.cards.models import answer_card_adapter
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
    "page",
    "file_operation_proposal",
    "operation_proposal",
    "task_created",
    "canvas_activity",
    "look",
    "revision_compare",
}


class TestWorkedExamples:
    @pytest.mark.parametrize("card_type", list(CARD_EXAMPLES))
    def test_example_validates(self, card_type):
        answer_card_adapter.validate_python(CARD_EXAMPLES[card_type])

    def test_every_card_type_has_example_or_is_exempt(self):
        documented = set(CARD_EXAMPLES) | _EXAMPLE_EXEMPT
        missing = [t for t in _CARD_TYPES if t not in documented]
        assert not missing, f"New card type(s) need a worked example or an _EXAMPLE_EXEMPT entry: {missing}"


class TestAJudgedModel:
    def test_the_example_marks_several_topics_and_says_where_each_value_comes_from(self):
        failed = [mark for mark in CARD_EXAMPLES["ifc_viewer"]["highlights"] if "global_ids" in mark]
        assert [("rule_id" in mark, "value" in mark) for mark in failed] == [(True, False), (False, True)]

    def test_the_index_every_answer_reads_asks_for_a_mark_on_everything_judged(self):
        (line,) = [line for line in render_card_index().splitlines() if '"ifc_viewer"' in line]
        assert "every element the answer judges" in line


class TestShapeHint:
    @pytest.mark.parametrize("card_type", sorted(model_facing_card_types()))
    def test_the_hint_is_the_card_types_details(self, card_type):
        hint = shape_hint_for(card_type)
        assert hint is not None
        assert card_type in hint
        assert hint == render_card_details([card_type])
        if card_type in CHAT_ONLY_CARD_TYPES:
            return  # a surface's entry is the COMPOSE rule (test_surface_card.py)
        assert "shape:" in hint
        assert "Every text field is PLAIN TEXT" in hint

    def test_unknown_type_returns_none(self):
        assert shape_hint_for("not_a_real_card") is None

    @pytest.mark.parametrize("card_type", sorted(SYSTEM_CARD_TYPES | RETIRED_CARD_TYPES))
    def test_a_card_the_model_may_not_emit_is_taught_no_shape(self, card_type):
        assert shape_hint_for(card_type) is None
