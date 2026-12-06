import base64
import functools
import json
import types

import pytest
from agent_testing.bff import fake_bff
from pydantic import BaseModel

from agent.common.llm_provider import LLMProvider
from agent.common.llm_provider import LLMRole
from agent.common.model_overrides import AgentGroup
from agent.common.model_overrides import apply_model_override
from agent.common.model_overrides import override_model
from agent.common.model_overrides import parse_model_overrides
from agent.common.model_overrides import sanitize_model_overrides
from agent.common.org_config_shared import shared_model_config_key
from agent.common.residency import ProcessingPolicy
from agent.common.residency import policy_to_json

DEFAULT_POLICY = ProcessingPolicy()


def _encode(payload: object) -> str:
    return base64.urlsafe_b64encode(json.dumps(payload).encode()).rstrip(b"=").decode()


class FakeChatModel(BaseModel):
    model_name: str = "deepseek/deepseek-v4-flash"
    max_tokens: int = 4096


class RetryPatchedChatModel(FakeChatModel):
    def invoke_model(self) -> str:
        return self.model_name


def _patch_with_retry_like_nat(llm: RetryPatchedChatModel) -> RetryPatchedChatModel:
    original_fn = type(llm).invoke_model

    @functools.wraps(original_fn)
    def wrapper(*args, **kwargs):
        return original_fn(*args, **kwargs)

    object.__setattr__(llm, "invoke_model", types.MethodType(wrapper, llm))
    return llm


class TestParseModelOverrides:
    def test_round_trip(self):
        raw = _encode({"agent": "anthropic/claude-sonnet-4.5"})
        assert parse_model_overrides(raw) == {"agent": "anthropic/claude-sonnet-4.5"}

    def test_none_and_empty(self):
        assert parse_model_overrides(None) == {}
        assert parse_model_overrides("") == {}

    def test_malformed_base64_and_json_fail_open(self):
        assert parse_model_overrides("!!!not-base64!!!") == {}
        assert parse_model_overrides(base64.urlsafe_b64encode(b"not json").decode()) == {}

    def test_non_object_payload_fails_open(self):
        assert parse_model_overrides(_encode(["a", "b"])) == {}

    def test_unknown_groups_dropped(self):
        raw = _encode({"nonsense_group": "vendor/model", "agent": "vendor/model"})
        assert parse_model_overrides(raw) == {"agent": "vendor/model"}

    def test_invalid_model_ids_dropped(self):
        raw = _encode(
            {
                "vision": "vendor/model with spaces",
                "agent": 42,
                "small": "vendor/ok-model:free",
            }
        )
        assert parse_model_overrides(raw) == {"small": "vendor/ok-model:free"}

    def test_provider_native_ids_accepted_for_byok(self):
        raw = _encode({"agent": "gpt-4o", "vision": "ft:gpt-4o:acme::abc", "small": "a/b/c"})
        assert parse_model_overrides(raw) == {"agent": "gpt-4o", "vision": "ft:gpt-4o:acme::abc"}

    def test_sanitize_rejects_non_dict(self):
        assert sanitize_model_overrides("x") == {}
        assert sanitize_model_overrides(None) == {}


class TestOverrideModel:
    def test_copies_with_new_model_and_keeps_params(self):
        llm = FakeChatModel()
        result = override_model(llm, "qwen/qwen-3.5-72b")
        assert result is not llm
        assert result.model_name == "qwen/qwen-3.5-72b"
        assert result.max_tokens == 4096
        assert llm.model_name == "deepseek/deepseek-v4-flash"

    def test_unrecognized_object_returned_unchanged(self):
        sentinel = object()
        assert override_model(sentinel, "vendor/model") is sentinel

    def test_apply_with_explicit_overrides(self):
        llm = FakeChatModel()
        result = apply_model_override(llm, AgentGroup.AGENT, {"agent": "vendor/other"})
        assert result.model_name == "vendor/other"

    def test_apply_without_matching_override_is_identity(self):
        llm = FakeChatModel()
        assert apply_model_override(llm, AgentGroup.AGENT, {"vision": "vendor/other"}) is llm

    def test_override_rebinds_instance_patched_methods(self):
        llm = _patch_with_retry_like_nat(RetryPatchedChatModel())
        result = override_model(llm, "x-ai/grok-4.5")
        assert result.model_name == "x-ai/grok-4.5"
        assert result.invoke_model() == "x-ai/grok-4.5"
        assert llm.invoke_model() == "deepseek/deepseek-v4-flash"


