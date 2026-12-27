from __future__ import annotations

import json
from unittest.mock import patch

import httpx
import openai
import pytest

from agent.common import llm_credentials
from agent.common import openrouter
from agent.common.credential_resolution import ResolvedCredential
from agent.common.llm_credentials import OrgKeys
from agent.common.llm_credentials import OrgLLMCredential
from agent.common.llm_credentials import PlatformKey
from agent.common.openrouter import NO_RETENTION_LIMITS
from agent.common.openrouter import ZERO_DATA_RETENTION
from agent.common.openrouter import DataPolicy
from agent.common.openrouter import ZdrRoutingError
from agent.common.openrouter import data_policy_for
from agent.common.openrouter import limited_async_http_client
from agent.common.openrouter import pin_chat_model
from agent.common.openrouter import pinned_http_client
from agent.common.openrouter import targets_openrouter


class TestTargetsOpenRouter:
    @pytest.mark.parametrize(
        "url",
        ["https://openrouter.ai/api/v1", "https://eu.openrouter.ai/api/v1", "https://openrouter.ai/api/v1/rerank"],
    )
    def test_openrouter_hosts(self, url):
        assert targets_openrouter(url)

    @pytest.mark.parametrize(
        "url",
        [
            "https://api.openai.com/v1",
            "",
            None,
            "https://evil.test/openrouter.ai",
            "https://openrouter.ai.example.net/api/v1",
            "https://notopenrouter.ai/api/v1",
        ],
    )
    def test_other_hosts(self, url):
        assert not targets_openrouter(url)


class TestThePin:
    def test_zdr_and_no_data_collection(self):
        provider = ZERO_DATA_RETENTION.apply({"model": "m"})["provider"]
        assert provider["zdr"] is True and provider["data_collection"] == "deny"

    def test_eu_endpoints_are_preferred_not_required(self, monkeypatch):
        monkeypatch.delenv(openrouter.PREFERRED_PROVIDERS_ENV, raising=False)
        provider = ZERO_DATA_RETENTION.apply({})["provider"]
        assert provider["order"][0] == "azure/eu"
        assert provider["allow_fallbacks"] is True

    def test_the_preference_is_configurable_and_can_be_switched_off(self, monkeypatch):
        monkeypatch.setenv(openrouter.PREFERRED_PROVIDERS_ENV, " mistral/eu , azure/eu ")
        assert ZERO_DATA_RETENTION.apply({})["provider"]["order"] == ["mistral/eu", "azure/eu"]
        monkeypatch.setenv(openrouter.PREFERRED_PROVIDERS_ENV, "")
        assert "order" not in ZERO_DATA_RETENTION.apply({})["provider"]

    def test_an_explicit_order_and_other_fields_survive(self):
        body = {"model": "m", "provider": {"order": ["x"], "sort": "price"}, "plugins": [1]}
        merged = ZERO_DATA_RETENTION.apply(body)
        assert merged["provider"]["order"] == ["x"] and merged["provider"]["sort"] == "price"
        assert merged["plugins"] == [1]
        assert body == {"model": "m", "provider": {"order": ["x"], "sort": "price"}, "plugins": [1]}, "never mutated"


class TestTheOrganizationsPolicy:
    def test_no_organization_is_no_restriction(self):
        assert data_policy_for(None) == NO_RETENTION_LIMITS

    @pytest.mark.parametrize("zdr", [True, False])
    def test_the_setting_decides(self, zdr):
        with patch("agent.common.model_overrides.resolve_org_zdr_only", return_value=zdr):
            assert data_policy_for("org_1") == DataPolicy(zdr=zdr)

    def test_an_unreadable_setting_is_zdr(self):
        with patch("agent.common.model_overrides.resolve_org_zdr_only", side_effect=RuntimeError("boom")):
            assert data_policy_for("org_1") == ZERO_DATA_RETENTION


_BYOK = OrgLLMCredential(
    credential_id="c", provider="openrouter", base_url="https://openrouter.ai/api/v1", api_key="sk-byok"
)


class _OpenRouterModel:
    openai_api_base = "https://openrouter.ai/api/v1"

    def __init__(self, extra_body=None, *, copy_fails=False):
        self.extra_body = extra_body
        self._copy_fails = copy_fails

    def model_copy(self, update):
        if self._copy_fails:
            raise TypeError("frozen")
        return _OpenRouterModel(update["extra_body"])


