import httpx
import pytest

from agent.common import reasoning_settings
from agent.common.model_overrides import AgentGroup
from agent.common.model_overrides import apply_model_override
from agent.common.model_overrides import override_reasoning_effort
from agent.common.reasoning_settings import get_reasoning_effort
from agent.common.reasoning_settings import get_reasoning_efforts
from agent.common.reasoning_settings import reset_reasoning_settings_cache
from agent.common.reasoning_settings import sanitize_reasoning_efforts


@pytest.fixture(autouse=True)
def _clean_cache(monkeypatch):
    reset_reasoning_settings_cache()
    monkeypatch.delenv("INTERNAL_API_TOKEN", raising=False)
    monkeypatch.delenv("FRONTEND_INTERNAL_URL", raising=False)
    yield
    reset_reasoning_settings_cache()


def _mock_bff(monkeypatch, payload: object = None, error: Exception | None = None) -> dict:
    calls = {"n": 0}

    class FakeResponse:
        def __init__(self, body: object) -> None:
            self._body = body

        def raise_for_status(self) -> None:
            return None

        def json(self) -> object:
            return self._body

    def fake_get(url, **kwargs):
        calls["n"] += 1
        if error is not None:
            raise error
        return FakeResponse(payload)

    monkeypatch.setattr(httpx, "get", fake_get)
    return calls


class TestSanitize:
    def test_round_trip_known_groups(self):
        raw = {"shallow_research": "none", "memory_reflection": "medium", "clarifier": "xhigh"}
        assert sanitize_reasoning_efforts(raw) == raw

    def test_non_object_fails_open(self):
        assert sanitize_reasoning_efforts([1, 2]) == {}
        assert sanitize_reasoning_efforts("nope") == {}
        assert sanitize_reasoning_efforts(None) == {}

    def test_unknown_groups_dropped(self):
        assert sanitize_reasoning_efforts({"shallow_research": "low", "nonsense": "low"}) == {"shallow_research": "low"}

    def test_unknown_levels_dropped(self):
        raw = {"shallow_research": "max", "memory_reflection": "ludicrous", "clarifier": "high"}
        assert sanitize_reasoning_efforts(raw) == {"clarifier": "high"}

    def test_non_strings_dropped(self):
        assert sanitize_reasoning_efforts({"shallow_research": 3, "clarifier": None, "memory_reflection": "low"}) == {
            "memory_reflection": "low"
        }


class TestResolution:
    def test_no_token_means_no_network_call(self, monkeypatch):
        calls = _mock_bff(monkeypatch, {"efforts": {"shallow_research": "high"}})
        assert get_reasoning_effort("shallow_research") is None
        assert calls["n"] == 0

    def test_resolves_and_caches(self, monkeypatch):
        monkeypatch.setenv("INTERNAL_API_TOKEN", "tok")
        calls = _mock_bff(monkeypatch, {"efforts": {"shallow_research": "high", "memory_reflection": "low"}})

        assert get_reasoning_effort("shallow_research") == "high"
        assert get_reasoning_effort("memory_reflection") == "low"
        assert calls["n"] == 1

    def test_unpinned_group_is_none_not_a_level(self, monkeypatch):
        monkeypatch.setenv("INTERNAL_API_TOKEN", "tok")
        _mock_bff(monkeypatch, {"efforts": {"shallow_research": "none"}})

        assert get_reasoning_effort("shallow_research") == "none"
        assert get_reasoning_effort("memory_reflection") is None

    def test_the_whole_map_is_one_round_trip_and_a_copy(self, monkeypatch):
        monkeypatch.setenv("INTERNAL_API_TOKEN", "tok")
        calls = _mock_bff(monkeypatch, {"efforts": {"shallow_research": "high", "memory_reflection": "low"}})

        efforts = get_reasoning_efforts()
        assert efforts == {"shallow_research": "high", "memory_reflection": "low"}
        efforts["shallow_research"] = "none"
        assert get_reasoning_effort("shallow_research") == "high"
        assert calls["n"] == 1

    def test_bff_failure_fails_open(self, monkeypatch):
        monkeypatch.setenv("INTERNAL_API_TOKEN", "tok")
        _mock_bff(monkeypatch, error=httpx.ConnectError("boom"))
        assert get_reasoning_effort("shallow_research") is None

    def test_malformed_payload_fails_open(self, monkeypatch):
        monkeypatch.setenv("INTERNAL_API_TOKEN", "tok")
        _mock_bff(monkeypatch, {"efforts": "not-a-map"})
        assert get_reasoning_effort("shallow_research") is None