class FakeOpenRouterModel(BaseModel):
    model_name: str = "deepseek/deepseek-v4-flash"
    openai_api_base: str = "https://openrouter.ai/api/v1"
    extra_body: dict = {}


class FakeNonOpenRouterModel(BaseModel):
    model_name: str = "meta/llama-3.1"
    openai_api_base: str = "https://llm.example.test/v1"
    extra_body: dict = {}


class TestMergeZdrExtraBody:
    def test_sets_provider_zdr_and_data_collection(self, monkeypatch):
        from agent.common.model_overrides import _merge_zdr_extra_body

        monkeypatch.setenv("OPENROUTER_PREFERRED_PROVIDERS", "")
        merged = _merge_zdr_extra_body(None)
        assert merged == {"provider": {"zdr": True, "data_collection": "deny"}}

    def test_preserves_other_provider_and_plugins(self):
        from agent.common.model_overrides import _merge_zdr_extra_body

        merged = _merge_zdr_extra_body({"plugins": [{"id": "response-healing"}], "provider": {"order": ["a"]}})
        assert merged["plugins"] == [{"id": "response-healing"}]
        assert merged["provider"] == {"order": ["a"], "zdr": True, "data_collection": "deny"}


class TestApplyZdrRouting:
    def test_copies_openrouter_model_with_zdr(self, monkeypatch):
        from agent.common.model_overrides import apply_zdr_routing

        monkeypatch.setenv("OPENROUTER_PREFERRED_PROVIDERS", "")
        llm = FakeOpenRouterModel(extra_body={"plugins": [{"id": "response-healing"}]})
        result = apply_zdr_routing(llm)
        assert result is not llm
        assert result.extra_body["provider"] == {"zdr": True, "data_collection": "deny"}
        assert result.extra_body["plugins"] == [{"id": "response-healing"}]
        assert "provider" not in llm.extra_body

    def test_non_openrouter_model_unchanged(self):
        from agent.common.model_overrides import apply_zdr_routing

        llm = FakeNonOpenRouterModel()
        assert apply_zdr_routing(llm) is llm

    def test_idempotent_when_already_zdr(self):
        from agent.common.model_overrides import apply_zdr_routing

        llm = FakeOpenRouterModel(extra_body={"provider": {"zdr": True, "data_collection": "deny"}})
        assert apply_zdr_routing(llm) is llm

    def test_unrecognized_object_returned_unchanged(self):
        from agent.common.model_overrides import apply_zdr_routing

        sentinel = object()
        assert apply_zdr_routing(sentinel) is sentinel

    def test_apply_model_override_applies_zdr_without_model_change(self):
        llm = FakeOpenRouterModel()
        result = apply_model_override(llm, AgentGroup.AGENT, {}, zdr_only=True)
        assert result is not llm
        assert result.model_name == "deepseek/deepseek-v4-flash"
        assert result.extra_body["provider"]["zdr"] is True

    def test_apply_model_override_applies_both_model_and_zdr(self):
        llm = FakeOpenRouterModel()
        result = apply_model_override(llm, AgentGroup.AGENT, {"agent": "x-ai/grok-4.5"}, zdr_only=True)
        assert result.model_name == "x-ai/grok-4.5"
        assert result.extra_body["provider"]["zdr"] is True

    def test_apply_model_override_zdr_off_is_identity(self):
        llm = FakeOpenRouterModel()
        assert apply_model_override(llm, AgentGroup.AGENT, {}, zdr_only=False) is llm


