import logging
from unittest.mock import patch

import pytest

from agent.common import credential_resolution
from agent.common.credential_resolution import ResolvedCredential
from agent.common.credential_resolution import read_api_key_env
from agent.common.credential_resolution import resolve_llm_credential
from agent.common.llm_credentials import OrgCredentialUnavailable
from agent.common.llm_credentials import OrgKeys
from agent.common.llm_credentials import OrgLLMCredential
from agent.common.llm_credentials import PlatformKey

_OTHER_HOST = "https://llm.example.test/v1"
_OPENROUTER = "https://openrouter.ai/api/v1"

_ALL_ENVS = (
    "VLM_API_KEY",
    "SOME_FALLBACK_KEY",
    "OPENROUTER_API_KEY",
    "OPENAI_API_KEY",
    "LLM_API_KEY",
    "PRIMARY_KEY",
    "FALLBACK_A",
    "FALLBACK_B",
    "SOME_BASE_URL",
    "SOME_MODEL",
)


@pytest.fixture(autouse=True)
def _clear_env(monkeypatch):
    for name in _ALL_ENVS:
        monkeypatch.delenv(name, raising=False)


def test_read_api_key_env_logs_the_name_never_the_value(monkeypatch, caplog):
    monkeypatch.setenv("SOME_API_KEY", "${sk-live-not-a-placeholder}")
    with caplog.at_level(logging.ERROR, logger=credential_resolution.__name__):
        assert read_api_key_env("SOME_API_KEY") == ""
    assert "SOME_API_KEY" in caplog.text
    assert "sk-live-not-a-placeholder" not in caplog.text


def test_primary_env_wins(monkeypatch):
    monkeypatch.setenv("PRIMARY_KEY", "primary")
    monkeypatch.setenv("FALLBACK_A", "fallback")
    result = resolve_llm_credential(
        primary_env="PRIMARY_KEY",
        fallback_envs=("FALLBACK_A",),
        default_base_url=_OTHER_HOST,
        default_model="m",
    )
    assert result == ResolvedCredential(api_key="primary", base_url=_OTHER_HOST, model="m", source="env")


def test_first_fallback_beats_later_fallback(monkeypatch):
    monkeypatch.setenv("FALLBACK_A", "a")
    monkeypatch.setenv("FALLBACK_B", "b")
    result = resolve_llm_credential(
        primary_env="PRIMARY_KEY",
        fallback_envs=("FALLBACK_A", "FALLBACK_B"),
        default_base_url=_OTHER_HOST,
        default_model="m",
    )
    assert result.api_key == "a"


def test_nothing_resolves_reports_none_source():
    result = resolve_llm_credential(
        primary_env="PRIMARY_KEY",
        fallback_envs=("FALLBACK_A",),
        default_base_url=_OTHER_HOST,
        default_model="m",
    )
    assert result == ResolvedCredential(api_key="", base_url=_OTHER_HOST, model="m", source="none")


def test_placeholder_primary_falls_through_to_fallback(monkeypatch):
    monkeypatch.setenv("PRIMARY_KEY", "${OPENROUTER_API_KEY}")
    monkeypatch.setenv("FALLBACK_A", "real")
    result = resolve_llm_credential(
        primary_env="PRIMARY_KEY",
        fallback_envs=("FALLBACK_A",),
        default_base_url=_OTHER_HOST,
        default_model="m",
    )
    assert result.api_key == "real"
    assert result.source == "env"


def test_base_url_and_model_from_env(monkeypatch):
    monkeypatch.setenv("PRIMARY_KEY", "k")
    monkeypatch.setenv("SOME_BASE_URL", "https://gw.example.com/v1/")
    monkeypatch.setenv("SOME_MODEL", "vendor/model-x")
    result = resolve_llm_credential(
        primary_env="PRIMARY_KEY",
        default_base_url=_OTHER_HOST,
        default_model="default-model",
        base_url_env="SOME_BASE_URL",
        model_env="SOME_MODEL",
    )
    assert result.base_url == "https://gw.example.com/v1"
    assert result.model == "vendor/model-x"


def test_base_url_env_placeholder_falls_back_to_default(monkeypatch):
    monkeypatch.setenv("PRIMARY_KEY", "k")
    monkeypatch.setenv("SOME_BASE_URL", "${VLM_BASE_URL}")
    result = resolve_llm_credential(
        primary_env="PRIMARY_KEY",
        default_base_url=_OTHER_HOST,
        default_model="m",
        base_url_env="SOME_BASE_URL",
    )
    assert result.base_url == _OTHER_HOST


def test_provider_inference_openrouter(monkeypatch):
    monkeypatch.setenv("OPENROUTER_API_KEY", "or-key")
    result = resolve_llm_credential(
        primary_env="VLM_API_KEY",
        fallback_envs=("SOME_FALLBACK_KEY",),
        default_base_url=_OPENROUTER,
        default_model="m",
    )
    assert result.api_key == "or-key"
    assert result.source == "provider-default"


def test_provider_inference_openai(monkeypatch):
    monkeypatch.setenv("OPENAI_API_KEY", "oai-key")
    result = resolve_llm_credential(
        primary_env="PRIMARY_KEY",
        default_base_url="https://api.openai.com/v1",
        default_model="m",
    )
    assert result.api_key == "oai-key"
    assert result.source == "provider-default"


def test_provider_inference_only_picks_key_never_changes_base(monkeypatch):
    monkeypatch.setenv("OPENROUTER_API_KEY", "or-key")
    result = resolve_llm_credential(
        primary_env="PRIMARY_KEY",
        default_base_url=_OPENROUTER,
        default_model="m",
    )
    assert result.base_url == _OPENROUTER


