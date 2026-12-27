from __future__ import annotations

from unittest.mock import patch

import httpx
import pytest
from fastapi import APIRouter
from fastapi import Depends
from fastapi import FastAPI

from agent.common import cost_tracking
from agent_host.routes.generate_summary import add_generate_summary_routes
from agent_host.routes.request_costs import book_model_calls_to_the_office

_ANSWER = {
    "id": "gen-1",
    "model": "vendor/model",
    "choices": [{"message": {"content": "Ein Projekt."}, "finish_reason": "stop"}],
    "usage": {"prompt_tokens": 100, "completion_tokens": 20, "total_tokens": 120, "cost": 0.0042},
}


class _Provider(httpx.AsyncBaseTransport):
    async def handle_async_request(self, request: httpx.Request) -> httpx.Response:
        return httpx.Response(200, json=_ANSWER, request=request)


@pytest.fixture
def booked(monkeypatch):
    posted: list[dict] = []
    monkeypatch.setattr(cost_tracking, "_post_usage_events", posted.append)
    return posted


async def _summarize(headers: dict[str, str]) -> None:
    app = FastAPI()
    router = APIRouter()
    add_generate_summary_routes(router)
    app.include_router(router, dependencies=[Depends(book_model_calls_to_the_office)])
    caller = httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://test")
    provider = httpx.AsyncClient(transport=_Provider())
    async with caller:
        with (
            patch("httpx.AsyncClient", return_value=provider),
            patch("agent.common.model_overrides.resolve_org_zdr_only", return_value=False),
            patch("agent.common.llm_credentials.resolve_org_llm_credential", return_value=None),
        ):
            response = await caller.post("/v1/generate-summary", json={"profile_text": "Büro."}, headers=headers)
    assert response.json()["summary"] == "Ein Projekt."
    cost_tracking._flush_executor.submit(lambda: None).result()


@pytest.mark.asyncio
async def test_a_helper_call_reaches_the_ledger_of_its_office(booked, monkeypatch):
    monkeypatch.setenv("SUMMARY_LLM_API_KEY", "test-key")

    await _summarize({"x-organization-id": "org_1", "x-user-id": "user_1", "x-project-id": "project_1"})

    [batch] = booked
    assert (batch["organizationId"], batch["userId"], batch["projectId"]) == ("org_1", "user_1", "project_1")
    [event] = batch["events"]
    assert (event["role"], event["costUsd"], event["totalTokens"]) == ("project_summary", 0.0042, 120)


@pytest.mark.asyncio
async def test_work_of_no_office_is_booked_to_none(booked, monkeypatch):
    monkeypatch.setenv("SUMMARY_LLM_API_KEY", "test-key")

    await _summarize({})

    assert booked == []


@pytest.mark.asyncio
async def test_one_office_never_pays_for_the_next_request(booked, monkeypatch):
    monkeypatch.setenv("SUMMARY_LLM_API_KEY", "test-key")

    await _summarize({"x-organization-id": "org_1"})
    await _summarize({"x-organization-id": "org_2"})

    assert [batch["organizationId"] for batch in booked] == ["org_1", "org_2"]