class TestProviderWithModelOverrides:
    def _provider(self) -> LLMProvider:
        provider = LLMProvider()
        provider.set_default(FakeChatModel(model_name="default/model"), group=AgentGroup.SMALL)
        provider.configure(LLMRole.ROUTER, FakeChatModel(model_name="router/model"), group=AgentGroup.VISION)
        provider.configure(LLMRole.PLANNER, FakeChatModel(model_name="planner/model"), group=AgentGroup.SMALL)
        return provider

    def test_identity_when_no_relevant_override(self):
        provider = self._provider()
        assert provider.with_model_overrides({}) is provider
        assert provider.with_model_overrides({"agent": "vendor/x"}) is provider

    def test_overrides_apply_per_group(self):
        provider = self._provider()
        derived = provider.with_model_overrides({"small": "vendor/deep", "vision": "vendor/router"})
        assert derived is not provider
        assert derived.get(LLMRole.ROUTER).model_name == "vendor/router"
        assert derived.get(LLMRole.PLANNER).model_name == "vendor/deep"
        assert derived.get(LLMRole.ORCHESTRATOR).model_name == "vendor/deep"

    def test_applied_overrides_are_logged(self, caplog):
        provider = self._provider()
        with caplog.at_level("INFO", logger="agent.common.llm_provider"):
            provider.with_model_overrides({"small": "vendor/deep", "unknown_group": "x/y"})
        assert "Applying model overrides" in caplog.text
        assert "small" in caplog.text and "vendor/deep" in caplog.text
        assert "unknown_group" not in caplog.text

    def test_partial_override_leaves_other_groups_untouched(self):
        provider = self._provider()
        derived = provider.with_model_overrides({"vision": "vendor/router"})
        assert derived.get(LLMRole.ROUTER).model_name == "vendor/router"
        assert derived.get(LLMRole.PLANNER).model_name == "planner/model"

    def test_original_provider_never_mutated(self):
        provider = self._provider()
        provider.with_model_overrides({"small": "vendor/deep"})
        assert provider.get(LLMRole.PLANNER).model_name == "planner/model"
        assert provider.get(LLMRole.ORCHESTRATOR).model_name == "default/model"

    def test_untagged_provider_is_never_derived(self):
        provider = LLMProvider()
        provider.set_default(FakeChatModel())
        assert provider.with_model_overrides({"small": "vendor/deep"}) is provider


class TestOrgScopedFallbackResolution:
    def setup_method(self):
        from agent.common.model_overrides import reset_overrides_cache

        reset_overrides_cache()

    def test_header_takes_precedence_over_fetch(self, monkeypatch):
        import agent.common.model_overrides as M

        encoded = base64.urlsafe_b64encode(json.dumps({"agent": "vendor/x"}).encode()).decode()
        monkeypatch.setattr(
            "agent.project_context._read_header",
            lambda name: encoded if name == M.MODEL_OVERRIDES_HEADER else None,
        )
        monkeypatch.setattr(M, "_fetch_org_config", lambda org: pytest.fail("must not fetch when header present"))

        assert M.get_model_overrides_from_context() == {"agent": "vendor/x"}

    def test_absent_header_falls_back_to_org_resolution(self, monkeypatch):
        import agent.common.model_overrides as M

        monkeypatch.setattr("agent.project_context._read_header", lambda name: None)
        monkeypatch.setattr("agent.project_context.get_organization_id_from_context", lambda: "org_ABC123")
        monkeypatch.setattr(M, "_fetch_org_config", lambda org: ({"small": "x-ai/grok-4.5"}, False, DEFAULT_POLICY))

        assert M.get_model_overrides_from_context() == {"small": "x-ai/grok-4.5"}

    def test_no_org_in_context_returns_empty_without_fetch(self, monkeypatch):
        import agent.common.model_overrides as M

        monkeypatch.setattr("agent.project_context._read_header", lambda name: None)
        monkeypatch.setattr("agent.project_context.get_organization_id_from_context", lambda: None)
        monkeypatch.setattr(M, "_fetch_org_config", lambda org: pytest.fail("must not fetch without an org"))

        assert M.get_model_overrides_from_context() == {}

    def test_resolution_is_cached(self, monkeypatch):
        import agent.common.model_overrides as M

        calls = []

        def fake_fetch(org):
            calls.append(org)
            return {"agent": "vendor/x"}, True, DEFAULT_POLICY

        monkeypatch.setattr(M, "_fetch_org_config", fake_fetch)
        assert M.resolve_org_model_overrides("org_A") == {"agent": "vendor/x"}
        assert M.resolve_org_zdr_only("org_A") is True
        assert M.resolve_org_model_overrides("org_A") == {"agent": "vendor/x"}
        assert calls == ["org_A"]

    def test_fetch_failure_opens_the_models_and_closes_zdr(self, monkeypatch):
        import agent.common.model_overrides as M

        def boom(org):
            raise RuntimeError("bff down")

        monkeypatch.setattr(M, "_fetch_org_config", boom)
        assert M.resolve_org_model_overrides("org_A") == {}
        assert M.resolve_org_zdr_only("org_A") is True
        monkeypatch.setattr(M, "_fetch_org_config", lambda org: pytest.fail("negative cache must hold"))
        assert M.resolve_org_model_overrides("org_A") == {}

    def test_fetch_sanitizes_payload_and_reads_zdr(self, monkeypatch):
        import agent.common.model_overrides as M

        bff = fake_bff(
            monkeypatch,
            {
                "overrides": {
                    "small": "x-ai/grok-4.5",
                    "bogus_group": "x/y",
                    "agent": "bad id!!",
                },
                "zdrOnly": True,
            },
            token="t",
        )
        assert M._fetch_org_config("org_A")[:2] == ({"small": "x-ai/grok-4.5"}, True)
        assert bff.calls[-1].path == "/api/internal/model-overrides"
        assert bff.calls[-1].query == {"organizationId": "org_A"}

    def test_no_internal_token_is_yaml_models_with_zdr_pinned(self, monkeypatch):
        import agent.common.model_overrides as M

        monkeypatch.delenv("INTERNAL_API_TOKEN", raising=False)
        assert M.resolve_org_model_overrides("org_A") == {}
        assert M.resolve_org_zdr_only("org_A") is True

    def test_zdr_only_resolves_via_org_id(self, monkeypatch):
        import agent.common.model_overrides as M

        monkeypatch.setattr("agent.project_context.get_organization_id_from_context", lambda: "org_ZDR")
        monkeypatch.setattr(M, "_fetch_org_config", lambda org: ({}, True, DEFAULT_POLICY))
        assert M.get_zdr_only_from_context() is True

    def test_zdr_only_defaults_false_without_org(self, monkeypatch):
        import agent.common.model_overrides as M

        monkeypatch.setattr("agent.project_context.get_organization_id_from_context", lambda: None)
        assert M.get_zdr_only_from_context() is False


