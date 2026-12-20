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


class TestEmitCardRejectsSystemCards:
    @pytest.mark.asyncio
    async def test_memory_proposal_is_rejected(self):
        from unittest.mock import MagicMock

        from agent.cards.register import EmitCardConfig
        from agent.cards.register import emit_card

        reg = get_or_create_card_registry("conv-emit-system")
        reg.clear()
        token = set_card_registry(reg)
        payload = json.dumps(
            {
                "type": "memory_proposal",
                "title": "Save this finding?",
                "content": "The firm always uses REI 90 for GK4.",
                "kind": "preference",
            }
        )
        try:
            async with emit_card(EmitCardConfig(), MagicMock()) as info:
                msg = await info.single_fn(card_json=payload)
        finally:
            reset_card_registry(token)
        assert msg.startswith("Error")
        assert "system-emitted" in msg
        assert reg.snapshot() == []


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
    async def test_first_card_is_card_one(self):
        reg = get_or_create_card_registry("conv-marker-1")
        reg.clear()
        msg = await self._emit_real(reg, {"type": "ifc_model_picker", "title": "Treppe"})
        assert "[[card:1]]" in msg
        assert "line of its own" in msg

    @pytest.mark.asyncio
    async def test_marker_counts_with_the_registry(self):
        reg = get_or_create_card_registry("conv-marker-2")
        reg.clear()
        first = await self._emit_real(reg, {"type": "ifc_model_picker", "title": "Eins"})
        second = await self._emit_real(reg, {"type": "ifc_model_picker", "title": "Zwei"})
        assert "[[card:1]]" in first
        assert "[[card:2]]" in second
        assert [c["title"] for c in reg.snapshot()] == ["Eins", "Zwei"]

    @pytest.mark.asyncio
    async def test_a_rejected_card_does_not_consume_a_number(self):
        reg = get_or_create_card_registry("conv-marker-3")
        reg.clear()
        await self._emit_real(reg, {"type": "ifc_model_picker", "title": "Eins"})
        rejected = await self._emit_real(reg, {"type": "ifc_model_picker"})
        assert rejected.startswith("Error")
        assert "[[card:2]]" in await self._emit_real(reg, {"type": "ifc_model_picker", "title": "Zwei"})

    @pytest.mark.asyncio
    async def test_an_envelope_shape_is_refused_with_the_channel_that_takes_it(self):
        reg = get_or_create_card_registry("conv-envelope-1")
        reg.clear()
        refusal = await self._emit_real(reg, {"type": "callout", "kind": "warning", "text": "Frist läuft."})
        assert "answer_json" not in refusal
        assert "no longer exists" in refusal
        assert reg.snapshot() == []
