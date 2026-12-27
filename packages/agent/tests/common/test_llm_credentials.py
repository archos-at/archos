from types import SimpleNamespace

import pytest
from pydantic import BaseModel

from agent.common import bff_http
from agent.common import llm_credentials
from agent.common.cost_tracking import cost_tracker_var
from agent.common.llm_credentials import OrgCredentialUnavailable
from agent.common.llm_credentials import OrgKeys
from agent.common.llm_credentials import OrgLLMCredential
from agent.common.llm_credentials import PlatformKey
from agent.common.llm_credentials import apply_org_credential
from agent.common.llm_credentials import reset_credential_cache
from agent.common.llm_credentials import resolve_org_keys
from agent.common.llm_credentials import resolve_org_llm_credential
from agent.common.llm_provider import LLMProvider
from nat.utils.exception_handlers.automatic_retries import patch_with_retry

CREDENTIAL = OrgLLMCredential(
    credential_id="cred-1",
    provider="openrouter",
    base_url="https://openrouter.ai/api/v1",
    api_key="sk-tenant-key",
    key_fingerprint="deadbeef",
)


class FakeChatModel(BaseModel):
    model_name: str = "vendor/model"
    openai_api_key: str | None = "sk-platform"
    openai_api_base: str | None = None
    temperature: float = 0.2
    client: object | None = None


@pytest.fixture(autouse=True)
def _fresh_cache():
    reset_credential_cache()
    yield
    reset_credential_cache()


class TestApplyOrgCredential:
    def test_rebuilds_with_tenant_credential(self):
        llm = FakeChatModel(client=object())
        swapped = apply_org_credential(llm, CREDENTIAL)
        assert swapped is not llm
        assert swapped.openai_api_key == "sk-tenant-key"
        assert swapped.openai_api_base == "https://openrouter.ai/api/v1"
        assert swapped.model_name == "vendor/model"
        assert swapped.temperature == 0.2
        assert swapped.client is None
        assert llm.openai_api_key == "sk-platform"

    async def test_the_tenants_model_repeats_a_refused_call_like_the_platforms(self):
        class RefusedOnce(FakeChatModel):
            calls: list[str | None] = []

            async def ainvoke(self) -> str:
                self.calls.append(self.openai_api_key)
                if len(self.calls) == 1:
                    raise RuntimeError("rate_limit_exceeded")
                return "Antwort"

        llm = patch_with_retry(RefusedOnce(), retries=2, base_delay=0, retry_on_messages=["rate_limit_exceeded"])
        swapped = apply_org_credential(llm, CREDENTIAL)

        assert await swapped.ainvoke() == "Antwort"
        assert swapped.calls == ["sk-tenant-key"] * 2

    def test_a_model_that_cannot_carry_the_key_is_refused_not_sent_on_the_shared_one(self):
        class NoCredentialModel(BaseModel):
            model_name: str = "vendor/model"

        with pytest.raises(OrgCredentialUnavailable):
            apply_org_credential(NoCredentialModel(), CREDENTIAL)


class TestProviderWithCredential:
    def test_the_model_answers_with_the_tenants_key(self):
        provider = LLMProvider()
        provider.set_default(FakeChatModel())

        derived = provider.with_credential(CREDENTIAL)
        assert derived is not provider
        assert derived.get().openai_api_key == "sk-tenant-key"
        assert derived.get().model_name == "vendor/model"
        assert provider.get().openai_api_key == "sk-platform"


ANSWER = {"credential": None, "platformKey": {"apiKey": "sk-office", "keyFingerprint": "f1"}}


class _Web:
    def __init__(self, monkeypatch) -> None:
        self.now = 1000.0
        self.answer: object = ANSWER
        self.asked = 0
        monkeypatch.setenv("INTERNAL_API_TOKEN", "t")
        monkeypatch.setattr(bff_http, "get_json", self.get_json)
        monkeypatch.setattr(llm_credentials.time, "monotonic", lambda: self.now)

    def get_json(self, path, *, query, timeout):
        self.asked += 1
        if isinstance(self.answer, Exception):
            raise self.answer
        return self.answer


@pytest.fixture
def web(monkeypatch):
    return _Web(monkeypatch)


