from __future__ import annotations

from agent.cards.card_examples import CARD_EXAMPLES
from agent.cards.model_cards import REFUSED_SHAPE
from agent.cards.model_cards import REFUSED_SYSTEM_TYPE
from agent.cards.model_cards import validate_model_card


class TestTheOneValidator:
    def test_a_shape_miss_names_the_type_the_clauses_and_the_full_shape(self):
        validated, refusal = validate_model_card({"type": "stair_diagram", "title": "Treppe", "riser_count": 17})
        assert validated is None
        assert refusal is not None and refusal.kind == REFUSED_SHAPE
        assert refusal.card_type == "stair_diagram"
        assert "riser_height" in refusal.detail
        assert refusal.hint and "stair_diagram" in refusal.hint
        assert "errors.pydantic.dev" not in refusal.for_repair()
        assert refusal.for_repair().startswith("card of type 'stair_diagram' failed validation:")


class TestTheRenderedShapeIsTheValidatedShape:
    def test_a_card_written_from_the_worked_example_validates(self):
        for card_type, example in CARD_EXAMPLES.items():
            validated, refusal = validate_model_card(example)
            assert refusal is None or refusal.kind == REFUSED_SYSTEM_TYPE, card_type


class TestAProfileChangeProposesAPlainValue:
    def test_a_value_written_as_a_whole_fact_is_proposed_as_its_plain_value(self):
        card = {
            **CARD_EXAMPLES["project_profile_patch"],
            "patch": [
                {
                    "op": "add",
                    "path": "/facts/escape_level_m@bldg1",
                    "value": {"value": 25, "confidence": "confirmed", "source": "onboarding"},
                }
            ],
        }
        validated, refusal = validate_model_card(card)
        assert refusal is None
        assert validated is not None and validated["patch"][0]["value"] == 25

    def test_an_object_that_is_no_fact_is_refused_for_repair(self):
        card = {
            **CARD_EXAMPLES["project_profile_patch"],
            "patch": [{"op": "add", "path": "/facts/escape_level_m@bldg1", "value": {"metres": 25}}],
        }
        validated, refusal = validate_model_card(card)
        assert validated is None
        assert refusal is not None and refusal.kind == REFUSED_SHAPE
