from types import SimpleNamespace
from unittest.mock import AsyncMock
from unittest.mock import MagicMock
from unittest.mock import patch

import pytest

from tests.provider_doubles import NAT_LLM_CONFIG
from tests.provider_doubles import nat_langchain_client


@pytest.fixture(name="event_store_cache_guard", autouse=True)
async def fixture_event_store_cache_guard():
    from agent_host.jobs.event_store import EventStore

    yield
    await EventStore.dispose_all_engines_async()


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

        store1 = EventStore(db_url, "job-1")
        engine1 = store1._sync_engine

        store2 = EventStore(db_url, "job-2")
        engine2 = store2._sync_engine

        assert engine1 is engine2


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
    async def test_create_llm_provider_serves_the_configured_llm(self):
        from types import SimpleNamespace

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
        assert provider.get() is shared_llm
        builder.get_llm.assert_awaited_once()

    def test_a_config_no_registered_agent_has_is_refused(self):
        from agent_host.jobs.agent_construction import _create_agent_instance

        with pytest.raises(TypeError, match="SimpleNamespace"):
            _create_agent_instance(
                object, llm_provider=None, tools=[], fn_config=SimpleNamespace(), verbose=False, callbacks=[]
            )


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


async def test_disposing_the_engines_returns_once_their_async_connections_are_closed(tmp_path):
    from sqlalchemy import text

    from agent.knowledge.document_metadata_store import DocumentMetadataStore
    from agent_host.jobs.event_store import EventStore

    with_events = f"sqlite+aiosqlite:///{tmp_path}/events.db"
    without_events = f"sqlite+aiosqlite:///{tmp_path}/documents.db"
    EventStore(with_events, "job-1")
    pools = []
    for db_url in (with_events, without_events):
        engine = DocumentMetadataStore._get_or_create_async_engine(db_url)
        async with engine.connect() as conn:
            await conn.execute(text("SELECT 1"))
        pools.append(engine.pool)
    assert [pool.checkedin() for pool in pools] == [1, 1]

    await EventStore.dispose_all_engines_async()

    assert [pool.checkedin() for pool in pools] == [0, 0]
