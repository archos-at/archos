from __future__ import annotations

import asyncio
import base64
import inspect
import json
from dataclasses import fields
from types import SimpleNamespace
from typing import Any

import pytest
from agent_testing.envelope import SECRET
from agent_testing.envelope import signed_envelope

from agent.common import MODEL_OVERRIDES_HEADER
from agent.common.platform_lessons import LessonsResolution
from agent.core.models import ResearchAgentState
from agent.project_context import ORGANIZATION_ID_HEADER
from agent.project_context import PROJECT_ID_HEADER
from agent.project_context import PROJECT_MEMORY_HEADER
from agent.project_context import REQUEST_CONTEXT_ENVELOPE_HEADER
from agent.project_context import REQUEST_CONTEXT_ENVELOPE_SIG_HEADER
from agent.project_context import USER_ID_HEADER
from agent_host.jobs import agent_job
from agent_host.jobs import agent_job_setup
from agent_host.jobs import job_cancellation
from agent_host.jobs import job_outcome
from agent_host.jobs.agent_job import JobRequest
from agent_host.jobs.agent_job import run_agent_job
from agent_host.jobs.event_store import EventStore


def _request(**overrides: Any) -> JobRequest:
    base = {
        "db_url": "sqlite://",
        "config_file_path": "config.yml",
        "job_id": "job-1",
        "input_text": "Wie hoch darf das Gebäude sein?",
        "agent_type": "researcher",
        "agent_config_name": "research_agent",
    }
    return JobRequest(**{**base, **overrides})


def test_the_request_carries_exactly_the_payload_keys():
    params = set(inspect.signature(run_agent_job).parameters) - agent_job._PROCESS_KNOBS
    assert params == {f.name for f in fields(JobRequest)}


@pytest.fixture
def statuses(monkeypatch) -> list[str]:
    written: list[str] = []

    async def update(_store, _job_id, status, **_kwargs):
        written.append(status.value)
        return written[0] != "refused"

    for module in (agent_job, job_outcome):
        monkeypatch.setattr(module, "_update_status_if_not_terminal", update)

    monkeypatch.setattr("nat.front_ends.fastapi.async_jobs.job_store.JobStore", lambda **_kw: object())
    return written


@pytest.fixture
def released(monkeypatch) -> list[str]:
    seen: list[str] = []

    monkeypatch.setattr(agent_job.AgentEventCallback, "cleanup_job_urls", lambda job_id: seen.append(f"urls:{job_id}"))
    return seen


def _payload(**overrides: Any) -> dict[str, Any]:
    return {
        "configure_logging": False,
        "log_level": 20,
        "db_url": "sqlite://",
        "config_file_path": "config.yml",
        "job_id": "job-1",
        "input_text": "q",
        "agent_type": "researcher",
        "agent_config_name": "research_agent",
        **overrides,
    }


@pytest.mark.asyncio
async def test_a_job_already_terminal_is_never_prepared(monkeypatch, statuses, released):
    statuses.append("refused")

    def must_not_load(_path):
        raise AssertionError("a refused claim loaded the config")

    monkeypatch.setattr("nat.runtime.loader.load_config", must_not_load)

    await run_agent_job(**_payload())

    assert statuses == ["refused", "running"]
    assert released == ["urls:job-1"]


@pytest.mark.asyncio
async def test_a_failure_in_prepare_is_recorded_and_the_job_released(monkeypatch, statuses, released):
    stored: list[dict] = []
    notified: list[str] = []
    monkeypatch.setattr("nat.runtime.loader.load_config", lambda _path: (_ for _ in ()).throw(OSError("gone")))
    monkeypatch.setattr(job_outcome, "BatchingEventStore", lambda _store: SimpleNamespace(store=stored.append))
    monkeypatch.setattr(job_outcome, "EventStore", lambda *_args: None)

    async def should(**_kwargs):
        return True

    async def notify(**kwargs):
        notified.append(kwargs["status"])

    async def notice(**_kwargs):
        return None

    monkeypatch.setattr(job_outcome, "_should_write_notice", should)
    monkeypatch.setattr(job_outcome, "_should_notify_outcome", should)
    monkeypatch.setattr(job_outcome, "notify_job_outcome", notify)
    monkeypatch.setattr(job_outcome, "write_job_notice", notice)

    await run_agent_job(**_payload(auth_token="tok"))

    from agent_host.jobs._auth_context import job_auth_token

    assert statuses == ["running", "failure"]
    assert notified == ["failure"]
    assert [event["type"] for event in stored] == ["job.error"]
    assert stored[0]["data"]["error_type"] == "OSError"
    assert job_auth_token.get() is None, "the job's token outlived the job"
    assert released == ["urls:job-1"]


