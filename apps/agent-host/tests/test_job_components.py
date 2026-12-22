from types import SimpleNamespace
from unittest.mock import AsyncMock
from unittest.mock import MagicMock
from unittest.mock import patch

import pytest

from agent_host.jobs.callbacks import AgentEventCallback
from agent_host.jobs.step_events import ArtifactType
from agent_host.jobs.step_events import EventCategory
from agent_host.jobs.step_events import EventState
from agent_host.jobs.step_events import IntermediateStepEvent
from tests.provider_doubles import NAT_LLM_CONFIG
from tests.provider_doubles import nat_langchain_client


@pytest.fixture(name="event_store_cache_guard", autouse=True)
def fixture_event_store_cache_guard():
    from agent_host.jobs.event_store import EventStore

    EventStore.dispose_all_engines()
    yield
    EventStore.dispose_all_engines()


class TestIntermediateStepEvent:
    def test_to_sse_dict_excludes_none_values(self):
        event = IntermediateStepEvent(
            category=EventCategory.WORKFLOW,
            state=EventState.START,
            name=None,
        )

        result = event.to_sse_dict()

        assert "name" not in result


class TestRunAgentStateFields:
    @pytest.mark.asyncio
    async def test_run_agent_skips_unsupported_state_fields(self):
        from agent.core.models import ResearchAgentState
        from agent_host.jobs.agent_run import _run_agent

        captured: dict = {}

        class FakeChatAgent:
            async def run(self, state):
                captured["state"] = state
                return state

        FakeChatAgent.state_model = ResearchAgentState

        monitor = MagicMock()
        monitor.is_cancelled = False
        monitor.start = MagicMock()
        monitor.stop = AsyncMock()

        await _run_agent(
            agent=FakeChatAgent(),
            input_text="quick lookup",
            monitor=monitor,
            user_info={"name": "Ada"},
            clarifier_result="not a researcher-state field",
            project_context="facts: {}",
        )

        state = captured["state"]
        assert isinstance(state, ResearchAgentState)
        assert state.user_info == {"name": "Ada"}
        assert state.project_context == "facts: {}"
        assert not hasattr(state, "clarifier_result")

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
    def test_store_event(self, tmp_path):
        from agent_host.jobs.event_store import EventStore

        db_path = tmp_path / "test.db"
        db_url = f"sqlite:///{db_path}"

        store = EventStore(db_url, "test-job-1")
        store.store({"type": "test.event", "data": {"key": "value"}})

        events = EventStore.get_events(db_url, "test-job-1")
        assert len(events) == 1
        assert events[0]["type"] == "test.event"

    def test_get_events_empty(self, tmp_path):
        from agent_host.jobs.event_store import EventStore

        db_path = tmp_path / "test.db"
        db_url = f"sqlite:///{db_path}"

        EventStore._ensure_table_exists(db_url)
        events = EventStore.get_events(db_url, "nonexistent-job")
        assert events == []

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

    @pytest.mark.asyncio
    async def test_get_events_async(self, tmp_path):
        from agent_host.jobs.event_store import EventStore

        db_path = tmp_path / "test.db"
        db_url = f"sqlite:///{db_path}"

        store = EventStore(db_url, "async-job")
        store.store({"type": "async.event"})

        events = await EventStore.get_events_async(db_url, "async-job")
        assert len(events) == 1
        await EventStore.dispose_all_engines_async()

    def test_cleanup_job_events(self, tmp_path):
        from agent_host.jobs.event_store import EventStore

        db_path = tmp_path / "test.db"
        db_url = f"sqlite:///{db_path}"

        store = EventStore(db_url, "cleanup-job")
        store.store({"type": "event.1"})
        store.store({"type": "event.2"})

        deleted = EventStore.cleanup_job_events(db_url, "cleanup-job")
        assert deleted == 2

        events = EventStore.get_events(db_url, "cleanup-job")
        assert len(events) == 0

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
    def test_extract_urls(self):
        callback = AgentEventCallback()

        text = "Check out https://example.com and http://test.org/page for more info."
        urls = callback._extract_urls(text)

        assert urls == ["https://example.com", "http://test.org/page"]

    def test_extract_urls_cleans_trailing_punctuation(self):
        callback = AgentEventCallback()

        text = "Visit https://example.com)."
        urls = callback._extract_urls(text)

        assert urls == ["https://example.com"]

    def test_is_search_tool(self):
        callback = AgentEventCallback()

        assert callback._is_search_tool("tavily_search")
        assert callback._is_search_tool("web_search")
        assert callback._is_search_tool("google_search")
        assert not callback._is_search_tool("write_file")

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

    def test_stop_cancels_monitor_task(self):
        from agent_host.jobs.job_cancellation import CancellationMonitor

        monitor = CancellationMonitor(
            db_url="sqlite:///test.db",
            job_id="test-job",
        )
        mock_task = MagicMock()
        mock_task.done.return_value = False
        monitor._monitor_task = mock_task

        monitor.stop()

        mock_task.cancel.assert_called_once()
        assert monitor._monitor_task is None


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

    def test_a_cited_document_is_flagged(self):
        cited = self._cited_artifacts(self.REPORT)
        keys = [item.get("citation_key") for item in cited]
        assert "oib-rl_2_ausgabe_mai_2023.pdf, p.12" in keys

    def test_the_web_source_is_still_flagged(self):
        cited = self._cited_artifacts(self.REPORT)
        assert any(item.get("url") == "https://example.com/a" for item in cited)

    def test_a_cited_document_carries_its_structured_wire(self):
        cited = self._cited_artifacts(self.REPORT)
        document = next(item for item in cited if item.get("citation_key"))
        assert document["file_name"] == "oib-rl_2_ausgabe_mai_2023.pdf"
        assert document["page"] == 12
        assert document["kind"] == "building_law"

    def test_a_document_the_report_never_names_is_not_flagged(self):
        cited = self._cited_artifacts("Ein Bericht ohne Quellenangaben.")
        assert [item.get("citation_key") for item in cited] == []

    def test_a_document_only_MENTIONED_in_prose_is_not_flagged(self):
        prose = (
            "Ich konnte oib-rl_2_ausgabe_mai_2023.pdf nicht vollständig abrufen "
            "und habe daher keine belastbare Aussage."
        )
        assert [item.get("citation_key") for item in self._cited_artifacts(prose)] == []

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

    def test_emission_is_idempotent_across_repeated_outputs(self):
        from agent.citations.session import reset_session_registry
        from agent.citations.session import set_session_registry

        callback = AgentEventCallback()
        emitted: list[dict] = []
        token = set_session_registry(self._registry())
        try:
            with patch.object(
                callback,
                "_emit_artifact",
                side_effect=lambda artifact_type, content, **kw: emitted.append({"type": artifact_type, **kw}),
            ):
                callback._emit_cited_sources(self.REPORT)
                callback._emit_cited_sources(self.REPORT)
        finally:
            reset_session_registry(token)
        cited = [item for item in emitted if item["type"] == ArtifactType.CITATION_USE]
        assert len(cited) == 2  # one document + one URL, each emitted once

    def test_without_a_registry_documents_are_not_guessed(self):
        callback = AgentEventCallback()
        emitted: list[dict] = []
        with patch.object(
            callback,
            "_emit_artifact",
            side_effect=lambda artifact_type, content, **kw: emitted.append({"type": artifact_type, **kw}),
        ):
            callback._emit_cited_documents(self.REPORT)
        assert emitted == []


