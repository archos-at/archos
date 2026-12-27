from __future__ import annotations

import asyncio
import base64
import json

import httpx
import pytest
from fastapi import APIRouter
from fastapi import FastAPI
from httpx import ASGITransport
from httpx import AsyncClient

from agent.common.credential_resolution import ResolvedCredential
from agent.common.openrouter import NO_RETENTION_LIMITS
from agent.common.openrouter import ZERO_DATA_RETENTION
from agent_host.routes import _dictation_polish as polish
from agent_host.routes import dictation as route
from agent_host.routes._dictation_text import clean_transcript

TOKEN = "test-internal-token"
AUDIO = b"\x1aE\xdf\xa3 fake webm bytes"


@pytest.mark.parametrize(
    ("raw", "expected"),
    [
        ("Äh, wir müssen das prüfen.", "Wir müssen das prüfen."),
        ("Das ist, äh, wichtig.", "Das ist wichtig."),
        ("Ich glaube, ähm, dass die OIB-Richtlinie 2 gilt.", "Ich glaube, dass die OIB-Richtlinie 2 gilt."),
        ("Um, I think the fire rating, uh, needs a check.", "I think the fire rating needs a check."),
        ("And, um, the Stiegenhaus needs, erm, a review.", "And the Stiegenhaus needs a review."),
        ("Ummm, let's go.", "Let's go."),
        ("Ja. Äh, gut.", "Ja. Gut."),
        ("Das passt, äh.", "Das passt."),
        ("Ich, äh, äh, weiß nicht.", "Ich weiß nicht."),
    ],
)
def test_fillers_are_removed(raw: str, expected: str):
    assert clean_transcript(raw) == expected


@pytest.mark.parametrize(
    "kept",
    [
        "Es geht um die Fluchtwege.",
        "Wir treffen uns um, sagen wir, acht Uhr.",
        "Das ist eh schon klar, er kommt.",
        "Mhm, genau.",
        "Bitte prüf den Fire Safety Report für das Stiegenhaus.",
    ],
)
def test_words_that_look_like_fillers_stay(kept: str):
    assert clean_transcript(kept) == kept


@pytest.mark.parametrize(
    "silence", ["", "   ", "Äh... ähm.", "Untertitel im Auftrag des ZDF für funk, 2017", "[pause]", "(laughs) [MUSIC]"]
)
def test_silence_and_hallucinated_credits_insert_nothing(silence: str):
    assert clean_transcript(silence) == ""


def test_audio_event_tags_go_and_a_dictated_aside_stays():
    assert clean_transcript("Bitte prüf [pause] das Stiegenhaus.") == "Bitte prüf das Stiegenhaus."
    assert clean_transcript("Prüf das Gutachten (Statik) und OIB [2].") == "Prüf das Gutachten (Statik) und OIB [2]."


def test_an_own_openai_key_is_sent_that_providers_own_model_names():
    assert route.dictation_models("https://api.openai.com/v1") == route.OWN_KEY_MODELS
    assert route.dictation_models("https://openrouter.ai/api/v1")[0] == route.DEFAULT_MODEL


def test_the_ui_language_picks_the_hint_and_never_a_fixed_language():
    assert route.wording_hint("en-GB") != route.wording_hint("de")
    assert route.wording_hint(None) == route.wording_hint("de")


def test_models_are_configurable_and_the_fallback_can_be_switched_off(monkeypatch):
    monkeypatch.setenv(route.MODEL_ENV, "vendor/primary")
    monkeypatch.setenv(route.FALLBACK_MODEL_ENV, "vendor/fallback")
    assert route.dictation_models() == ("vendor/primary", "vendor/fallback")
    monkeypatch.setenv(route.FALLBACK_MODEL_ENV, "")
    assert route.dictation_models() == ("vendor/primary",)