class TestCacheTtlConstants:
    def test_ttls(self):
        from agent.common import model_overrides as M

        assert M._POSITIVE_TTL_SECONDS == 10
        assert M._NEGATIVE_TTL_SECONDS == 1
        from agent.common import org_config_shared

        assert org_config_shared._SHARED_TTL_SECONDS == 60


class TestSharedTier:
    @pytest.fixture(autouse=True)
    def _fresh(self):
        from agent.common import cache
        from agent.common.model_overrides import reset_overrides_cache

        cache.reset_local_store()
        reset_overrides_cache()
        yield
        cache.reset_local_store()
        reset_overrides_cache()

    def test_a_fresh_process_reads_the_shared_copy_instead_of_fetching(self, monkeypatch):
        from agent.common import model_overrides as M

        fetches = []

        def fake_fetch(org):
            fetches.append(org)
            return {"small": "x-ai/grok-4.5"}, True, DEFAULT_POLICY

        monkeypatch.setattr(M, "_fetch_org_config", fake_fetch)
        first = M._resolve_org_config("org_1")
        M.reset_overrides_cache()
        second = M._resolve_org_config("org_1")

        assert fetches == ["org_1"]
        assert second.overrides == first.overrides == {"small": "x-ai/grok-4.5"}
        assert second.zdr_only is True

    def test_the_bff_deleting_the_key_forces_a_refetch(self, monkeypatch):
        from agent.common import cache
        from agent.common import model_overrides as M

        answers = iter(
            [
                ({"small": "old/model"}, False, DEFAULT_POLICY),
                ({"small": "new/model"}, False, DEFAULT_POLICY),
            ]
        )
        monkeypatch.setattr(M, "_fetch_org_config", lambda org: next(answers))
        assert M._resolve_org_config("org_1").overrides == {"small": "old/model"}

        cache.delete(shared_model_config_key("org_1"))
        M.reset_overrides_cache()  # the in-process memo expiring

        assert M._resolve_org_config("org_1").overrides == {"small": "new/model"}

    def test_a_failed_fetch_is_never_written_to_the_shared_tier(self, monkeypatch):
        from agent.common import cache
        from agent.common import model_overrides as M

        def boom(org):
            raise RuntimeError("bff down")

        monkeypatch.setattr(M, "_fetch_org_config", boom)
        entry = M._resolve_org_config("org_1")
        assert entry.overrides == {} and entry.zdr_only is True
        assert cache.get_json(shared_model_config_key("org_1")) is None

    def test_an_unreadable_placement_never_reaches_another_replica_as_unplaced(self, monkeypatch):
        from agent.common import cache
        from agent.common import model_overrides as M
        from agent.common import residency

        monkeypatch.setenv(residency.RESIDENCY_CELL_ENV, "eu-at-1")
        fetches = []

        def null_policy(org):
            fetches.append(org)
            return {}, True, residency.parse_policy(None)

        monkeypatch.setattr(M, "_fetch_org_config", null_policy)
        replica_a = M._resolve_org_config("org_1")
        with pytest.raises(residency.ResidencyViolation):
            residency.check_organization(replica_a.processing)

        M.reset_overrides_cache()  # replica B: no memo of its own
        replica_b = M._resolve_org_config("org_1")
        assert replica_b.processing.known is False
        with pytest.raises(residency.ResidencyViolation):
            residency.check_organization(replica_b.processing)
        assert fetches == ["org_1", "org_1"], "B asks the BFF again rather than trusting a shared failure"
        assert cache.get_json(shared_model_config_key("org_1")) is None

    def test_missing_token_resolution_writes_nothing_to_the_shared_tier(self, monkeypatch):
        from agent.common import cache
        from agent.common import model_overrides as M

        monkeypatch.delenv("INTERNAL_API_TOKEN", raising=False)
        entry = M._resolve_org_config("org_1")
        assert entry.overrides == {} and entry.zdr_only is True
        assert cache.get_json(shared_model_config_key("org_1")) is None

    def test_an_authoritative_empty_config_is_cached_in_l2(self, monkeypatch):
        from agent.common import cache
        from agent.common import model_overrides as M

        calls = []

        def empty(org):
            calls.append(org)
            return {}, False, DEFAULT_POLICY

        monkeypatch.setenv("INTERNAL_API_TOKEN", "test-token")
        monkeypatch.setattr(M, "_fetch_org_config", empty)
        assert M.resolve_org_model_overrides("org_1") == {}
        assert cache.get_json(shared_model_config_key("org_1")) == {
            "overrides": {},
            "zdr_only": False,
            "processing": policy_to_json(DEFAULT_POLICY),
        }

    def test_concurrent_turns_for_one_org_share_a_single_fetch(self, monkeypatch):
        import threading
        import time as stdlib_time

        from agent.common import cache
        from agent.common import model_overrides as M

        cache.reset_local_store()
        calls = []
        entered = threading.Event()
        proceed = threading.Event()

        def slow(org):
            calls.append(org)
            entered.set()
            proceed.wait(timeout=5)
            return {"small": "x-ai/grok-4.5"}, False, DEFAULT_POLICY

        monkeypatch.setattr(M, "_fetch_org_config", slow)
        results = []
        threads = [
            threading.Thread(target=lambda: results.append(M.resolve_org_model_overrides("org_1"))) for _ in range(8)
        ]
        for thread in threads:
            thread.start()
        assert entered.wait(timeout=5)
        stdlib_time.sleep(0.25)
        proceed.set()
        for thread in threads:
            thread.join(timeout=10)

        assert calls == ["org_1"], f"one fetch for eight concurrent turns, got {len(calls)}"
        assert all(r == {"small": "x-ai/grok-4.5"} for r in results)

    def test_error_negative_cache_expires_in_about_one_second(self, monkeypatch):
        import time as stdlib_time

        from agent.common import model_overrides as M

        now = [1000.0]
        monkeypatch.setattr(stdlib_time, "monotonic", lambda: now[0])

        calls = []

        def boom(org):
            calls.append(org)
            raise RuntimeError("bff down")

        monkeypatch.setattr(M, "_fetch_org_config", boom)
        assert M.resolve_org_model_overrides("org_1") == {}
        assert calls == ["org_1"]
        now[0] += 0.5
        assert M.resolve_org_model_overrides("org_1") == {}
        assert calls == ["org_1"]
        now[0] += 0.6
        assert M.resolve_org_model_overrides("org_1") == {}
        assert calls == ["org_1", "org_1"]

    def test_a_malformed_shared_value_is_ignored(self, monkeypatch):
        from agent.common import cache
        from agent.common import model_overrides as M

        cache.set_json(shared_model_config_key("org_1"), {"overrides": "nope"}, 60)
        monkeypatch.setattr(M, "_fetch_org_config", lambda org: ({"small": "x-ai/grok-4.5"}, False, DEFAULT_POLICY))
        assert M._resolve_org_config("org_1").overrides == {"small": "x-ai/grok-4.5"}


