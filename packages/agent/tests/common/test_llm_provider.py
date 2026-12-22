from unittest.mock import MagicMock

import pytest

from agent.common.llm_provider import LLMProvider
from agent.common.llm_provider import LLMRole


class TestLLMProvider:
    def test_get_without_default_raises_error(self):
        provider = LLMProvider()

        with pytest.raises(ValueError) as exc_info:
            provider.get(LLMRole.ROUTER)

        assert "No LLM configured for role 'router'" in str(exc_info.value)
        assert "Call set_default() or configure() first" in str(exc_info.value)


class TestProviderWithZdr:
    def test_zdr_on_rebuilds_all_llms_via_apply_zdr_routing(self, monkeypatch):
        import agent.common.model_overrides as M

        wrapped = {}

        def fake_apply(llm):
            marker = MagicMock(name=f"zdr({llm._mock_name})")
            wrapped[llm] = marker
            return marker

        monkeypatch.setattr(M, "apply_zdr_routing", fake_apply)

        provider = LLMProvider()
        default_llm = MagicMock(name="default")
        router_llm = MagicMock(name="router")
        provider.set_default(default_llm)
        provider.configure(LLMRole.ROUTER, router_llm)

        derived = provider.with_zdr(True)
        assert derived is not provider
        assert derived.get(LLMRole.ROUTER) is wrapped[router_llm]
        assert derived.get(LLMRole.PLANNER) is wrapped[default_llm]
        assert provider.get(LLMRole.ROUTER) is router_llm

    def test_shared_instances_deduped(self, monkeypatch):
        import agent.common.model_overrides as M

        calls = []

        def fake_apply(llm):
            calls.append(llm)
            return MagicMock(name="zdr")

        monkeypatch.setattr(M, "apply_zdr_routing", fake_apply)

        shared = MagicMock(name="shared")
        provider = LLMProvider()
        provider.set_default(shared)
        provider.configure(LLMRole.ROUTER, shared)
        provider.with_zdr(True)
        assert calls.count(shared) == 1
