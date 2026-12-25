from agent.cards.registry import get_or_create_card_registry


class TestCardRegistry:
    def test_same_conversation_shares_registry(self):
        a = get_or_create_card_registry("conv-1")
        b = get_or_create_card_registry("conv-1")
        assert a is b

    def test_none_conversation_is_isolated(self):
        a = get_or_create_card_registry(None)
        b = get_or_create_card_registry(None)
        assert a is not b
