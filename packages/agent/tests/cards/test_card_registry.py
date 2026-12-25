import json

import pytest

from agent.cards.registry import get_or_create_card_registry
from agent.cards.registry import reset_card_registry
from agent.cards.registry import set_card_registry


class TestCardRegistry:
    def test_same_conversation_shares_registry(self):
        a = get_or_create_card_registry("conv-1")
        b = get_or_create_card_registry("conv-1")
        assert a is b

    def test_none_conversation_is_isolated(self):
        a = get_or_create_card_registry(None)
        b = get_or_create_card_registry(None)
        assert a is not b


class TestEmitCardPlacementMarker:
    @staticmethod
    async def _emit_real(registry, payload: dict) -> str:
        from unittest.mock import MagicMock

        from agent.cards.register import EmitCardConfig
        from agent.cards.register import emit_card

        token = set_card_registry(registry)
        try:
            async with emit_card(EmitCardConfig(), MagicMock()) as info:
                return await info.single_fn(card_json=json.dumps(payload))
        finally:
            reset_card_registry(token)

    @pytest.mark.asyncio
    async def test_a_rejected_card_does_not_consume_a_number(self):
        reg = get_or_create_card_registry("conv-marker-3")
        reg.clear()
        await self._emit_real(reg, {"type": "ifc_model_picker", "title": "Eins"})
        rejected = await self._emit_real(reg, {"type": "ifc_model_picker"})
        assert rejected.startswith("Error")
        assert "[[card:2]]" in await self._emit_real(reg, {"type": "ifc_model_picker", "title": "Zwei"})