class TestResolveOrgKeys:
    def test_no_org_short_circuits(self, web):
        assert resolve_org_keys(None) == OrgKeys()
        assert resolve_org_llm_credential("") is None
        assert web.asked == 0

    def test_both_keys_are_one_value_cached_for_a_minute(self, web):
        first = resolve_org_keys("org_1")
        web.now += 59
        assert resolve_org_keys("org_1") is first and web.asked == 1
        assert first.platform.api_key == "sk-office" and first.byok is None
        web.now += 2
        resolve_org_keys("org_1")
        assert web.asked == 2

    def test_a_failed_lookup_is_refused_and_remembered_for_five_seconds(self, web):
        web.answer = bff_http.BffUnreachableError("down")
        for _ in range(2):
            with pytest.raises(OrgCredentialUnavailable):
                resolve_org_keys("org_1")
        assert web.asked == 1
        web.now += 6
        web.answer = ANSWER
        assert resolve_org_keys("org_1").platform.api_key == "sk-office"

    def test_an_earlier_value_carries_through_an_outage_for_fifteen_minutes(self, web):
        first = resolve_org_keys("org_1")
        web.answer = bff_http.BffUnreachableError("down")
        web.now += 61
        assert resolve_org_keys("org_1") is first
        assert resolve_org_keys("org_1") is first and web.asked == 2
        web.now += 837
        assert resolve_org_keys("org_1") is first
        web.now += 2
        with pytest.raises(OrgCredentialUnavailable):
            resolve_org_keys("org_1")

    @pytest.mark.parametrize("answer", [None, [], {"credential": {"id": "c"}}, {"platformKey": {}}])
    def test_an_answer_it_cannot_read_is_a_failure_not_an_absent_key(self, web, answer):
        web.answer = answer
        with pytest.raises(OrgCredentialUnavailable):
            resolve_org_keys("org_1")

    def test_an_office_last_known_without_a_key_of_ours_stops_once_its_key_cannot_be_had(self, web):
        web.answer = {"credential": None, "platformKey": None}
        assert resolve_org_keys("org_1") == OrgKeys()
        web.now += 61
        web.answer = bff_http.BffRefusedError("refused", status=503, body={})
        with pytest.raises(OrgCredentialUnavailable):
            resolve_org_keys("org_1")

    def test_an_own_key_read_before_carries_through_a_refused_lookup(self, web):
        own = {"id": "c", "provider": "openrouter", "baseUrl": "https://openrouter.ai/api/v1", "apiKey": "sk-own"}
        web.answer = {"credential": own, "platformKey": None}
        first = resolve_org_keys("org_1")
        web.now += 61
        web.answer = bff_http.BffRefusedError("refused", status=503, body={})
        assert resolve_org_keys("org_1") is first

    def test_one_caller_asks_again_and_the_others_keep_the_keys_they_have(self, web, monkeypatch):
        first = resolve_org_keys("org_1")
        web.now += 61
        served = []
        ask = web.get_json

        def slow(path, *, query, timeout):
            served.append(resolve_org_keys("org_1"))
            return ask(path, query=query, timeout=timeout)

        monkeypatch.setattr(bff_http, "get_json", slow)
        resolve_org_keys("org_1")
        assert served == [first] and web.asked == 2

    def test_a_run_holding_a_replaced_own_key_never_moves_to_ours(self, monkeypatch):
        monkeypatch.setenv("OPENROUTER_API_KEY", "sk-platform")
        keys = OrgKeys(byok=CREDENTIAL, platform=PlatformKey("sk-office"))
        assert keys.replacement_for("sk-tenant-key") is None
        assert keys.replacement_for("sk-platform") == "sk-office"
        with pytest.raises(OrgCredentialUnavailable):
            keys.replacement_for("sk-tenant-old")

    def test_our_key_that_cannot_be_had_stops_only_the_calls_that_need_it(self, web, monkeypatch):
        monkeypatch.setenv("OPENROUTER_API_KEY", "sk-platform")
        own = {
            "id": "cred-1",
            "provider": "openrouter",
            "baseUrl": "https://openrouter.ai/api/v1",
            "apiKey": "sk-tenant-key",
            "keyFingerprint": "deadbeef",
        }
        web.answer = {"credential": own, "platformKey": None, "platformKeyUnavailable": True}
        keys = resolve_org_keys("org_1")
        assert keys.replacement_for("sk-tenant-key") is None
        with pytest.raises(OrgCredentialUnavailable):
            keys.replacement_for("sk-platform")

    def test_without_an_internal_token_there_are_no_office_keys(self, web, monkeypatch):
        monkeypatch.delenv("INTERNAL_API_TOKEN")
        assert resolve_org_keys("org_1") == OrgKeys()
        assert web.asked == 0


class TestWhichOffice:
    def test_the_cost_trackers_office_beats_the_requests(self, monkeypatch):
        monkeypatch.setattr("agent.project_context.get_organization_id_from_context", lambda: "org_request")
        assert llm_credentials.ambient_organization_id() == "org_request"
        token = cost_tracker_var.set(SimpleNamespace(organization_id="org_tracked"))
        try:
            assert llm_credentials.ambient_organization_id() == "org_tracked"
        finally:
            cost_tracker_var.reset(token)