class ThinkingChatModel(FakeChatModel):
    reasoning_effort: str | None = "medium"


class TestProviderWithReasoningEfforts:
    def _provider(self) -> LLMProvider:
        provider = LLMProvider()
        provider.set_default(ThinkingChatModel(model_name="default/model"), group=AgentGroup.SMALL)
        provider.configure(LLMRole.ROUTER, ThinkingChatModel(model_name="router/model"), group=AgentGroup.VISION)
        provider.configure(LLMRole.SUMMARIZER, ThinkingChatModel(model_name="untagged/model"))
        return provider

    def test_identity_when_nothing_is_pinned(self):
        provider = self._provider()
        assert provider.with_reasoning_efforts({}) is provider
        assert provider.with_reasoning_efforts({"agent": "low"}) is provider

    def test_pinned_effort_reaches_every_llm_of_the_group(self):
        provider = self._provider()
        derived = provider.with_reasoning_efforts({"small": "low", "vision": "none"})
        assert derived is not provider
        assert derived.get(LLMRole.PLANNER).reasoning_effort == "low"
        assert derived.get(LLMRole.ROUTER).reasoning_effort == "none"
        assert derived.get(LLMRole.SUMMARIZER).reasoning_effort == "medium"

    def test_original_provider_never_mutated(self):
        provider = self._provider()
        provider.with_reasoning_efforts({"small": "xhigh"})
        assert provider.get(LLMRole.PLANNER).reasoning_effort == "medium"

    def test_composes_with_the_model_override(self):
        provider = self._provider()
        derived = provider.with_model_overrides({"small": "vendor/deep"}).with_reasoning_efforts({"small": "high"})
        planner = derived.get(LLMRole.PLANNER)
        assert (planner.model_name, planner.reasoning_effort) == ("vendor/deep", "high")

    def test_applied_efforts_are_logged(self, caplog):
        provider = self._provider()
        with caplog.at_level("INFO", logger="agent.common.llm_provider"):
            provider.with_reasoning_efforts({"small": "low", "unknown_group": "high"})
        assert "Reasoning effort active" in caplog.text
        assert "small" in caplog.text and "unknown_group" not in caplog.text

    def test_untagged_provider_is_never_derived(self):
        provider = LLMProvider()
        provider.set_default(ThinkingChatModel())
        assert provider.with_reasoning_efforts({"small": "low"}) is provider