class TestPinChatModel:
    def test_a_copy_carries_the_pin(self):
        llm = _OpenRouterModel({"plugins": []})
        pinned = pin_chat_model(llm, ZERO_DATA_RETENTION)
        assert pinned is not llm and pinned.extra_body["provider"]["zdr"] is True
        assert llm.extra_body == {"plugins": []}

    def test_a_model_that_cannot_carry_it_raises_rather_than_sends(self):
        with pytest.raises(ZdrRoutingError):
            pin_chat_model(_OpenRouterModel(copy_fails=True), ZERO_DATA_RETENTION)


class TestThePinnedHttpClient:
    def _send(self, url, content, policy=ZERO_DATA_RETENTION):
        seen: list[httpx.Request] = []

        def handler(request):
            seen.append(request)
            return httpx.Response(200, json={})

        client = pinned_http_client(policy)
        client._transport._inner = httpx.MockTransport(handler)
        client.post(url, content=content, headers={"content-type": "application/json"})
        return seen[0]

    def test_an_openrouter_post_is_pinned(self):
        sent = self._send("https://openrouter.ai/api/v1/embeddings", json.dumps({"input": ["x"], "extra": 1}))
        body = json.loads(sent.content)
        assert body["provider"]["zdr"] is True and body["extra"] == 1
        assert int(sent.headers["content-length"]) == len(sent.content)

    def test_another_host_is_untouched(self):
        sent = self._send("https://api.openai.com/v1/embeddings", json.dumps({"input": ["x"]}))
        assert "provider" not in json.loads(sent.content)

    def test_a_body_it_cannot_pin_is_refused(self):
        with pytest.raises(ZdrRoutingError):
            self._send("https://openrouter.ai/api/v1/embeddings", b"not json")


_OPENROUTER_CHAT = "https://openrouter.ai/api/v1/chat/completions"


@pytest.fixture
def office(monkeypatch):
    keys = {
        "org_1": OrgKeys(platform=PlatformKey(api_key="sk-office")),
        "org_byok": OrgKeys(byok=_BYOK, platform=PlatformKey(api_key="sk-office")),
        "org_keyless": OrgKeys(),
    }
    current = {"id": "org_1"}
    monkeypatch.setenv("OPENROUTER_API_KEY", "sk-shared")

    def fetch(organization_id):
        if organization_id not in keys:
            raise RuntimeError("web app down")
        return keys[organization_id]

    monkeypatch.setattr(llm_credentials, "_fetch_keys", fetch)
    monkeypatch.setattr("agent.project_context.get_organization_id_from_context", lambda: current["id"])
    llm_credentials.reset_credential_cache()
    yield current
    llm_credentials.reset_credential_cache()


_WHOSE_KEY_GOES_OUT = [
    ("org_1", "sk-shared", _OPENROUTER_CHAT, "sk-office"),
    ("org_byok", "sk-byok", _OPENROUTER_CHAT, "sk-byok"),
    ("org_byok", "sk-shared", _OPENROUTER_CHAT, "sk-office"),
    ("org_keyless", "sk-shared", _OPENROUTER_CHAT, "sk-shared"),
    (None, "sk-shared", _OPENROUTER_CHAT, "sk-shared"),
    ("org_1", "sk-shared", "https://api.openai.com/v1/chat/completions", "sk-shared"),
]