@pytest.mark.asyncio
async def test_a_slow_build_beats_before_the_agent_runs(monkeypatch, statuses, released, tmp_path):
    db_url = f"sqlite:///{tmp_path / 'jobs.db'}"
    monkeypatch.setattr(job_cancellation, "HEARTBEAT_INTERVAL_SECONDS", 0.01)

    async def slow_build(_scope, _request):
        async with asyncio.timeout(10):
            while not EventStore(db_url, "job-1").get_events(db_url, "job-1"):
                await asyncio.sleep(0.01)

    monkeypatch.setattr(agent_job, "_execute_claimed", slow_build)

    await run_agent_job(**_payload(db_url=db_url))

    assert statuses == ["running"]


class _Provider:
    def __init__(self, applied: tuple[str, ...] = ()) -> None:
        self.applied = applied

    def _with(self, dial: str) -> _Provider:
        return _Provider((*self.applied, dial))

    def with_model_overrides(self, overrides):
        return self._with(f"overrides:{sorted(overrides)}")

    def with_reasoning_efforts(self, _efforts):
        return self._with("efforts")

    def with_credential(self, credential):
        return self._with(f"byok:{credential}")

    def with_zdr(self, zdr):
        return self._with(f"zdr:{zdr}")

    def get(self, role):
        return ("llm", self.applied)


@pytest.mark.asyncio
async def test_the_models_get_every_dial_in_order_and_the_llm_follows_the_last(monkeypatch):
    builder = SimpleNamespace(get_function_config=lambda _name: SimpleNamespace(type="research_agent"))

    async def create(_builder, _fn_config):
        return _Provider(), ("llm", ())

    monkeypatch.setattr(agent_job_setup, "_create_llm_provider", create)
    monkeypatch.setattr("agent.common.get_reasoning_efforts", lambda: {})
    monkeypatch.setattr("agent.common.resolve_org_llm_credential", lambda org: f"key-{org}")
    monkeypatch.setattr("agent.common.sanitize_model_overrides", lambda overrides: overrides)
    monkeypatch.setattr("agent.common.openrouter.data_policy_for", lambda _org: SimpleNamespace(zdr=True))
    request = _request(model_overrides={"research": "m"}, usage_context={"identity": {"organization_id": "org-a"}})

    models = await agent_job_setup.prepare_models(builder, request)

    assert models.provider.applied == ("overrides:['research']", "efforts", "byok:key-org-a", "zdr:True")
    assert models.llm == ("llm", models.provider.applied)
    assert (models.org_credential, models.zdr) == ("key-org-a", True)


def _decoded(value: str) -> str:
    return base64.urlsafe_b64decode(value + "=" * (-len(value) % 4)).decode()


def test_a_job_sends_no_unsigned_scope_or_project_context_only_its_model_overrides(monkeypatch):
    injected: dict[str, str] = {}
    monkeypatch.setattr(agent_job_setup, "_inject_worker_headers", lambda _state, headers: injected.update(headers))
    request = _request(project_context="Hof", model_overrides={"research": "m"})

    agent_job_setup._inject_scope_headers(object(), request, SimpleNamespace(type="research_agent"))

    assert json.loads(_decoded(injected[MODEL_OVERRIDES_HEADER])) == {"research": "m"}
    assert len(injected) == 1