def test_the_platforms_key_is_always_pinned_and_an_own_key_follows_its_organization(monkeypatch):
    resolved: dict[str, ResolvedCredential] = {}
    monkeypatch.setattr(route, "resolve_llm_credential", lambda **_kwargs: resolved["cred"])

    resolved["cred"] = _credential(source="env", policy=NO_RETENTION_LIMITS)
    assert route._credential("org_1").data_policy == ZERO_DATA_RETENTION

    resolved["cred"] = _credential(source="byok", policy=NO_RETENTION_LIMITS)
    assert route._credential("org_1").data_policy == NO_RETENTION_LIMITS


@pytest.fixture
def app(monkeypatch):
    monkeypatch.setenv("INTERNAL_API_TOKEN", TOKEN)
    monkeypatch.delenv(route.MODEL_ENV, raising=False)
    monkeypatch.delenv(route.FALLBACK_MODEL_ENV, raising=False)
    application = FastAPI()
    router = APIRouter()
    route.add_dictation_routes(router)
    application.include_router(router)
    return application


def _credential(base_url: str = "https://openrouter.ai/api/v1", *, source: str = "env", policy=NO_RETENTION_LIMITS):
    return ResolvedCredential(api_key="sk-test", base_url=base_url, model="unused", source=source, data_policy=policy)


@pytest.fixture
def provider(monkeypatch):

    class Provider:
        requests: list[httpx.Request] = []
        replies: list[httpx.Response] = []
        credential = _credential()

    def handler(request: httpx.Request) -> httpx.Response:
        Provider.requests.append(request)
        return Provider.replies.pop(0) if Provider.replies else httpx.Response(503, json={"error": "no reply"})

    def client(**kwargs):
        kwargs.pop("cls", None)
        return httpx.AsyncClient(transport=httpx.MockTransport(handler), **kwargs)

    Provider.requests = []
    Provider.replies = []
    Provider.polish_credential = ResolvedCredential(
        api_key="", base_url="https://openrouter.ai/api/v1", model="x", source="none"
    )
    monkeypatch.setattr(route, "limited_async_http_client", client)
    monkeypatch.setattr(polish, "limited_async_http_client", client)
    monkeypatch.setattr(route, "_credential", lambda _org: Provider.credential)
    monkeypatch.setattr(polish, "llm_settings", lambda _org: Provider.polish_credential)
    monkeypatch.setattr(polish, "_small_model_override", lambda _org: None)
    monkeypatch.delenv(polish.POLISH_MODEL_ENV, raising=False)
    booked: list[dict] = []
    monkeypatch.setattr("agent.common.cost_tracking._post_usage_events", booked.append)
    Provider.booked = booked
    return Provider


def _ok(text: str, **usage) -> httpx.Response:
    return httpx.Response(200, json={"text": text, "usage": usage}, headers={"x-generation-id": "gen-1"})


async def _post(app, body: dict | None = None, headers: dict | None = None) -> httpx.Response:
    payload = {"audio_base64": base64.b64encode(AUDIO).decode(), "format": "webm", "duration_ms": 4200, "locale": "de"}
    payload.update(body or {})
    sent_headers = {"x-internal-token": TOKEN, "x-organization-id": "org_1", "x-user-id": "user_1"}
    sent_headers.update(headers or {})
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        return await client.post("/v1/dictation", json=payload, headers=sent_headers)


@pytest.mark.asyncio
async def test_a_transcript_comes_back_clean_and_its_cost_is_booked_as_dictation(app, provider):
    provider.replies = [_ok("Äh, prüf bitte das Stiegenhaus, the fire rating.", seconds=4.1, cost=0.0007)]

    response = await _post(app)

    assert response.status_code == 200
    assert response.json() == {
        "text": "Prüf bitte das Stiegenhaus, the fire rating.",
        "transcript": "Prüf bitte das Stiegenhaus, the fire rating.",
        "polished": False,
        "audio_seconds": 4.1,
        "model": route.DEFAULT_MODEL,
        "error": None,
    }
    sent = json.loads(provider.requests[0].content)
    assert provider.requests[0].url.path.endswith("/audio/transcriptions")
    assert sent["input_audio"] == {"data": base64.b64encode(AUDIO).decode(), "format": "webm"}
    assert "language" not in sent, "a fixed language would translate the other half of a mixed sentence"
    assert sent["provider"]["options"]["openai"]["prompt"] == route.wording_hint("de")

    [batch] = provider.booked
    assert batch["activity"] == "dictation"
    assert batch["organizationId"] == "org_1"
    assert batch["userId"] == "user_1"
    [event] = batch["events"]
    assert event["role"] == "dictation"
    assert event["costUsd"] == 0.0007
    assert event["costSource"] == "usage_field"
    assert event["audioSeconds"] == 4.1


