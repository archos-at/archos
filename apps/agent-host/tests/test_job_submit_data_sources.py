from __future__ import annotations

import logging
from types import SimpleNamespace
from typing import Any
from unittest.mock import AsyncMock
from unittest.mock import MagicMock

import pytest
from fastapi import APIRouter
from fastapi import FastAPI
from fastapi.testclient import TestClient
from httpx import Response

from agent.common.data_source_registry import populate_from_config
from agent.common.data_source_registry import reset_registry
from agent_host.routes import builder_state
from agent_host.routes import job_data_sources

TOKEN = "real-secret"  # noqa: S105  # pragma: allowlist secret


@pytest.fixture(autouse=True)
def data_source_registry():
    reset_registry()
    populate_from_config(
        [
            {
                "id": "web_search",
                "name": "Web Search",
                "description": "Search the web.",
                "tools": ["web_search"],
            },
            {
                "id": "knowledge_layer",
                "name": "Knowledge Base",
                "description": "Search uploaded documents.",
                "tools": ["knowledge_search_tool"],
            },
        ]
    )
    yield
    reset_registry()


@pytest.fixture
async def submit_app(monkeypatch, tmp_path):
    from agent_host.jobs import access
    from agent_host.jobs import event_store
    from agent_host.jobs import submit
    from agent_host.routes import jobs as jobs_routes
    from agent_host.routes.skills import add_skill_routes

    monkeypatch.setenv("INTERNAL_API_TOKEN", TOKEN)
    monkeypatch.setenv("APP_ENV", "production")
    submitted_job = AsyncMock(return_value="job-1")
    monkeypatch.setattr(access, "ensure_job_access_table", MagicMock())
    monkeypatch.setattr(event_store.EventStore, "_ensure_table_exists", MagicMock())
    monkeypatch.setattr(submit, "submit_agent_job", submitted_job)

    worker = SimpleNamespace(
        _db_url=f"sqlite+aiosqlite:///{tmp_path / 'test.db'}",
        _config_file_path="config.yml",
        _log_level=20,
        _front_end_config=SimpleNamespace(expiry_seconds=86400),
    )

    web_tool = SimpleNamespace(name="web_search")
    knowledge_tool = SimpleNamespace(name="knowledge_search_tool")
    tools_by_name: dict[str, SimpleNamespace] = {
        "web_search": web_tool,
        "knowledge_search_tool": knowledge_tool,
    }

    async def _filtered_get_tools(*, tool_names, wrapper_type):  # noqa: ARG001 - mirror real signature
        return [tools_by_name[name] for name in tool_names if name in tools_by_name]

    builder = MagicMock()
    builder.get_function_config.return_value = SimpleNamespace(tools=None, exclude_tools=[])
    builder.get_tools = AsyncMock(side_effect=_filtered_get_tools)

    monkeypatch.setattr(builder_state, "_active_builder", None)
    app = FastAPI()
    await jobs_routes.register_job_routes(app, builder, worker)
    router = APIRouter()
    add_skill_routes(router)
    app.include_router(router)
    return app, submitted_job, builder


def _submit(app: FastAPI, *, token: str = TOKEN, **body: Any) -> Response:
    with TestClient(app) as client:
        return client.post(
            "/v1/internal/skills/submit",
            json={"input": "query", "output": "chat", "organization_id": "org-1", **body},
            headers={"x-internal-token": token},
        )


@pytest.mark.asyncio
async def test_data_sources_lists_registry_and_reports_vlm_available_true(submit_app, monkeypatch):
    app, _submitted_job, _builder = submit_app
    monkeypatch.setenv("VLM_API_KEY", "vlm-secret")
    monkeypatch.delenv("OPENROUTER_API_KEY", raising=False)

    with TestClient(app) as client:
        response = client.get("/v1/data_sources")

    assert response.status_code == 200
    body = response.json()
    assert {source["id"] for source in body["data_sources"]} == {"web_search", "knowledge_layer"}
    assert body["vlm_available"] is True


@pytest.mark.asyncio
async def test_data_sources_reports_vlm_available_false_without_a_key(submit_app, monkeypatch):
    app, _submitted_job, _builder = submit_app
    monkeypatch.delenv("VLM_API_KEY", raising=False)
    monkeypatch.delenv("VLM_BASE_URL", raising=False)
    monkeypatch.delenv("OPENROUTER_API_KEY", raising=False)

    with TestClient(app) as client:
        response = client.get("/v1/data_sources")

    assert response.status_code == 200
    assert response.json()["vlm_available"] is False