class _StubMessage:
    def __init__(self, content: str) -> None:
        self.content = content
        self.tool_calls: list = []
        self.additional_kwargs: dict = {}
        self.response_metadata: dict = {}


class _StubGeneration:
    def __init__(self, content: str) -> None:
        self.message = _StubMessage(content)


class _StubLLMResult:
    def __init__(self, content: str) -> None:
        self.generations = [[_StubGeneration(content)]]


def _kb_registry():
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


def _capture_artifacts(callback):
    emitted: list[dict] = []
    patcher = patch.object(
        callback,
        "_emit_artifact",
        side_effect=lambda artifact_type, content, **kw: emitted.append(
            {"type": artifact_type, "content": content, **kw}
        ),
    )
    return emitted, patcher


def _cited(emitted: list[dict]) -> list[dict]:
    return [item for item in emitted if item["type"] == ArtifactType.CITATION_USE]


REPORT_CITING_BOTH = (
    "Brandabschnitte sind zu begrenzen [1]. Ergänzend gilt [2].\n\n"
    "## Quellen\n"
    "- [1] [KB] oib-rl_2_ausgabe_mai_2023.pdf, p.12\n"
    "- [2] [Web] Beispiel: https://example.com/a\n"
)


class TestCitedSourceRegistryResolution:
    def test_an_attached_registry_marks_a_document_cited(self):
        callback = AgentEventCallback(source_registry=_kb_registry())
        emitted, patcher = _capture_artifacts(callback)
        with patcher:
            callback.emit_final_report(REPORT_CITING_BOTH)

        keys = [item.get("citation_key") for item in _cited(emitted)]
        assert "oib-rl_2_ausgabe_mai_2023.pdf, p.12" in keys

    def test_an_attached_registry_still_marks_the_web_source_cited(self):
        callback = AgentEventCallback(source_registry=_kb_registry())
        emitted, patcher = _capture_artifacts(callback)
        with patcher:
            callback.emit_final_report(REPORT_CITING_BOTH)

        assert any(item.get("url") == "https://example.com/a" for item in _cited(emitted))

    def test_a_provider_callable_is_resolved_at_emit_time(self):
        registry = _kb_registry()
        calls: list[int] = []

        def provider():
            calls.append(1)
            return registry

        callback = AgentEventCallback()
        callback.set_source_registry(provider)
        emitted, patcher = _capture_artifacts(callback)
        with patcher:
            callback.emit_final_report(REPORT_CITING_BOTH)

        assert calls, "the provider was never called"
        assert any(item.get("citation_key") for item in _cited(emitted))

    def test_a_broken_provider_falls_back_to_the_session_registry(self):
        from agent.citations.session import reset_session_registry
        from agent.citations.session import set_session_registry

        def provider():
            raise RuntimeError("registry handle went away")

        callback = AgentEventCallback(source_registry=provider)
        emitted, patcher = _capture_artifacts(callback)
        token = set_session_registry(_kb_registry())
        try:
            with patcher:
                callback.emit_final_report(REPORT_CITING_BOTH)
        finally:
            reset_session_registry(token)

        assert any(item.get("citation_key") for item in _cited(emitted))

    def test_tool_results_alone_are_enough_to_mark_a_document_cited(self):
        callback = AgentEventCallback()
        tool_output = (
            "Found 1 passage, best first:\n"
            "\n"
            "## oib-rl_2_ausgabe_mai_2023.pdf\n"
            "\n"
            "### [1] `oib-rl_2_ausgabe_mai_2023.pdf, p.12`\n"
            "<document_content>\n"
            "Brandabschnitte sind zu begrenzen.\n"
            "</document_content>\n"
            "\n"
        )
        emitted, patcher = _capture_artifacts(callback)
        with patcher:
            callback.on_tool_end(tool_output, run_id="run-kb", name="knowledge_search")
            callback.emit_final_report(REPORT_CITING_BOTH)

        keys = [item.get("citation_key") for item in _cited(emitted)]
        assert "oib-rl_2_ausgabe_mai_2023.pdf, p.12" in keys

    def test_a_document_no_tool_ever_returned_is_not_guessed(self):
        callback = AgentEventCallback()
        emitted, patcher = _capture_artifacts(callback)
        with patcher:
            callback.emit_final_report(REPORT_CITING_BOTH)

        assert [item.get("citation_key") for item in _cited(emitted) if item.get("citation_key")] == []