@pytest.mark.asyncio
async def test_the_organizations_data_policy_rides_on_the_body(app, provider):
    provider.credential = _credential(policy=ZERO_DATA_RETENTION)
    provider.replies = [_ok("Hallo.")]

    await _post(app)

    routing = json.loads(provider.requests[0].content)["provider"]
    assert routing["zdr"] is True
    assert routing["data_collection"] == "deny"
    assert "options" in routing


@pytest.mark.asyncio
async def test_the_fallback_is_tried_only_after_the_primary_failed(app, provider):
    provider.replies = [httpx.Response(503, json={"error": "busy"}), _ok("Fallback text.")]

    response = await _post(app)

    assert response.json()["text"] == "Fallback text."
    assert response.json()["model"] == route.DEFAULT_FALLBACK_MODEL
    models = [json.loads(r.content)["model"] for r in provider.requests]
    assert models == [route.DEFAULT_MODEL, route.DEFAULT_FALLBACK_MODEL]


@pytest.mark.asyncio
async def test_a_working_primary_never_reaches_the_fallback(app, provider):
    provider.replies = [_ok("Primary.")]
    await _post(app)
    assert len(provider.requests) == 1


@pytest.mark.asyncio
async def test_both_models_failing_is_an_error_code_not_a_crash(app, provider):
    provider.replies = [httpx.Response(500), httpx.Response(200, json={"no": "text"})]

    response = await _post(app)

    assert response.status_code == 200
    assert response.json()["error"] == "transcription_failed"
    assert response.json()["text"] == ""
    assert provider.booked == []


@pytest.mark.asyncio
async def test_silence_returns_empty_text_without_an_error(app, provider):
    provider.replies = [_ok("", seconds=2.0)]
    response = await _post(app)
    assert response.json()["text"] == ""
    assert response.json()["error"] is None


@pytest.mark.asyncio
async def test_an_own_openai_key_gets_the_multipart_contract(app, provider):
    provider.credential = _credential("https://api.openai.com/v1", source="byok")
    provider.replies = [_ok("Own key.")]

    response = await _post(app, {"format": "m4a"})

    assert response.json()["text"] == "Own key."
    request = provider.requests[0]
    assert request.headers["content-type"].startswith("multipart/form-data")
    body = request.content.decode("latin-1")
    assert f'name="model"\r\n\r\n{route.OWN_KEY_MODELS[0]}' in body
    assert "audio/mp4" in body
    assert 'name="language"' not in body
    [event] = provider.booked[0]["events"]
    assert event["isByok"] is True
    assert event["costSource"] == "missing"
    assert event["audioSeconds"] == 4.2, "the browser's measurement stands in when the provider reports none"


@pytest.mark.asyncio
async def test_no_credential_says_so(app, provider):
    provider.credential = ResolvedCredential(
        api_key="", base_url="https://openrouter.ai/api/v1", model="x", source="none"
    )
    response = await _post(app)
    assert response.json()["error"] == "transcription_not_configured"
    assert provider.requests == []


@pytest.mark.asyncio
async def test_audio_that_is_not_base64_is_refused_before_any_provider_call(app, provider):
    response = await _post(app, {"audio_base64": "not base64 at all!"})
    assert response.json()["error"] == "audio_invalid"
    assert provider.requests == []


@pytest.mark.asyncio
async def test_the_internal_token_is_required(app, provider):
    response = await _post(app, headers={"x-internal-token": "wrong"})
    assert response.status_code == 403
    assert provider.requests == []


