import tiktoken

from agent.cards.card_doctrine import render_card_doctrine
from agent.cards.catalog import CHAT_ONLY_CARD_TYPES
from agent.cards.catalog import MODEL_BACKED_CARD_TYPES
from agent.cards.catalog import render_card_catalog
from agent.cards.catalog import render_card_index
from agent.cards.prompt import build_card_generation_prompt
from agent.cards.register import _build_tool_description


class TestCatalogSharedAcrossSurfaces:
    def test_the_tool_embeds_the_card_index(self):
        description = _build_tool_description()
        assert render_card_index(exclude=CHAT_ONLY_CARD_TYPES) in description
        assert render_card_catalog() not in description

    def test_post_hoc_generation_embeds_the_catalog_minus_the_model_cards(self):
        catalog = render_card_catalog(include_model_backed=False, exclude=CHAT_ONLY_CARD_TYPES)
        assert catalog in build_card_generation_prompt()

    def test_post_hoc_generation_is_not_shown_a_card_it_cannot_fill(self):
        prompt = build_card_generation_prompt()
        for card_type in MODEL_BACKED_CARD_TYPES:
            assert f'"{card_type}"' not in prompt, card_type
            assert f"  {card_type}:" not in prompt, card_type

    def test_a_card_that_asks_to_confirm_and_no_tool_files_comes_with_its_shape(self):
        index = render_card_index()
        assert (
            '"project_profile_patch" = { title*: string, rationale*: string, patch*: [ProjectProfilePatchOperation]'
            in index
        )
        assert (
            'ProjectProfilePatchOperation = { op*: "add" | "replace" | "remove", path*: string, '
            "value: string | integer | number | boolean | [string] }" in index
        )

    def test_the_withheld_set_is_real(self):
        from agent.cards.models import AnswerCard

        real = {getattr(card.model_fields["type"].annotation, "__args__", ("?",))[0] for card in AnswerCard.__args__}
        assert sorted(MODEL_BACKED_CARD_TYPES - real) == []


class TestTheDoctrineReachesThePostHocPath:
    def test_both_surfaces_render_the_one_doctrine(self):
        assert render_card_doctrine() in _build_tool_description()
        assert render_card_doctrine(include_ifc_triggers=False, include_craft=False) in build_card_generation_prompt()


class TestWhatThePostHocPathIsNotToldToDo:
    def test_the_placement_contract_is_withheld(self):
        prompt = build_card_generation_prompt()
        assert "[[card:" not in prompt
        assert "WHERE IT GOES" not in prompt


class TestTheFramingStaysAffordable:
    MAX_FRAMING_TOKENS = 1_700

    def test_the_framing_stays_under_the_ceiling(self):
        encoding = tiktoken.get_encoding("cl100k_base")

        total = len(encoding.encode(build_card_generation_prompt()))
        catalog = len(encoding.encode(render_card_catalog(include_model_backed=False)))
        framing = total - catalog

        assert framing <= self.MAX_FRAMING_TOKENS, (
            f"The post-hoc prompt's framing is {framing} tokens, over the {self.MAX_FRAMING_TOKENS} "
            "ceiling. The trigger doctrine is shared and measured on the other surface; what is "
            "capped here is what this module adds around it. Craft that only the answering agents "
            "need belongs in the `piloti-cards` skill, not in this prompt."
        )
