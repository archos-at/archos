from types import SimpleNamespace
from unittest.mock import AsyncMock
from unittest.mock import MagicMock
from unittest.mock import patch

import pytest

from agent_host.jobs.callbacks import AgentEventCallback
from agent_host.jobs.step_events import ArtifactType
from tests.provider_doubles import NAT_LLM_CONFIG
from tests.provider_doubles import nat_langchain_client


@pytest.fixture(name="event_store_cache_guard", autouse=True)
def fixture_event_store_cache_guard():
    from agent_host.jobs.event_store import EventStore

    EventStore.dispose_all_engines()
    yield
    EventStore.dispose_all_engines()


class TestRunAgentStateFields:
    @pytest.mark.asyncio
    @pytest.mark.parametrize("agent_type", ["researcher", "project_intake"])
    async def test_an_agent_gets_the_fields_its_state_declares_and_no_other(self, agent_type):
        from agent_host.jobs.agent_run import _run_agent
        from agent_host.registry import get_agent_config

        class FakeAgent:
            state_model = get_agent_config(agent_type).load().state_model

            async def run(self, state):
                return state

        monitor = MagicMock(is_cancelled=False)
        sent = {"user_info": {"name": "Ada"}, "project_context": "facts: {}", "organization_id": "org-1"}

        state = await _run_agent(agent=FakeAgent(), input_text="quick lookup", monitor=monitor, **sent)

        assert isinstance(state, FakeAgent.state_model)
        assert [message.content for message in state.messages] == ["quick lookup"]
        declared = {name: value for name, value in sent.items() if name in FakeAgent.state_model.model_fields}
        assert "project_context" in declared
        assert {name: getattr(state, name) for name in declared} == declared
        assert not any(hasattr(state, name) for name in sent.keys() - declared.keys())

    def test_every_registered_agent_declares_its_state_model(self):
        from agent_host.registry import AGENT_REGISTRY

        assert AGENT_REGISTRY, "no agents registered"
        for agent_type, config in AGENT_REGISTRY.items():
            agent_cls = config.load()
            class_name = agent_cls.__name__
            declared = getattr(agent_cls, "state_model", None)
            assert isinstance(declared, type), f"{agent_type} ({class_name}) declares no state_model"
            assert "messages" in declared.model_fields, f"{agent_type} state model has no messages field"


class TestResolveWorkerToolRefs:
    def test_empty_tools_inherits_registry(self):
        from agent_host.jobs.agent_construction import _resolve_worker_tool_refs

        class FakeConfig:
            tools = []

        with patch("agent.common.get_all_tool_refs", return_value=["ris_search_tool", "knowledge_search"]):
            assert _resolve_worker_tool_refs(FakeConfig()) == ["ris_search_tool", "knowledge_search"]

    def test_explicit_tools_are_used_verbatim_without_inheriting(self):
        from agent_host.jobs.agent_construction import _resolve_worker_tool_refs

        class FakeConfig:
            tools = ["web_search"]

        with patch("agent.common.get_all_tool_refs", side_effect=AssertionError("must not inherit")):
            assert _resolve_worker_tool_refs(FakeConfig()) == ["web_search"]


class TestEventStore:
    def test_get_events_with_after_id(self, tmp_path):
        from agent_host.jobs.event_store import EventStore

        db_path = tmp_path / "test.db"
        db_url = f"sqlite:///{db_path}"

        store = EventStore(db_url, "test-job-2")
        store.store({"type": "event.1"})
        store.store({"type": "event.2"})
        store.store({"type": "event.3"})

        all_events = EventStore.get_events(db_url, "test-job-2")
        assert len(all_events) == 3

        after_first = EventStore.get_events(db_url, "test-job-2", after_id=all_events[0]["_id"])
        assert len(after_first) == 2
        assert after_first[0]["type"] == "event.2"

    def test_engine_caching(self, tmp_path):
        from agent_host.jobs.event_store import EventStore

        db_path = tmp_path / "test.db"
        db_url = f"sqlite:///{db_path}"

        EventStore._sync_engine_cache.clear()

        store1 = EventStore(db_url, "job-1")
        engine1 = store1._sync_engine

        store2 = EventStore(db_url, "job-2")
        engine2 = store2._sync_engine

        assert engine1 is engine2


class TestAgentEventCallbackAdvanced:
    def test_extract_urls_cleans_trailing_punctuation(self):
        callback = AgentEventCallback()

        text = "Visit https://example.com)."
        urls = callback._extract_urls(text)

        assert urls == ["https://example.com"]

    def test_contains_tool_call_syntax(self):
        callback = AgentEventCallback()

        assert callback._contains_tool_call_syntax('Let me call task("query")')
        assert callback._contains_tool_call_syntax("Let me call task(query=value)")
        assert not callback._contains_tool_call_syntax("Normal text without calls")
        assert not callback._contains_tool_call_syntax("Let me call task(query)")

    def test_on_tool_end_extracts_search_urls(self):
        mock_store = MagicMock()
        callback = AgentEventCallback(event_store=mock_store)
        callback._run_id_to_name["run-1"] = "tavily_search"

        callback.on_tool_end("Found: https://example.com/result", run_id="run-1")

        assert "https://example.com/result" in callback._discovered_urls
        assert mock_store.store.call_count >= 2


class TestCancellationMonitor:
    def test_check_raises_when_cancelled(self):
        import asyncio

        from agent_host.jobs.job_cancellation import CancellationMonitor

        monitor = CancellationMonitor(
            db_url="sqlite:///test.db",
            job_id="test-job",
        )
        monitor._cancelled.set()

        with pytest.raises(asyncio.CancelledError):
            monitor.check()


