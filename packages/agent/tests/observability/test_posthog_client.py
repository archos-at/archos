from __future__ import annotations

import functools
from typing import Any

import pytest

from agent.observability import posthog_client
from agent.observability import trace_context


class FakePosthog:
    instances: list[FakePosthog] = []

    def __init__(self, token: str, **options: Any) -> None:
        self.token = token
        self.options = options
        FakePosthog.instances.append(self)


@pytest.fixture
def fake_sdk(monkeypatch: pytest.MonkeyPatch) -> type[FakePosthog]:
    import posthog

    FakePosthog.instances = []
    monkeypatch.setattr(posthog, "Posthog", FakePosthog)
    posthog_client.reset_for_tests()
    yield FakePosthog
    posthog_client.reset_for_tests()


@pytest.fixture
def configured_env(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv(posthog_client.HOST_ENV, "https://eu.i.posthog.com/")
    monkeypatch.setenv(posthog_client.PROJECT_TOKEN_ENV, "phc_test")
    monkeypatch.setenv("APP_ENV", "Staging")
    monkeypatch.setenv("OTEL_SERVICE_NAME", "grid-agent-worker")
    monkeypatch.setenv("GIT_SHA", "abc1234")
    monkeypatch.setenv(trace_context.APP_HOST_ENV, "app.dev.archos.tech")
    monkeypatch.setenv(trace_context.DEPLOYMENT_ENV, "dev")


@pytest.fixture
def sent(monkeypatch: pytest.MonkeyPatch, configured_env: None) -> list[dict[str, Any]]:
    import posthog

    events: list[dict[str, Any]] = []
    scrub = posthog_client._scrub_event

    def record(event: dict[str, Any]) -> dict[str, Any]:
        events.append(scrub(event))
        return event

    monkeypatch.setattr(posthog, "Posthog", functools.partial(posthog.Posthog, send=False))
    monkeypatch.setattr(posthog_client, "_scrub_event", record)
    posthog_client.reset_for_tests()
    yield events
    posthog_client.reset_for_tests()


@pytest.mark.parametrize(
    ("host", "token"),
    [("", ""), ("https://eu.i.posthog.com", ""), ("", "phc_test"), ("  ", "  ")],
)
def test_is_off_until_both_settings_arrive(
    monkeypatch: pytest.MonkeyPatch, fake_sdk: type[FakePosthog], host: str, token: str
) -> None:
    monkeypatch.setenv(posthog_client.HOST_ENV, host)
    monkeypatch.setenv(posthog_client.PROJECT_TOKEN_ENV, token)

    assert posthog_client.posthog_enabled() is False
    assert posthog_client.get_client() is None
    assert posthog_client.capture("x", distinct_id="user_1") is False
    assert posthog_client.capture_exception(ValueError("x")) is False
    assert fake_sdk.instances == []


def test_builds_one_client_with_the_promised_options(configured_env: None, fake_sdk: type[FakePosthog]) -> None:
    first = posthog_client.get_client()
    second = posthog_client.get_client()

    assert first is second
    assert len(fake_sdk.instances) == 1
    client = fake_sdk.instances[0]
    assert client.token == "phc_test"
    assert client.options == {
        "host": "https://eu.i.posthog.com",
        "disable_geoip": True,
        "enable_exception_autocapture": False,
        "before_send": posthog_client._scrub_event,
        "super_properties": {
            "environment": "staging",
            "service": "grid-agent-worker",
            "release": "abc1234",
            "app_host": "app.dev.archos.tech",
            "deployment": "dev",
        },
        "in_app_modules": ["agent", "agent_host"],
    }


def test_a_system_event_with_an_office_gets_a_stable_id_and_the_group(sent: list[dict[str, Any]]) -> None:
    posthog_client.capture("ingest_finished", distinct_id=None, organization_id="org_1")
    posthog_client.capture("ingest_finished", distinct_id=None, organization_id="org_1")

    assert sent[0]["distinct_id"] == sent[1]["distinct_id"] == "organization:org_1"
    assert sent[0]["properties"]["organization_id"] == "org_1"
    assert sent[0]["properties"]["$groups"] == {"organization": "org_1"}
    assert sent[0]["properties"]["$process_person_profile"] is False


def test_the_runs_user_and_office_are_read_from_the_context(
    sent: list[dict[str, Any]], monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(posthog_client, "_context_identity", lambda: ("user_9", "org_9"))

    posthog_client.capture_exception(ValueError("x"))

    event = sent[0]
    assert event["distinct_id"] == "user_9"
    assert event["properties"]["organization_id"] == "org_9"
    assert event["properties"]["$groups"] == {"organization": "org_9"}
    assert "$process_person_profile" not in event["properties"]


def test_every_event_carries_the_super_properties_and_no_geoip(sent: list[dict[str, Any]]) -> None:
    posthog_client.capture("x", distinct_id="user_1")

    properties = sent[0]["properties"]
    assert properties["environment"] == "staging"
    assert properties["service"] == "grid-agent-worker"
    assert properties["release"] == "abc1234"
    assert properties["app_host"] == "app.dev.archos.tech"
    assert properties["deployment"] == "dev"
    assert properties["$geoip_disable"] is True


def test_an_exception_names_the_deployment_it_came_from(sent: list[dict[str, Any]]) -> None:
    posthog_client.capture_exception(ValueError("x"))

    assert sent[0]["event"] == "$exception"
    assert (sent[0]["properties"]["environment"], sent[0]["properties"]["app_host"]) == (
        "staging",
        "app.dev.archos.tech",
    )


def test_the_scrubber_runs_on_every_event(sent: list[dict[str, Any]]) -> None:
    url = "https://s3.example/b/k?X-Amz-Signature=deadbeef"  # pragma: allowlist secret
    error = RuntimeError(f"Client error for url '{url}'")
    posthog_client.capture_exception(error, properties={"message": f"failed {url}"})

    properties = sent[0]["properties"]
    assert "deadbeef" not in properties["message"]
    assert "deadbeef" not in properties["$exception_list"][0]["value"]


def test_a_failing_sdk_never_reaches_the_caller(sent: list[dict[str, Any]], monkeypatch: pytest.MonkeyPatch) -> None:
    client = posthog_client.get_client()
    assert client is not None

    def broken(*args: Any, **kwargs: Any) -> None:
        raise RuntimeError("queue full")

    monkeypatch.setattr(client, "_enqueue", broken)

    assert posthog_client.capture("x", distinct_id="user_1") is False
    assert posthog_client.capture_exception(ValueError("x"), distinct_id="user_1") is False
