from __future__ import annotations

from unittest.mock import patch

import httpx
import pytest
from fastapi import APIRouter
from fastapi import Depends
from fastapi import FastAPI

from agent.common import cost_tracking
from agent.common import llm_credentials
from agent.common.llm_credentials import OrgKeys
from agent.common.llm_credentials import PlatformKey
from agent.common.llm_credentials import reset_credential_cache
from agent.knowledge.folder_cards import organization_hint
from agent_host.routes.generate_summary import add_generate_summary_routes
from agent_host.routes.request_costs import RequestCosts
from agent_host.routes.request_costs import book_model_calls_to_the_office

_ANSWER = {
    "id": "gen-1",
    "model": "vendor/model",
    "choices": [{"message": {"content": "Ein Projekt."}, "finish_reason": "stop"}],
    "usage": {"prompt_tokens": 100, "completion_tokens": 20, "total_tokens": 120, "cost": 0.0042},
}


class _Provider(httpx.AsyncBaseTransport):
    def __init__(self, spent: frozenset[str] = frozenset()) -> None:
        self.keys: list[str] = []
        self._spent = spent

    async def handle_async_request(self, request: httpx.Request) -> httpx.Response:
        key = request.headers["authorization"].removeprefix("Bearer ")
        self.keys.append(key)
        if key in self._spent:
            refusal = {"error": {"code": 403, "metadata": {"limit_source": "openrouter_key_limit"}}}
            return httpx.Response(403, json=refusal, request=request)
        return httpx.Response(200, json=_ANSWER, request=request)


@pytest.fixture(autouse=True)
def keys_of_offices(monkeypatch):
    held: dict[str, OrgKeys] = {}
    reset_credential_cache()
    monkeypatch.setattr(llm_credentials, "_fetch_keys", lambda office: held.get(office, OrgKeys()))
    yield held
    reset_credential_cache()


@pytest.fixture
def booked(monkeypatch):
    posted: list[dict] = []
    monkeypatch.setattr(cost_tracking, "_post_usage_events", posted.append)
    return posted


async def _summary(headers: dict[str, str], transport: _Provider) -> dict:
    app = FastAPI()
    router = APIRouter()
    add_generate_summary_routes(router)
    app.include_router(router, dependencies=[Depends(book_model_calls_to_the_office)])
    caller = httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://test")
    provider = httpx.AsyncClient(transport=transport)
    async with caller:
        with (
            patch("httpx.AsyncClient", return_value=provider),
            patch("agent.common.model_overrides.resolve_org_zdr_only", return_value=False),
        ):
            response = await caller.post("/v1/generate-summary", json={"profile_text": "Büro."}, headers=headers)
    cost_tracking._flush_executor.submit(lambda: None).result()
    return response.json()


async def _summarize(headers: dict[str, str]) -> None:
    assert (await _summary(headers, _Provider()))["summary"] == "Ein Projekt."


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


@pytest.mark.asyncio
async def test_under_auth_an_office_nobody_vouches_for_is_not_booked(booked, monkeypatch):
    monkeypatch.setenv("SUMMARY_LLM_API_KEY", "test-key")
    monkeypatch.setenv("REQUIRE_AUTH", "true")
    monkeypatch.setenv("INTERNAL_API_TOKEN", "internal")

    await _summarize({"x-organization-id": "org_forged"})
    await _summarize({"x-organization-id": "org_1", "x-internal-token": "internal"})

    assert [batch["organizationId"] for batch in booked] == ["org_1"]


def test_booking_a_request_starts_no_folder_cards():
    token = cost_tracking.cost_tracker_var.set(RequestCosts(organization_id="org_1"))
    try:
        assert organization_hint("proj_one") is None
    finally:
        cost_tracking.cost_tracker_var.reset(token)


@pytest.mark.asyncio
async def test_an_office_at_the_limit_of_its_key_leaves_the_others_working(booked, keys_of_offices, monkeypatch):
    monkeypatch.setenv("OPENROUTER_API_KEY", "shared-key")
    keys_of_offices.update(
        org_spent=OrgKeys(platform=PlatformKey("key-of-spent")), org_other=OrgKeys(platform=PlatformKey("key-of-other"))
    )
    provider = _Provider(spent=frozenset({"key-of-spent"}))

    refused = await _summary({"x-organization-id": "org_spent"}, provider)
    served = await _summary({"x-organization-id": "org_other"}, provider)

    assert (refused["summary"], refused["error"]) == ("", "llm_request_failed")
    assert (served["summary"], served["error"]) == ("Ein Projekt.", None)
    assert provider.keys == ["key-of-spent", "key-of-other"]
    assert [batch["organizationId"] for batch in booked] == ["org_other"]


@pytest.mark.asyncio
async def test_a_key_that_cannot_be_had_sends_nothing_on_the_shared_one(booked, monkeypatch):
    monkeypatch.setenv("OPENROUTER_API_KEY", "shared-key")
    monkeypatch.setattr(llm_credentials, "_fetch_keys", _unreachable)
    provider = _Provider()

    assert (await _summary({"x-organization-id": "org_1"}, provider))["summary"] == ""

    assert (provider.keys, booked) == ([], [])


def _unreachable(_office: str) -> OrgKeys:
    raise ConnectionError("the web app is down")