class TestRunWithCancellation:
    @pytest.mark.asyncio
    async def test_a_run_cancelled_from_outside_stops_its_work(self):
        import asyncio

        from agent_host.jobs.job_cancellation import run_with_cancellation

        started, stopped = asyncio.Event(), asyncio.Event()

        async def work():
            started.set()
            try:
                await asyncio.Event().wait()
            finally:
                stopped.set()

        runner = asyncio.create_task(run_with_cancellation(work(), MagicMock(is_cancelled=False)))
        await started.wait()
        runner.cancel()
        with pytest.raises(asyncio.CancelledError):
            await runner

        assert stopped.is_set()


class TestAsyncJobRunnerAgentFactory:
    @pytest.mark.asyncio
    async def test_create_llm_provider_serves_every_role_from_the_configured_llm(self):
        from types import SimpleNamespace

        from agent.common import LLMRole
        from agent_host.jobs.agent_construction import _create_llm_provider

        shared_llm = MagicMock(name="shared_llm")

        async def get_llm(llm_ref, wrapper_type):
            assert llm_ref == "shared"
            return nat_langchain_client(shared_llm)

        builder = MagicMock(get_llm_config=MagicMock(return_value=NAT_LLM_CONFIG))
        builder.get_llm = AsyncMock(side_effect=get_llm)
        fn_config = SimpleNamespace(llm="shared")

        provider, default_llm = await _create_llm_provider(builder, fn_config)

        assert default_llm is shared_llm
        assert provider.get(LLMRole.RESEARCHER) is shared_llm
        builder.get_llm.assert_awaited_once()

    def test_a_config_no_registered_agent_has_is_refused(self):
        from agent_host.jobs.agent_construction import _create_agent_instance

        with pytest.raises(TypeError, match="SimpleNamespace"):
            _create_agent_instance(
                object, llm_provider=None, tools=[], fn_config=SimpleNamespace(), verbose=False, callbacks=[]
            )


class TestCitedSourceEmission:
    def _registry(self):
        from agent.citations.entries import SourceEntry
        from agent.citations.registry import SourceRegistry

        registry = SourceRegistry()
        registry.add(
            SourceEntry(
                citation_key="oib-rl_2_ausgabe_mai_2023.pdf, p.12",
                title="OIB-Richtlinie 2",
                source_type="knowledge_layer",
                collection="base_corpus",
                tool_name="knowledge_search",
            )
        )
        registry.add(SourceEntry(url="https://example.com/a", source_type="generic", tool_name="web_search"))
        return registry

    def _cited_artifacts(self, report: str) -> list[dict]:
        from agent.citations.session import reset_session_registry
        from agent.citations.session import set_session_registry

        callback = AgentEventCallback()
        emitted: list[dict] = []
        token = set_session_registry(self._registry())
        try:
            with patch.object(
                callback,
                "_emit_artifact",
                side_effect=lambda artifact_type, content, **kw: emitted.append(
                    {"type": artifact_type, "content": content, **kw}
                ),
            ):
                callback._emit_cited_sources(report)
        finally:
            reset_session_registry(token)
        return [item for item in emitted if item["type"] == ArtifactType.CITATION_USE]

    REPORT = (
        "Brandabschnitte sind zu begrenzen [1]. Weiteres [2].\n\n"
        "## Sources\n"
        "- [1] [KB] oib-rl_2_ausgabe_mai_2023.pdf, p.12\n"
        "- [2] [Web] Beispiel: https://example.com/a\n"
    )

    def test_a_cited_document_carries_its_structured_wire(self):
        cited = self._cited_artifacts(self.REPORT)
        document = next(item for item in cited if item.get("citation_key"))
        assert document["file_name"] == "oib-rl_2_ausgabe_mai_2023.pdf"
        assert document["page"] == 12
        assert document["kind"] == "building_law"

    def test_only_the_document_in_the_source_section_is_flagged(self):
        report = (
            "Zu einem zweiten Dokument, oib-rl_2_ausgabe_mai_2023.pdf, liegen mir "
            "keine Angaben vor. Belegt ist hingegen [1].\n\n"
            "## Quellen\n"
            "- [1] [Web] Beispiel: https://example.com/a\n"
        )
        cited = self._cited_artifacts(report)
        assert [item.get("citation_key") for item in cited if item.get("citation_key")] == []
        assert any(item.get("url") == "https://example.com/a" for item in cited)


class TestWorkerHeaderInjection:
    @staticmethod
    def _context_state():
        from starlette.datastructures import Headers

        request = SimpleNamespace(headers=Headers(headers={"x-existing": "1"}))
        return SimpleNamespace(metadata=_Slot(_LiveAttrs(request)))

    def test_layers_headers_and_keeps_existing_ones(self):
        from agent_host.jobs.runner import _inject_worker_headers

        state = self._context_state()
        _inject_worker_headers(state, {"x-project-id": "proj-1"})
        _inject_worker_headers(state, {"x-organization-id": "org-1"})
        headers = state.metadata.get().headers
        assert headers["x-existing"] == "1"
        assert headers["x-project-id"] == "proj-1"
        assert headers["x-organization-id"] == "org-1"


class _LiveAttrs:
    def __init__(self, request):
        self._request = request

    @property
    def headers(self):
        return self._request.headers


class _Slot:
    def __init__(self, value):
        self._value = value

    def get(self):
        return self._value

    def set(self, value):
        self._value = value