class TestTheOfficesKeyOnTheTransport:
    @staticmethod
    def _inner(seen):
        def handler(request):
            seen.append(request)
            return httpx.Response(200, json={})

        return httpx.MockTransport(handler)

    def _sync(self, url, key):
        seen: list[httpx.Request] = []
        client = pinned_http_client(NO_RETENTION_LIMITS)
        client._transport._inner = self._inner(seen)
        response = client.post(url, json={}, headers={"Authorization": f"Bearer {key}"})
        return response, seen

    async def _async(self, url, key):
        seen: list[httpx.Request] = []
        async with limited_async_http_client(inner=self._inner(seen)) as client:
            response = await client.post(url, json={}, headers={"Authorization": f"Bearer {key}"})
        return response, seen

    @pytest.mark.parametrize(("organization", "sent", "url", "expected"), _WHOSE_KEY_GOES_OUT)
    async def test_whose_key_goes_out(self, office, organization, sent, url, expected):
        office["id"] = organization
        for _response, seen in (self._sync(url, sent), await self._async(url, sent)):
            assert seen[0].headers["authorization"] == f"Bearer {expected}"

    async def test_an_unreadable_key_refuses_the_call_and_nothing_is_sent(self, office):
        office["id"] = "org_unreadable"
        for response, seen in (
            self._sync(_OPENROUTER_CHAT, "sk-shared"),
            await self._async(_OPENROUTER_CHAT, "sk-shared"),
        ):
            assert seen == [] and response.status_code == 403
            assert response.headers["x-should-retry"] == "false"
            assert "OrgCredentialUnavailable" in response.json()["error"]["message"]

    def test_the_sdk_does_not_repeat_the_refusal(self, office):
        office["id"] = "org_unreadable"
        sent: list[httpx.Request] = []
        http = pinned_http_client(NO_RETENTION_LIMITS, event_hooks={"request": [sent.append]})
        client = openai.OpenAI(
            api_key="sk-shared", base_url="https://openrouter.ai/api/v1", http_client=http, max_retries=2
        )
        with pytest.raises(openai.PermissionDeniedError, match="OrgCredentialUnavailable"):
            client.embeddings.create(model="m", input="x")
        assert len(sent) == 1

    def test_the_embeddings_client_sends_the_offices_key(self, office, monkeypatch):
        from knowledge_layer.embedding import make_embed_model

        from agent.common import model_reach

        seen: list[httpx.Request] = []

        def handler(request):
            seen.append(request)
            row = {"object": "embedding", "index": 0, "embedding": [1.0]}
            usage = {"prompt_tokens": 1, "total_tokens": 1}
            return httpx.Response(200, json={"object": "list", "data": [row], "model": "m", "usage": usage})

        monkeypatch.setattr(model_reach, "ReachTransport", lambda: httpx.MockTransport(handler))
        model = make_embed_model(base_url="https://openrouter.ai/api/v1", model="m", api_key="sk-shared")

        model.get_query_embedding("Fluchtweg")

        assert seen[0].headers["authorization"] == "Bearer sk-office"


class TestTheRefusal:
    def test_openrouters_data_policy_404_is_recognised_through_a_wrapper(self):
        from agent.common.openrouter import is_data_policy_refusal

        refusal = "Error code: 404 - No endpoints found matching your data policy (Zero data retention)"
        try:
            try:
                raise RuntimeError(refusal)
            except RuntimeError as inner:
                raise ValueError("retry exhausted") from inner
        except ValueError as outer:
            assert is_data_policy_refusal(outer)

    def test_other_404s_are_not(self):
        from agent.common.openrouter import is_data_policy_refusal

        other = RuntimeError("404 No endpoints found that can handle the requested parameters")
        assert not is_data_policy_refusal(other)


class TestResolvedCredentialBody:
    def _cred(self, base_url, policy):
        return ResolvedCredential(api_key="k", base_url=base_url, model="m", source="env", data_policy=policy)

    def test_openrouter_carries_the_policy(self):
        body = self._cred("https://openrouter.ai/api/v1", ZERO_DATA_RETENTION).request_body({"model": "m"})
        assert body["provider"]["zdr"] is True

    def test_a_byok_host_is_sent_what_it_understands(self):
        body = self._cred("https://api.openai.com/v1", ZERO_DATA_RETENTION).request_body({"model": "m"})
        assert "provider" not in body

    def test_the_resolver_attaches_the_organizations_policy(self, monkeypatch):
        from agent.common.credential_resolution import resolve_llm_credential

        monkeypatch.setenv("TEST_KEY", "k")
        with (
            patch("agent.common.model_overrides.resolve_org_zdr_only", return_value=True),
            patch("agent.common.llm_credentials.resolve_org_keys", return_value=OrgKeys()),
        ):
            cred = resolve_llm_credential(
                primary_env="TEST_KEY",
                default_base_url="https://openrouter.ai/api/v1",
                default_model="m",
                organization_id="org_1",
            )
        assert cred.data_policy == ZERO_DATA_RETENTION