class TestVerifiedCitedSourceStream:
    def test_raw_streaming_output_claims_nothing_as_cited(self):
        callback = AgentEventCallback(source_registry=_kb_registry())
        emitted, patcher = _capture_artifacts(callback)
        with patcher:
            callback.on_llm_end(_StubLLMResult(REPORT_CITING_BOTH + "x" * 200), run_id="run-1")

        assert _cited(emitted) == []
        assert any(item["type"] == ArtifactType.OUTPUT for item in emitted)

    def test_the_verified_report_is_what_announces_cited_sources(self):
        callback = AgentEventCallback(source_registry=_kb_registry())
        emitted, patcher = _capture_artifacts(callback)
        with patcher:
            callback.on_llm_end(_StubLLMResult(REPORT_CITING_BOTH + "x" * 200), run_id="run-1")
            callback.emit_final_report(REPORT_CITING_BOTH)

        cited = _cited(emitted)
        assert any(item.get("citation_key") for item in cited)
        assert any(item.get("url") == "https://example.com/a" for item in cited)

    def test_a_citation_verification_stripped_is_never_announced(self):
        from agent.citations.verification import verify_citations

        registry = _kb_registry()
        draft = (
            "Brandabschnitte sind zu begrenzen [1]. Weiters [2].\n\n"
            "## Quellen\n"
            "- [1] oib-rl_2_ausgabe_mai_2023.pdf | base_corpus | Seiten 12 | Punkte 3 | Turn 1\n"
            "- [2] [Web] Beispiel: https://example.com/a\n"
        )
        verification = verify_citations(draft, registry)
        assert verification.removed_citations, "fixture no longer exercises a stripped citation"
        assert "oib-rl_2_ausgabe_mai_2023.pdf" not in verification.verified_report, (
            "fixture no longer strips the RETRIEVED document, so it cannot discriminate"
        )

        callback = AgentEventCallback(source_registry=registry)
        emitted, patcher = _capture_artifacts(callback)
        with patcher:
            callback.on_llm_end(_StubLLMResult(draft + "x" * 200), run_id="run-1")
            callback.emit_final_report(verification.verified_report)

        cited = _cited(emitted)
        cited_urls = [item.get("url") for item in cited]
        cited_keys = [item.get("citation_key") for item in cited]
        assert "oib-rl_2_ausgabe_mai_2023.pdf, p.12" not in cited_keys
        assert "https://fabricated.example.org/nie-abgerufen" not in cited_urls
        assert "https://example.com/a" in cited_urls

    def test_a_source_only_an_intermediate_agent_cited_is_not_announced(self):
        from agent.citations.entries import SourceEntry

        registry = _kb_registry()
        registry.add(SourceEntry(url="https://example.com/b", source_type="generic", tool_name="web_search"))
        notes = (
            "Recherchenotizen: Beides ist einschlägig [1][2].\n\n"
            "## Quellen\n"
            "- [1] [Web] Beispiel A: https://example.com/a\n"
            "- [2] [Web] Beispiel B: https://example.com/b\n"
        ) + "x" * 200
        final_report = (
            "Brandabschnitte sind zu begrenzen [1].\n\n## Quellen\n- [1] [Web] Beispiel A: https://example.com/a\n"
        )

        callback = AgentEventCallback(source_registry=registry)
        emitted, patcher = _capture_artifacts(callback)
        with patcher:
            callback.on_llm_end(_StubLLMResult(notes), run_id="run-researcher")
            callback.emit_final_report(final_report)

        cited_urls = [item.get("url") for item in _cited(emitted)]
        assert cited_urls == ["https://example.com/a"]

    def test_a_citation_failure_never_costs_the_user_the_report(self):
        callback = AgentEventCallback(source_registry=_kb_registry())
        emitted, patcher = _capture_artifacts(callback)
        with patcher, patch.object(callback, "_emit_cited_sources", side_effect=RuntimeError("boom")):
            callback.emit_final_report(REPORT_CITING_BOTH)

        assert [item["type"] for item in emitted] == [ArtifactType.OUTPUT]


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
