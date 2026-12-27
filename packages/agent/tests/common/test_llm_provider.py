from unittest.mock import MagicMock

import pytest

from agent.common.llm_provider import LLMProvider


class TestLLMProvider:
    def test_get_without_a_model_raises(self):
        with pytest.raises(ValueError, match="Call set_default"):
            LLMProvider().get()


class TestProviderWithZdr:
    def test_zdr_on_rebuilds_the_llm_via_apply_zdr_routing(self, monkeypatch):
        import agent.common.model_overrides as M

        routed = MagicMock(name="zdr")
        apply_zdr_routing = MagicMock(return_value=routed)
        monkeypatch.setattr(M, "apply_zdr_routing", apply_zdr_routing)

        provider = LLMProvider()
        llm = MagicMock(name="default")
        provider.set_default(llm)

        derived = provider.with_zdr(True)
        assert derived.get() is routed
        apply_zdr_routing.assert_called_once_with(llm)
        assert provider.get() is llm