def _polish_on(provider) -> None:
    provider.polish_credential = ResolvedCredential(
        api_key="sk-test", base_url="https://openrouter.ai/api/v1", model="vendor/small", source="env"
    )


def _completion(text: str, finish_reason: str = "stop") -> httpx.Response:
    return httpx.Response(
        200,
        json={
            "id": "gen-polish",
            "model": "vendor/small",
            "choices": [{"message": {"content": text}, "finish_reason": finish_reason}],
            "usage": {"prompt_tokens": 400, "completion_tokens": 30, "total_tokens": 430, "cost": 0.0001},
        },
    )


RAMBLING = "ähm also wir müssen das Stiegenhaus nein das Treppenhaus im zweiten Stock prüfen the fire rating"
POLISHED = "Wir müssen das Treppenhaus im zweiten Stock prüfen, the fire rating."


@pytest.mark.asyncio
async def test_a_fast_model_writes_the_transcript_up_and_its_cost_is_booked_as_dictation(app, provider):
    _polish_on(provider)
    provider.replies = [_ok(RAMBLING, seconds=6.0, cost=0.0002), _completion(POLISHED)]

    response = await _post(app)

    assert response.json()["text"] == POLISHED
    assert response.json()["polished"] is True
    chat = json.loads(provider.requests[1].content)
    assert provider.requests[1].url.path.endswith("/chat/completions")
    assert chat["model"] == polish.DEFAULT_POLISH_MODEL
    assert chat["provider"]["order"] == list(polish.FAST_PROVIDERS)
    assert chat["provider"]["sort"] == "latency"
    assert chat["reasoning"] == {"effort": "low", "exclude": True}
    assert chat["messages"][0]["content"] == polish.SYSTEM_PROMPT
    assert "<transcript>\nAlso wir müssen das Stiegenhaus" in chat["messages"][1]["content"]
    [batch] = provider.booked
    assert batch["activity"] == "dictation"
    assert [event["role"] for event in batch["events"]] == ["dictation", "dictation"]
    assert batch["events"][1]["costUsd"] == 0.0001


@pytest.mark.asyncio
async def test_the_fast_route_keeps_zero_data_retention(app, provider):
    provider.polish_credential = ResolvedCredential(
        api_key="sk-test",
        base_url="https://openrouter.ai/api/v1",
        model="vendor/small",
        source="env",
        data_policy=ZERO_DATA_RETENTION,
    )
    provider.replies = [_ok(RAMBLING), _completion(POLISHED)]

    await _post(app)

    chat = json.loads(provider.requests[1].content)
    assert chat["provider"]["zdr"] is True
    assert chat["provider"]["order"] == list(polish.FAST_PROVIDERS)


@pytest.mark.asyncio
@pytest.mark.parametrize(
    "reply",
    [
        _completion(
            "Gerne! Hier ist eine ausführliche Erklärung zur Prüfung von Treppenhäusern nach OIB-Richtlinie 2. "
            "Zuerst müssen die Fluchtweglängen ermittelt werden, dann die Brandabschnitte, dann die "
            "Feuerwiderstandsklassen der tragenden Bauteile, dann die Rauchableitung und schließlich die Breite."
        ),
        _completion("Wir müssen das Treppenhaus", finish_reason="length"),
        _completion(""),
        httpx.Response(503, json={"error": "busy"}),
    ],
    ids=["answered-instead", "cut-off", "empty", "provider-down"],
)
async def test_a_write_up_that_fails_or_goes_astray_on_both_models_leaves_the_plain_transcript(app, provider, reply):
    _polish_on(provider)
    provider.replies = [_ok(RAMBLING), reply, reply]

    response = await _post(app)

    assert response.json()["polished"] is False
    assert response.json()["text"] == route.clean_transcript(RAMBLING)
    assert response.json()["error"] is None
    assert [json.loads(r.content)["model"] for r in provider.requests[1:]] == [
        polish.DEFAULT_POLISH_MODEL,
        "vendor/small",
    ]


