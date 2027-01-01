import json
from unittest.mock import AsyncMock
from unittest.mock import MagicMock
from unittest.mock import patch

import httpx
import pytest
from fastapi import APIRouter
from fastapi import FastAPI
from httpx import ASGITransport
from httpx import AsyncClient

from agent_host.routes.source_reading import SourceReadingRequest
from agent_host.routes.source_reading import add_source_reading_routes
from agent_host.routes.source_reading import build_user_content
from agent_host.routes.source_reading import doubts_of

PAGE = "Übersicht. Region Nord | 10. April 2021. Region Süd | 1. Juli 2023. Ausgenommen ist Punkt 2.2."
BODY = {
    "entry": {
        "type": "relation",
        "id": "relation:north-guideline",
        "claims": {"validFrom": "2021-04-10", "territory": "R-1", "form": "text"},
        "names": {"R-1": "Region Nord"},
        "set_by_the_office": ["form"],
    },
    "sources": [{"url": "https://law.example.org/a", "quote": "Region Nord | 10. April 2021", "around": PAGE}],
    "request_id": "r1",
}


def answer(**changes):
    claims = {
        "validFrom": {"verdict": "follows", "words": "Region Nord | 10. April 2021", "reason": ""},
        "territory": {"verdict": "follows", "words": "Region Nord", "reason": ""},
        "form": {"verdict": "follows", "words": "", "reason": ""},
    }
    claims |= changes.pop("claims", {})
    listed = [{"claim": name, **reading} for name, reading in claims.items() if reading]
    return {"claims": listed, "quote_carries": True, "left_out": [], **changes}


def doubts(data):
    found = doubts_of(data, SourceReadingRequest.model_validate(BODY))
    return None if found is None else [(doubt.claim, doubt.kind, doubt.detail) for doubt in found]


def test_an_entry_the_source_carries_leaves_no_doubt():
    assert doubts(answer()) == []


@pytest.mark.parametrize(
    ("changes", "claim", "kind", "detail"),
    [
        (
            {"claims": {"validFrom": {"verdict": "contradicted", "words": "1. Juli 2023", "reason": "Other row."}}},
            "validFrom",
            "contradicted",
            "Other row.",
        ),
        ({"claims": {"territory": {"verdict": "not_stated"}}}, "territory", "not_stated", ""),
        ({"claims": {"territory": None}}, "territory", "no_verdict", ""),
        (
            {"claims": {"validFrom": {"verdict": "follows", "words": "11. April 2021"}}},
            "validFrom",
            "words_not_found",
            "11. April 2021",
        ),
        ({"claims": {"validFrom": {"verdict": "follows", "words": ""}}}, "validFrom", "words_not_found", ""),
        (
            {"claims": {"form": {"verdict": "contradicted", "reason": "It is a scan."}}},
            "form",
            "contradicted",
            "It is a scan.",
        ),
        (
            {"claims": {"validTo": {"verdict": "contradicted", "reason": "No end is given."}}},
            "entry",
            "contradicted",
            "validTo: No end is given.",
        ),
        ({"quote_carries": False}, "entry", "quote_too_little", ""),
        ({"left_out": ["Punkt 2.2 ist ausgenommen."]}, "entry", "left_out", "Punkt 2.2 ist ausgenommen."),
    ],
)
def test_whatever_is_not_shown_to_follow_is_a_doubt(changes, claim, kind, detail):
    assert doubts(answer(**changes)) == [(claim, kind, detail)]


@pytest.mark.parametrize(
    "data",
    [
        {},
        {"claims": []},
        {**answer(), "quote_carries": "yes"},
        {**answer(), "claims": [{"claim": "validFrom", "verdict": "sure"}]},
        {**answer(), "claims": answer()["claims"] + answer()["claims"]},
    ],
)
def test_an_answer_that_is_no_reading_is_none(data):
    assert doubts(data) is None


def test_the_reader_sees_the_entry_and_its_sources_and_the_request_takes_nothing_else():
    content = build_user_content(SourceReadingRequest.model_validate(BODY))
    assert "Region Nord | 10. April 2021" in content
    assert "r1" not in content.replace("R-1", "")
    with pytest.raises(ValueError):
        SourceReadingRequest.model_validate({**BODY, "note": "The writer is sure."})


@pytest.fixture
def app(monkeypatch):
    monkeypatch.setenv("SOURCE_READER_LLM_API_KEY", "test-key")
    app, router = FastAPI(), APIRouter()
    add_source_reading_routes(router)
    app.include_router(router)
    return app


async def _read(app, content=None, error=None):
    response = MagicMock(spec=httpx.Response)
    response.status_code = 200
    response.raise_for_status = MagicMock()
    response.json.return_value = {"choices": [{"message": {"content": content}, "finish_reason": "stop"}]}
    client = MagicMock()
    client.__aenter__ = AsyncMock(return_value=client)
    client.__aexit__ = AsyncMock(return_value=False)
    client.post = AsyncMock(side_effect=error) if error else AsyncMock(return_value=response)
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as caller:
        with patch("httpx.AsyncClient", MagicMock(return_value=client)):
            return (await caller.post("/v1/source-reading", json=BODY)).json()


@pytest.mark.asyncio
async def test_the_route_answers_the_verdict_with_its_model(app):
    read = await _read(app, json.dumps(answer()))
    assert (read["verdict"], read["doubts"], read["error"]) == ("follows", [], None)
    assert read["model"]
    assert (await _read(app, json.dumps(answer(quote_carries=False))))["verdict"] == "doubt"


@pytest.mark.asyncio
@pytest.mark.parametrize(
    ("content", "error", "code"),
    [
        ("not json", None, "llm_response_malformed"),
        ('{"claims": []}', None, "llm_response_malformed"),
        (None, httpx.ReadTimeout("slow"), "llm_request_failed"),
    ],
)
async def test_without_a_reading_there_is_no_verdict(app, content, error, code):
    read = await _read(app, content, error)
    assert (read["verdict"], read["error"]) == (None, code)