class _FakeLlm:
    def __init__(self, model_name: str = "vendor/model", reasoning_effort: str | None = "medium") -> None:
        self.model_name = model_name
        self.reasoning_effort = reasoning_effort

    def model_copy(self, update: dict) -> _FakeLlm:
        clone = _FakeLlm(self.model_name, self.reasoning_effort)
        for key, value in update.items():
            setattr(clone, key, value)
        return clone


class TestOverrideReasoningEffort:
    def test_returns_a_copy_with_the_new_effort(self):
        llm = _FakeLlm(reasoning_effort="medium")
        result = override_reasoning_effort(llm, "xhigh")
        assert result is not llm
        assert result.reasoning_effort == "xhigh"
        assert llm.reasoning_effort == "medium"

    def test_no_op_when_already_at_that_level(self):
        llm = _FakeLlm(reasoning_effort="low")
        assert override_reasoning_effort(llm, "low") is llm

    def test_model_without_the_field_is_untouched(self):
        class NoEffort:
            model_name = "vendor/model"

        llm = NoEffort()
        assert override_reasoning_effort(llm, "high") is llm


class TestApplyModelOverride:
    def test_applies_effort_alongside_the_model(self):
        llm = _FakeLlm(model_name="vendor/old", reasoning_effort="medium")
        result = apply_model_override(
            llm,
            AgentGroup.MEMORY_REFLECTION,
            overrides={"memory_reflection": "vendor/new"},
            zdr_only=False,
            reasoning_effort="low",
        )
        assert result.model_name == "vendor/new"
        assert result.reasoning_effort == "low"

    def test_effort_applies_even_without_a_model_override(self):
        llm = _FakeLlm(model_name="vendor/yaml", reasoning_effort="medium")
        result = apply_model_override(llm, AgentGroup.RESEARCH, overrides={}, zdr_only=False, reasoning_effort="none")
        assert result.model_name == "vendor/yaml"
        assert result.reasoning_effort == "none"

    def test_unpinned_effort_leaves_the_configured_value(self, monkeypatch):
        monkeypatch.setenv("INTERNAL_API_TOKEN", "tok")
        _mock_bff(monkeypatch, {"efforts": {}})
        llm = _FakeLlm(reasoning_effort="medium")

        result = apply_model_override(llm, AgentGroup.RESEARCH, overrides={}, zdr_only=False)

        assert result.reasoning_effort == "medium"

    def test_resolves_from_the_platform_when_not_passed(self, monkeypatch):
        monkeypatch.setenv("INTERNAL_API_TOKEN", "tok")
        _mock_bff(monkeypatch, {"efforts": {"shallow_research": "xhigh"}})
        llm = _FakeLlm(reasoning_effort="none")

        result = apply_model_override(llm, AgentGroup.RESEARCH, overrides={}, zdr_only=False)

        assert result.reasoning_effort == "xhigh"


class TestCatalogParity:
    def test_efforts_match_frontend_catalog(self):
        import json
        from pathlib import Path

        fixture = (
            Path(__file__).parents[4] / "apps" / "workspace" / "tests" / "fixtures" / "reasoning_efforts_catalog.json"
        )
        catalog = json.loads(fixture.read_text(encoding="utf-8"))
        assert frozenset(catalog) == reasoning_settings._EFFORTS


class _Model:
    def __init__(self, effort):
        self.reasoning_effort = effort


@pytest.mark.parametrize(
    ("llm", "expected"),
    [
        (_Model("xhigh"), "xhigh"),
        (_Model("none"), "none"),  # an explicit "think not at all" is a level, and is reported
        (_Model(None), None),  # the model sends no level
        (_Model("max"), None),  # a provider-native tier the vocabulary refuses
        (object(), None),  # not an OpenAI-shaped model
    ],
)
def test_effort_of_reports_the_level_the_model_sends(llm, expected):
    assert reasoning_settings.effort_of(llm) == expected
