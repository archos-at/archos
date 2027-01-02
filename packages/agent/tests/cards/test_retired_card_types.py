from __future__ import annotations

import pytest

from agent.cards.model_cards import REFUSED_RETIRED_TYPE
from agent.cards.model_cards import validate_model_card
from agent.cards.models import validate_cards
from agent.cards.retired_cards import RETIRED_CARD_REPLACEMENTS
from agent.cards.retired_cards import RETIRED_CARD_TYPES

RETIRED = sorted(RETIRED_CARD_TYPES)
GOOD = {"type": "ifc_model_picker", "title": "Welches Modell öffnen?"}


def _payload(card_type: str) -> dict:
    return {"type": card_type, "title": "Titel", "items": [{"label": "x"}]}


@pytest.mark.parametrize("card_type", RETIRED)
class TestEveryChannelRefusesIt:
    def test_the_envelope_refuses_it_by_name_with_its_replacement(self, card_type):
        validated, refusal = validate_model_card(_payload(card_type))

        assert validated is None
        assert refusal is not None and refusal.kind == REFUSED_RETIRED_TYPE
        assert refusal.hint is None
        assert RETIRED_CARD_REPLACEMENTS[card_type] in refusal.message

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

    def test_a_drawing_keeps_its_measures_as_a_table(self):
        from agent.cards.retired_cards import retired_card_markdown

        markdown = retired_card_markdown(
            {
                "type": "stair_diagram",
                "title": "Treppe Haus A",
                "riser_count": 17,
                "riser_height": {"label": "Steigung", "value": 18.5, "unit": "cm", "required": 18, "status": "fail"},
                "width": {"label": "Laufbreite", "value": 120, "unit": "cm", "status": "pass"},
                "reference": {"document": "OIB-Richtlinie 4", "section": "Pkt. 3.2"},
            }
        )
        assert markdown is not None
        assert "| Steigung | 18.5 | cm | 18 | fail |" in markdown
        assert "| Laufbreite | 120 | cm |  | pass |" in markdown
        assert "| riser_count | 17 |" in markdown
        assert "OIB-Richtlinie 4 · Pkt. 3.2" in markdown

    def test_a_live_type_or_an_empty_card_yields_nothing(self):
        from agent.cards.retired_cards import retired_card_markdown

        assert retired_card_markdown({"type": "calculation", "title": "x"}) is None
        assert retired_card_markdown({"type": "typed_table"}) is None