@pytest.mark.asyncio
async def test_a_write_up_nobody_uses_is_booked_all_the_same(app, provider):
    _polish_on(provider)
    provider.replies = [_ok(RAMBLING), _completion(""), _completion("")]

    assert (await _post(app)).json()["polished"] is False

    [batch] = provider.booked
    assert batch["activity"] == "dictation"
    assert [event["costUsd"] for event in batch["events"]][1:] == [0.0001, 0.0001]


@pytest.mark.asyncio
async def test_the_small_model_steps_in_at_once_when_the_fast_one_fails(app, provider):
    _polish_on(provider)
    provider.replies = [_ok(RAMBLING), httpx.Response(503, json={"error": "busy"}), _completion(POLISHED)]

    response = await _post(app)

    assert response.json()["text"] == POLISHED
    small = json.loads(provider.requests[2].content)
    assert small["model"] == "vendor/small"
    assert small["provider"] == {"sort": "latency"}


@pytest.mark.asyncio
async def test_a_slow_fast_model_is_overtaken_by_the_small_one(monkeypatch):
    monkeypatch.setattr(polish, "HEDGE_AFTER_SECONDS", 0.05)
    started: list[float] = []

    async def fast():
        started.append(0)
        await asyncio.sleep(5)

    async def small():
        started.append(1)
        return polish.Polished(POLISHED, "vendor/small")

    result = await asyncio.wait_for(polish.first_polished([fast, small]), timeout=2)

    assert result is not None and result.model == "vendor/small"
    assert started == [0, 1]


@pytest.mark.asyncio
async def test_a_model_that_refuses_the_reasoning_setting_is_asked_again_without_it(app, provider):
    _polish_on(provider)
    refused = httpx.Response(400, json={"error": {"message": "reasoning is not supported"}})
    provider.replies = [_ok(RAMBLING), refused, _completion(POLISHED)]

    response = await _post(app)

    assert response.json()["text"] == POLISHED
    bodies = [json.loads(r.content) for r in provider.requests[1:]]
    assert [body["model"] for body in bodies] == [polish.DEFAULT_POLISH_MODEL] * 2
    assert "reasoning" in bodies[0] and "reasoning" not in bodies[1]


@pytest.mark.asyncio
async def test_a_few_words_are_not_worth_a_model_call(app, provider):
    _polish_on(provider)
    provider.replies = [_ok("Ja, passt.")]

    response = await _post(app)

    assert response.json()["text"] == "Ja, passt."
    assert len(provider.requests) == 1


def _settings(model: str = "yaml/model", source: str = "env", base_url: str = "https://openrouter.ai/api/v1"):
    return lambda _org: ResolvedCredential(api_key="k", base_url=base_url, model=model, source=source)


def test_the_write_up_runs_on_the_fast_model_then_the_organizations_small_model(monkeypatch):
    monkeypatch.delenv(polish.POLISH_MODEL_ENV, raising=False)
    monkeypatch.setattr(polish, "llm_settings", _settings())
    monkeypatch.setattr(polish, "_small_model_override", lambda org: "vendor/small" if org else None)

    assert [r.cred.model for r in polish.polish_routes("org_1")] == [polish.DEFAULT_POLISH_MODEL, "vendor/small"]
    assert [r.cred.model for r in polish.polish_routes(None)] == [polish.DEFAULT_POLISH_MODEL, "yaml/model"]
    monkeypatch.setenv(polish.POLISH_MODEL_ENV, "yaml/model")
    assert [r.cred.model for r in polish.polish_routes(None)] == ["yaml/model"]


def test_an_own_key_writes_up_on_its_own_model_only(monkeypatch):
    monkeypatch.setattr(polish, "_small_model_override", lambda _org: None)
    monkeypatch.setattr(polish, "llm_settings", _settings("own/model", source="byok"))
    assert [(r.cred.model, r.provider) for r in polish.polish_routes("org_1")] == [("own/model", {})]
    monkeypatch.setattr(polish, "llm_settings", _settings("gpt-4o-mini", base_url="https://api.openai.com/v1"))
    assert [r.cred.model for r in polish.polish_routes("org_1")] == ["gpt-4o-mini"]