class TestSignedEnvelopeBeatsTheRawHeaders:
    SECRET = "envelope-secret"  # pragma: allowlist secret (test signing key)

    def _headers(self, monkeypatch, payload: dict | None, **raw_headers: object) -> None:
        import hashlib
        import hmac

        from agent import project_context as pc

        def encode(value: object) -> str:
            return base64.urlsafe_b64encode(json.dumps(value).encode()).decode().rstrip("=")

        headers = {name: encode(value) for name, value in raw_headers.items()}
        if payload is not None:
            raw = json.dumps(payload)
            headers[pc.REQUEST_CONTEXT_ENVELOPE_HEADER] = base64.urlsafe_b64encode(raw.encode()).decode().rstrip("=")
            headers[pc.REQUEST_CONTEXT_ENVELOPE_SIG_HEADER] = hmac.new(
                self.SECRET.encode(), raw.encode(), hashlib.sha256
            ).hexdigest()
        monkeypatch.setenv("INTERNAL_API_TOKEN", self.SECRET)
        monkeypatch.setattr(pc, "_read_header", lambda name: headers.get(name))

    def test_model_overrides_come_from_the_envelope(self, monkeypatch):
        import agent.common.model_overrides as M

        self._headers(
            monkeypatch,
            {"organizationId": "org-1", "modelOverrides": {"agent": "vendor/org-choice"}},
            **{M.MODEL_OVERRIDES_HEADER: {"agent": "vendor/caller-choice"}},
        )
        monkeypatch.setattr(M, "_fetch_org_config", lambda org: pytest.fail("the envelope carries the overrides"))

        assert M.get_model_overrides_from_context() == {"agent": "vendor/org-choice"}

    def test_an_envelope_without_overrides_resolves_the_org_not_the_header(self, monkeypatch):
        import agent.common.model_overrides as M

        M.reset_overrides_cache()
        self._headers(
            monkeypatch,
            {"organizationId": "org-1"},
            **{M.MODEL_OVERRIDES_HEADER: {"agent": "vendor/caller-choice"}},
        )
        monkeypatch.setattr(M, "_fetch_org_config", lambda org: ({"small": "vendor/org"}, False, DEFAULT_POLICY))

        assert M.get_model_overrides_from_context() == {"small": "vendor/org"}

    def test_a_forged_envelope_is_absent_and_the_header_path_applies(self, monkeypatch):
        import agent.common.model_overrides as M
        from agent import project_context as pc

        self._headers(monkeypatch, None, **{M.MODEL_OVERRIDES_HEADER: {"agent": "vendor/worker"}})

        assert pc.get_signed_request_context() is None
        assert M.get_model_overrides_from_context() == {"agent": "vendor/worker"}

    def test_disabled_sources_come_from_the_envelope(self, monkeypatch):
        from agent.common.data_sources import DISABLED_SOURCES_HEADER
        from agent.common.data_sources import get_disabled_sources_from_context

        self._headers(
            monkeypatch,
            {"organizationId": "org-1", "disabledSources": ["Web_Search"]},
            **{DISABLED_SOURCES_HEADER: []},
        )

        assert get_disabled_sources_from_context() == {"web_search"}

    def test_an_envelope_with_nothing_disabled_ignores_the_header(self, monkeypatch):
        from agent.common.data_sources import DISABLED_SOURCES_HEADER
        from agent.common.data_sources import get_disabled_sources_from_context

        self._headers(monkeypatch, {"organizationId": "org-1"}, **{DISABLED_SOURCES_HEADER: ["web_search"]})

        assert get_disabled_sources_from_context() == set()

    def test_budget_and_user_come_from_the_envelope(self, monkeypatch):
        from agent.common.cost_tracking import BUDGET_HEADER
        from agent.common.cost_tracking import USER_ID_HEADER
        from agent.common.cost_tracking import BudgetSnapshot
        from agent.common.cost_tracking import capture_usage_context

        self._headers(
            monkeypatch,
            {"organizationId": "org-1", "userId": "u-real", "budget": {"remainingOrgUsd": 1.5}},
            **{BUDGET_HEADER: {"remainingOrgUsd": 1_000_000}},
        )
        from agent import project_context as pc

        signed = pc._read_header
        monkeypatch.setattr(pc, "_read_header", lambda name: "u-spoofed" if name == USER_ID_HEADER else signed(name))

        captured = capture_usage_context()

        assert captured is not None
        assert captured["identity"]["user_id"] == "u-real"
        assert BudgetSnapshot.from_header(captured["budget_header"]).remaining_org_usd == 1.5

    def test_an_envelope_without_a_budget_carries_none(self, monkeypatch):
        from agent.common.cost_tracking import BUDGET_HEADER
        from agent.common.cost_tracking import capture_usage_context

        self._headers(
            monkeypatch,
            {"organizationId": "org-1", "userId": "u-1"},
            **{BUDGET_HEADER: {"remainingOrgUsd": 1_000_000}},
        )

        captured = capture_usage_context()

        assert captured is not None
        assert captured["budget_header"] is None


class TestFollowGroup:
    def test_follows_the_slot_pick(self, monkeypatch):
        import agent.common.model_overrides as M

        monkeypatch.setattr(M, "get_model_overrides_from_context", lambda: {"small": "vendor/small"})
        monkeypatch.setattr(M, "get_zdr_only_from_context", lambda: False)
        result = M.follow_group(FakeChatModel(), AgentGroup.SMALL)
        assert result.model_name == "vendor/small"

    def test_keeps_the_configured_model_when_the_lookup_fails(self, monkeypatch):
        import agent.common.model_overrides as M

        def _boom():
            raise RuntimeError("bff down")

        monkeypatch.setattr(M, "get_model_overrides_from_context", _boom)
        llm = FakeChatModel()
        assert M.follow_group(llm, AgentGroup.SMALL) is llm

    def test_none_stays_none(self):
        import agent.common.model_overrides as M

        assert M.follow_group(None, AgentGroup.SMALL) is None