@pytest.mark.asyncio
async def test_the_identity_and_envelope_headers_go_under_their_names(monkeypatch):
    injected: dict[str, str] = {}
    monkeypatch.setattr(agent_job_setup, "_inject_worker_headers", lambda _state, headers: injected.update(headers))

    async def envelope(*_args: Any, **_kwargs: Any) -> dict[str, str]:
        return {REQUEST_CONTEXT_ENVELOPE_HEADER: "header", REQUEST_CONTEXT_ENVELOPE_SIG_HEADER: "signature"}

    monkeypatch.setattr(agent_job_setup, "envelope_headers_for_run", envelope)
    identity = {"project_id": "proj-1", "organization_id": "org-1", "user_id": "user-1"}

    await agent_job_setup._inject_identity_headers(object(), _request(usage_context={"identity": identity}))

    assert injected == {
        PROJECT_ID_HEADER: "proj-1",
        ORGANIZATION_ID_HEADER: "org-1",
        USER_ID_HEADER: "user-1",
        REQUEST_CONTEXT_ENVELOPE_HEADER: "header",
        REQUEST_CONTEXT_ENVELOPE_SIG_HEADER: "signature",
    }


@pytest.mark.asyncio
async def test_the_project_memory_goes_under_its_name(monkeypatch):
    injected: dict[str, str] = {}
    monkeypatch.setattr(agent_job_setup, "_inject_worker_headers", lambda _state, headers: injected.update(headers))
    encoded = base64.urlsafe_b64encode(b"Notiz").decode().rstrip("=")

    await agent_job_setup._inject_memory_header(object(), _request(project_memory="Notiz"))

    assert injected == {PROJECT_MEMORY_HEADER: encoded}


class _Store:
    def __init__(self) -> None:
        self.events: list[dict] = []

    def store(self, event: dict) -> None:
        self.events.append(event)

    def flush(self) -> None:
        return None


class _Agent:
    state_model = ResearchAgentState

    def __init__(self, seen: dict[str, Any]) -> None:
        self._seen = seen

    async def run(self, state: ResearchAgentState) -> str:
        self._seen["state"] = state
        return "Die Traufhöhe beträgt 9 m."


@pytest.fixture
def seen(monkeypatch, statuses, released) -> dict[str, Any]:
    from contextlib import asynccontextmanager

    from agent.cards.generate import CardGenerationResult
    from agent_host.jobs.agent_job_setup import JobModels

    store = _Store()
    builder = SimpleNamespace(_telemetry_exporters={})
    seen: dict[str, Any] = {}

    @asynccontextmanager
    async def from_config(config):
        yield builder

    async def models(_builder, _request):
        return JobModels(
            fn_config=SimpleNamespace(type="research_agent"), provider=None, llm=None, org_credential=None, zdr=True
        )

    async def tools(*_args):
        return []

    async def passes(**kwargs):
        seen["passes"] = kwargs
        return CardGenerationResult(cards=None), None

    async def turn(**kwargs):
        seen["turn"] = kwargs
        return "msg-1"

    async def notify(**kwargs):
        seen["notify"] = kwargs["status"]

    monkeypatch.setattr("nat.runtime.loader.load_config", lambda _path: SimpleNamespace(workflow=None))
    monkeypatch.setattr("nat.builder.workflow_builder.WorkflowBuilder.from_config", from_config)
    monkeypatch.setattr(agent_job, "get_agent_config", lambda _type: SimpleNamespace(load=lambda: _Agent))
    monkeypatch.setattr(agent_job, "prepare_models", models)
    monkeypatch.setattr(agent_job, "prepare_tools", tools)
    monkeypatch.setattr(agent_job, "_create_agent_instance", lambda **kwargs: _Agent(seen))
    monkeypatch.setattr(agent_job, "BatchingEventStore", lambda _raw: store)
    monkeypatch.setattr(agent_job, "EventStore", lambda *_args: None)
    monkeypatch.setattr(job_outcome, "_run_report_passes", passes)
    monkeypatch.setattr(job_outcome, "write_job_turn", turn)
    monkeypatch.setattr(job_outcome, "notify_job_outcome", notify)
    monkeypatch.setattr(agent_job_setup, "resolve_platform_lessons", lambda _id: LessonsResolution(None, "off"))
    return seen