@pytest.mark.asyncio
async def test_data_sources_vlm_available_true_via_provider_inference(submit_app, monkeypatch):
    app, _submitted_job, _builder = submit_app
    monkeypatch.delenv("VLM_API_KEY", raising=False)
    monkeypatch.delenv("VLM_BASE_URL", raising=False)
    monkeypatch.setenv("OPENROUTER_API_KEY", "openrouter-secret")

    with TestClient(app) as client:
        response = client.get("/v1/data_sources")

    assert response.status_code == 200
    assert response.json()["vlm_available"] is True


@pytest.mark.asyncio
async def test_submit_forwards_empty_data_sources(submit_app):
    app, submitted_job, _builder = submit_app

    assert _submit(app, data_sources=[]).status_code == 200
    assert submitted_job.await_args.kwargs["data_sources"] == []


@pytest.mark.asyncio
async def test_submit_dedupes_problematic_ids_preserving_first_seen_order_and_casing(submit_app):
    app, submitted_job, builder = submit_app
    builder.get_function_config.return_value = SimpleNamespace(tools=None, exclude_tools=["web_search"])

    response = _submit(app, data_sources=["Missing", "web_search", "missing", "WEB_SEARCH"])

    assert response.status_code == 422
    assert response.json()["detail"] == {
        "message": (
            "Unknown data source(s): Missing. Data source(s) are not available for agent 'researcher': web_search"
        ),
        "invalid_ids": ["Missing"],
        "unavailable_for_agent": ["web_search"],
        "known_ids": ["knowledge_layer", "web_search"],
    }
    builder.get_function_config.assert_called_with("shallow_research_agent")
    submitted_job.assert_not_awaited()


@pytest.mark.asyncio
async def test_submit_forwards_omitted_data_sources_without_resolving_tools(submit_app):
    app, submitted_job, builder = submit_app

    assert _submit(app).status_code == 200
    builder.get_function_config.assert_not_called()
    builder.get_tools.assert_not_awaited()
    submitted_job.assert_awaited_once()
    assert submitted_job.await_args.kwargs["data_sources"] is None


@pytest.mark.asyncio
async def test_submit_forwards_valid_data_sources_exactly_as_provided(submit_app):
    app, submitted_job, _builder = submit_app

    assert _submit(app, data_sources=["WEB_SEARCH", "web_search", "knowledge_layer"]).status_code == 200
    submitted_job.assert_awaited_once()
    assert submitted_job.await_args.kwargs["data_sources"] == ["WEB_SEARCH", "web_search", "knowledge_layer"]


@pytest.mark.asyncio
async def test_submit_with_valid_and_unknown_sources_names_only_the_unknown(submit_app):
    app, submitted_job, _builder = submit_app

    response = _submit(app, data_sources=["web_search", "does_not_exist"])

    assert response.status_code == 422
    assert response.json()["detail"] == {
        "message": "Unknown data source(s): does_not_exist",
        "invalid_ids": ["does_not_exist"],
        "unavailable_for_agent": [],
        "known_ids": ["knowledge_layer", "web_search"],
    }
    submitted_job.assert_not_awaited()


@pytest.mark.asyncio
async def test_a_caller_without_the_internal_token_validates_nothing(submit_app):
    app, submitted_job, builder = submit_app

    assert _submit(app, token="guessed", data_sources=["does_not_exist"]).status_code == 403  # noqa: S106
    builder.get_tools.assert_not_awaited()
    submitted_job.assert_not_awaited()


@pytest.mark.asyncio
async def test_submit_answers_500_when_the_agent_s_tools_cannot_be_resolved(submit_app, caplog):
    app, submitted_job, builder = submit_app
    builder.get_tools.side_effect = RuntimeError("tool resolution failed")
    caplog.set_level(logging.ERROR, logger="agent_host.routes.job_data_sources")

    response = _submit(app, data_sources=["web_search"])

    assert response.status_code == 500
    assert response.json()["detail"] == "Failed to validate data sources for selected agent"
    assert "Failed to validate data sources for agent researcher using config shallow_research_agent" in caplog.text
    submitted_job.assert_not_awaited()


@pytest.mark.asyncio
async def test_validation_does_not_call_get_all_tool_refs_when_fn_config_tools_is_explicit(submit_app, monkeypatch):
    app, submitted_job, builder = submit_app
    builder.get_function_config.return_value = SimpleNamespace(tools=["knowledge_search_tool"], exclude_tools=[])

    spy = MagicMock(wraps=job_data_sources.get_all_tool_refs)
    monkeypatch.setattr(job_data_sources, "get_all_tool_refs", spy)

    assert _submit(app, data_sources=["knowledge_layer"]).status_code == 200
    spy.assert_not_called()
    builder.get_tools.assert_awaited_once()
    assert builder.get_tools.await_args.kwargs["tool_names"] == ["knowledge_search_tool"]
    submitted_job.assert_awaited_once()