def test_unknown_host_has_no_inference():
    result = resolve_llm_credential(
        primary_env="PRIMARY_KEY",
        default_base_url="https://unknown.example.com/v1",
        default_model="m",
    )
    assert result.source == "none"
    assert result.api_key == ""


def test_explicit_env_beats_provider_inference(monkeypatch):
    monkeypatch.setenv("PRIMARY_KEY", "explicit")
    monkeypatch.setenv("OPENROUTER_API_KEY", "or-key")
    result = resolve_llm_credential(
        primary_env="PRIMARY_KEY",
        default_base_url=_OPENROUTER,
        default_model="m",
    )
    assert result.api_key == "explicit"
    assert result.source == "env"


_BYOK = OrgLLMCredential(
    credential_id="cred-1",
    provider="openrouter",
    base_url="https://tenant.openrouter.ai/api/v1/",
    api_key="sk-tenant",
    key_fingerprint="abc123",
)


def test_byok_hit_swaps_key_and_base_url_not_model(monkeypatch):
    monkeypatch.setenv("PRIMARY_KEY", "env-key")
    with patch("agent.common.llm_credentials.resolve_org_keys", return_value=OrgKeys(byok=_BYOK)):
        result = resolve_llm_credential(
            primary_env="PRIMARY_KEY",
            default_base_url=_OTHER_HOST,
            default_model="platform-model",
            organization_id="org-1",
        )
    assert result.api_key == "sk-tenant"
    assert result.base_url == "https://tenant.openrouter.ai/api/v1"
    assert result.model == "platform-model"
    assert result.source == "byok"


def test_byok_miss_falls_through_to_env(monkeypatch):
    monkeypatch.setenv("PRIMARY_KEY", "env-key")
    with patch("agent.common.llm_credentials.resolve_org_keys", return_value=OrgKeys()):
        result = resolve_llm_credential(
            primary_env="PRIMARY_KEY",
            default_base_url=_OTHER_HOST,
            default_model="m",
            organization_id="org-1",
        )
    assert result.api_key == "env-key"
    assert result.source == "env"


def test_byok_fail_open_falls_through_to_env(monkeypatch):
    monkeypatch.setenv("OPENROUTER_API_KEY", "or-key")
    with patch("agent.common.llm_credentials.resolve_org_keys", return_value=OrgKeys()):
        result = resolve_llm_credential(
            primary_env="PRIMARY_KEY",
            default_base_url=_OPENROUTER,
            default_model="m",
            organization_id="org-1",
        )
    assert result.api_key == "or-key"
    assert result.source == "provider-default"


def _keys(**kwargs):
    return patch("agent.common.llm_credentials.resolve_org_keys", **kwargs)


_OFFICE = OrgKeys(platform=PlatformKey(api_key="sk-office"))


def test_an_office_key_replaces_the_shared_one_and_keeps_the_env_route(monkeypatch):
    monkeypatch.setenv("PRIMARY_KEY", "shared")
    monkeypatch.setenv("SOME_BASE_URL", "https://eu.openrouter.ai/api/v1")
    with _keys(return_value=_OFFICE):
        result = resolve_llm_credential(
            primary_env="PRIMARY_KEY",
            default_base_url=_OPENROUTER,
            default_model="m",
            base_url_env="SOME_BASE_URL",
            organization_id="org-1",
        )
    assert (result.api_key, result.base_url, result.source) == (
        "sk-office",
        "https://eu.openrouter.ai/api/v1",
        "office",
    )


def test_an_office_key_is_never_sent_to_another_host(monkeypatch):
    monkeypatch.setenv("PRIMARY_KEY", "shared")
    with _keys(return_value=_OFFICE):
        result = resolve_llm_credential(
            primary_env="PRIMARY_KEY", default_base_url=_OTHER_HOST, default_model="m", organization_id="org-1"
        )
    assert (result.api_key, result.source) == ("shared", "env")


def test_a_failed_lookup_never_answers_with_the_shared_key(monkeypatch):
    monkeypatch.setenv("PRIMARY_KEY", "shared")
    with _keys(side_effect=OrgCredentialUnavailable("down")), pytest.raises(OrgCredentialUnavailable):
        resolve_llm_credential(
            primary_env="PRIMARY_KEY", default_base_url=_OPENROUTER, default_model="m", organization_id="org-1"
        )


def test_no_org_id_skips_byok(monkeypatch):
    monkeypatch.setenv("PRIMARY_KEY", "env-key")
    with _keys() as mock_resolve:
        result = resolve_llm_credential(
            primary_env="PRIMARY_KEY",
            default_base_url=_OTHER_HOST,
            default_model="m",
            organization_id=None,
        )
    mock_resolve.assert_not_called()
    assert result.source == "env"


_NIM_HOST = "https://integrate.api.nvidia.com/v1"


def test_resolve_rejects_nim_base_url():
    with pytest.raises(ValueError, match="use an OpenRouter model"):
        resolve_llm_credential(
            primary_env="PRIMARY_KEY",
            default_base_url=_NIM_HOST,
            default_model="m",
        )


def test_resolve_rejects_nim_base_url_from_env(monkeypatch):
    monkeypatch.setenv("SOME_BASE_URL", _NIM_HOST)
    with pytest.raises(ValueError, match="nim configs no longer supported"):
        resolve_llm_credential(
            primary_env="PRIMARY_KEY",
            default_base_url=_OTHER_HOST,
            default_model="m",
            base_url_env="SOME_BASE_URL",
        )