@pytest.mark.asyncio
async def test_a_job_runs_its_phases_to_a_success_and_one_thread_turn(seen, statuses, released):
    await run_agent_job(**_payload(run_id="run-1", parent_conversation_id="c-1"))

    assert statuses == ["running", "success"]
    assert [message.content for message in seen["state"].messages] == ["q"]
    assert seen["passes"]["report"] == "Die Traufhöhe beträgt 9 m."
    assert (seen["turn"]["conversation_id"], seen["turn"]["answer"]) == ("c-1", "Die Traufhöhe beträgt 9 m.")
    assert seen["notify"] == "success"
    assert released == ["urls:job-1"]


def _signed_run(**signed: Any) -> dict[str, Any]:
    identity = {"organization_id": "org-1", "user_id": "user-1", "project_id": "proj-1"}
    header, signature = signed_envelope(organizationId="org-1", userId="user-1", projectId="proj-1", **signed)
    return _payload(usage_context={"identity": identity}, request_envelope={"header": header, "signature": signature})


@pytest.mark.asyncio
async def test_a_run_reads_the_standing_instructions_its_envelope_signs(seen, monkeypatch):
    monkeypatch.setenv("INTERNAL_API_TOKEN", SECRET)

    await run_agent_job(**_signed_run(orgInstructions="Immer per Du."))

    assert seen["state"].org_instructions == "Immer per Du."


@pytest.mark.asyncio
async def test_instructions_under_a_signature_that_does_not_verify_never_reach_the_run(seen, monkeypatch):
    monkeypatch.setenv("INTERNAL_API_TOKEN", "another-secret")

    await run_agent_job(**_signed_run(orgInstructions="Immer per Du."))

    assert seen["state"].org_instructions is None


@pytest.mark.asyncio
async def test_a_run_reads_the_lessons_a_chat_turn_of_its_conversation_would(seen, monkeypatch):
    asked: list[str | None] = []

    def lessons(conversation_id: str | None) -> LessonsResolution:
        asked.append(conversation_id)
        return LessonsResolution("PLATFORM_LESSONS v1", "treated", ("lesson-1",))

    monkeypatch.setattr(agent_job_setup, "resolve_platform_lessons", lessons)

    await run_agent_job(**_payload(parent_conversation_id="c-1"))

    assert asked == ["c-1"]
    assert seen["state"].platform_lessons == "PLATFORM_LESSONS v1"


def test_the_workflow_span_says_the_conversation_is_temporary_and_only_then():
    run = SimpleNamespace(trace_id=1)
    temporary = _request(usage_context={"temporary_conversation": True})
    workflow, _ = agent_job_setup.trace_metadata(temporary, run, object)
    assert workflow.provided_metadata["temporary_conversation"] is True

    workflow, _ = agent_job_setup.trace_metadata(_request(usage_context={"identity": {}}), run, object)
    assert "temporary_conversation" not in workflow.provided_metadata


@pytest.mark.asyncio
async def test_a_run_without_an_envelope_binds_its_identity_so_residency_and_byok_know_its_organization(monkeypatch):
    from agent.project_context import RequestContext

    monkeypatch.setattr(agent_job_setup, "_inject_worker_headers", lambda _state, _headers: None)

    async def no_envelope(*_args: Any, **_kwargs: Any) -> dict[str, str]:
        return {}

    monkeypatch.setattr(agent_job_setup, "envelope_headers_for_run", no_envelope)
    counted: list[dict] = []
    monkeypatch.setattr(agent_job_setup._envelope_less_runs, "add", lambda _n, attributes: counted.append(attributes))
    identity = {"project_id": "proj-1", "organization_id": "org-1", "user_id": "user-1"}

    await agent_job_setup._inject_identity_headers(object(), _request(usage_context={"identity": identity}))

    assert counted == [{"agent_type": "researcher", "renewal": False}]
    bound = RequestContext.from_context()
    assert (bound.organization_id, bound.user_id, bound.project_id) == ("org-1", "user-1", "proj-1")
    assert bound.collection_scope is None