@pytest.mark.asyncio
async def test_an_earlier_part_is_only_transcribed(app, provider):
    _polish_on(provider)
    provider.replies = [_ok(RAMBLING)]

    response = await _post(app, {"polish": False})

    assert response.json()["polished"] is False
    assert response.json()["transcript"] == route.clean_transcript(RAMBLING)
    assert len(provider.requests) == 1


@pytest.mark.asyncio
async def test_the_last_part_writes_up_the_whole_dictation_with_the_text_before(app, provider):
    _polish_on(provider)
    provider.replies = [_ok("und drittens die Breite"), _completion(POLISHED)]

    response = await _post(
        app, {"previous": "Erstens die Fluchtwege, zweitens die Brandabschnitte", "context": "Kurze Frage:"}
    )

    assert response.json()["text"] == POLISHED
    assert response.json()["transcript"] == "und drittens die Breite"
    user = json.loads(provider.requests[1].content)["messages"][1]["content"]
    assert "<before>\nKurze Frage:\n</before>" in user
    assert "<transcript>\nErstens die Fluchtwege, zweitens die Brandabschnitte und drittens die Breite" in user


def test_a_long_recording_gets_a_longer_provider_timeout():
    assert route.attempt_timeout(None) == 25.0
    assert route.attempt_timeout(300_000) == 85.0
    assert route.attempt_timeout(900_000) == 120.0


def test_a_ten_minute_recording_fits_the_request():
    from agent_host.models.writing_requests import DictationRequest

    DictationRequest(audio_base64="AAAA", format="webm", duration_ms=600_000)


@pytest.mark.asyncio
async def test_a_slow_write_up_gives_way_to_the_plain_transcript(app, provider, monkeypatch):
    _polish_on(provider)
    monkeypatch.setattr(polish, "polish_timeout", lambda _text: 0.05)

    async def slow(*_args, **_kwargs):
        await asyncio.sleep(1)

    monkeypatch.setattr(polish, "_complete", slow)
    monkeypatch.setattr(polish, "HEDGE_AFTER_SECONDS", 0.01)
    provider.replies = [_ok(RAMBLING)]

    response = await _post(app)

    assert response.json()["polished"] is False
    assert response.json()["text"] == route.clean_transcript(RAMBLING)


@pytest.mark.asyncio
async def test_a_slow_primary_is_overtaken_by_the_fallback(monkeypatch):
    monkeypatch.delenv(route.MODEL_ENV, raising=False)
    monkeypatch.delenv(route.FALLBACK_MODEL_ENV, raising=False)
    monkeypatch.setattr(route, "hedge_after", lambda _ms: 0.05)
    started: list[str] = []

    async def attempt(_cred, model, *_args):
        started.append(model)
        await asyncio.sleep(5 if model == route.DEFAULT_MODEL else 0.01)
        return route.Transcription("Fallback.", model, None, None, None, None, 0, 0)

    monkeypatch.setattr(route, "_attempt", attempt)

    result = await asyncio.wait_for(route.transcribe(_credential(), AUDIO, "webm", "hint", 4000), timeout=2)

    assert result is not None and result.model == route.DEFAULT_FALLBACK_MODEL
    assert started == [route.DEFAULT_MODEL, route.DEFAULT_FALLBACK_MODEL]


@pytest.mark.asyncio
async def test_a_slow_primary_still_wins_when_the_fallback_fails(monkeypatch):
    monkeypatch.delenv(route.MODEL_ENV, raising=False)
    monkeypatch.delenv(route.FALLBACK_MODEL_ENV, raising=False)
    monkeypatch.setattr(route, "hedge_after", lambda _ms: 0.05)

    async def attempt(_cred, model, *_args):
        if model == route.DEFAULT_FALLBACK_MODEL:
            return None
        await asyncio.sleep(0.2)
        return route.Transcription("Primary.", model, None, None, None, None, 0, 0)

    monkeypatch.setattr(route, "_attempt", attempt)

    result = await route.transcribe(_credential(), AUDIO, "webm", "hint", 4000)

    assert result is not None and result.text == "Primary."
