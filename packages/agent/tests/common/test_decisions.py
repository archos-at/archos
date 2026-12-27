from __future__ import annotations

import asyncio
import json
import re
import time
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch

import httpx
import pytest

from agent.common import decisions
from agent.common.decisions import Decision
from agent.common.decisions import choice
from agent.common.decisions import decide
from agent.common.decisions import decide_many
from agent.common.decisions import noul
from agent.common.decisions import score
from agent.common.licensed_text import LICENSED
from agent.common.licensed_text import LicenceTerms
from agent.common.licensed_text import licensed_document_scope
from agent.common.llm_credentials import OrgCredentialUnavailable
from agent.common.llm_credentials import OrgKeys
from agent.common.llm_credentials import PlatformKey
from agent.common.wire_steps import StatusStep

_REPO_ROOT = Path(__file__).resolve().parents[4]


def _bff_cost_sources() -> set[str]:
    schema = (_REPO_ROOT / "apps/workspace/bff/db/schema/budgets.ts").read_text()
    declared = re.search(r"export const COST_SOURCES = \[([^\]]*)\]", schema)
    assert declared is not None
    return set(re.findall(r"'([a-z_]+)'", declared.group(1)))


ANSWERS = {
    "needs_evidence": {"type": "noul", "noul": 0.93},
    "corpus": {
        "type": "choice",
        "choice": "baurecht",
        "confidence": 0.8,
        "probabilities": {"baurecht": 0.8, "projekt": 0.2},
    },
    "urgency": {"type": "score", "score": 1.4, "probabilities": {"0": 0.1, "1": 0.4, "2": 0.5}, "legend": {}},
}
QUESTIONS = {
    "needs_evidence": noul("Does it need evidence?", true="yes", false="no"),
    "corpus": choice("Which corpus?", {"baurecht": "law", "projekt": "project files"}),
    "urgency": score("How urgent?", ["low", "mid", "high"]),
}


_RESOLVE_ENDPOINT = decisions._resolve_endpoint_blocking
_ENDPOINT = decisions._Endpoint(url="https://openrouter.ai/api/alpha/decisions", api_key="k", model="typesafe/jev-1.13")


def _transport(handler):
    return httpx.MockTransport(handler)


def _ok(request: httpx.Request) -> httpx.Response:
    return httpx.Response(
        200,
        json={
            "id": "gen-dec-1",
            "model": "typesafe/jev-1.13-20260917",
            "answers": ANSWERS,
            "usage": {"input_tokens": 476, "output_tokens": 70, "cost": 0.00002},
        },
    )


@pytest.fixture(autouse=True)
def _endpoint_available(monkeypatch):
    decisions.reset_breaker()
    monkeypatch.delenv(decisions.ENABLED_ENV, raising=False)
    monkeypatch.delenv(decisions.URL_ENV, raising=False)
    with patch.object(
        decisions,
        "_resolve_endpoint_blocking",
        return_value=(
            decisions._Endpoint(
                url="https://openrouter.ai/api/alpha/decisions", api_key="k", model="typesafe/jev-1.13"
            ),
            None,
        ),
    ):
        yield
    decisions.reset_breaker()


@pytest.fixture
def records():
    with patch.object(decisions, "_record") as record:
        yield record


class TestTheRecord:
    def test_a_decision_is_one_technical_step_of_flat_numbers(self, emitted):
        decisions.record_skipped("turn", "no_key", "because")
        assert emitted.steps == [
            StatusStep(
                id="status:decision:turn",
                slot="decision:turn",
                channel="technical",
                detail={"skipped": "no_key", "detail": "because"},
            )
        ]


class TestTheWire:
    async def test_the_request_is_the_documented_body_and_the_answers_are_typed(self, records):
        seen: list[httpx.Request] = []

        def handler(request: httpx.Request) -> httpx.Response:
            seen.append(request)
            return _ok(request)

        decision = await decide({"message": "Wie hoch?"}, QUESTIONS, slot="turn", transport=_transport(handler))

        assert decision is not None
        body = json.loads(seen[0].content)
        assert body["model"] == "typesafe/jev-1.13"
        assert body["state"] == {"message": "Wie hoch?"}
        assert body["questions"]["needs_evidence"] == {
            "type": "noul",
            "instructions": "Does it need evidence?",
            "criteria": {"true": "yes", "false": "no"},
        }
        assert seen[0].headers["authorization"] == "Bearer k"
        assert body["provider"]["zdr"] is True
        assert body["provider"]["data_collection"] == "deny"
        assert decision.noul("needs_evidence") == 0.93
        assert decision.choice("corpus") == ("baurecht", {"baurecht": 0.8, "projekt": 0.2})
        assert decision.score("urgency") == 1.4
        assert decision.input_tokens == 476 and decision.cost_usd == 0.00002
        slot, values = records.call_args.args
        assert slot == "turn" and values["needs_evidence"] == 0.93
        assert (values["corpus"], values["corpus.p"]) == ("baurecht", 0.8)

    async def test_a_state_that_shows_images_goes_to_the_image_model_with_its_header(self, records, monkeypatch):
        monkeypatch.delenv(decisions.IMAGE_MODEL_ENV, raising=False)
        seen: list[httpx.Request] = []

        def handler(request: httpx.Request) -> httpx.Response:
            seen.append(request)
            return _ok(request)

        state = [decisions.text_part("Older first"), decisions.image_part(b"png")]
        await decide(state, QUESTIONS, slot="look", transport=_transport(handler))
        await decide({"message": "words"}, QUESTIONS, slot="read", transport=_transport(handler))

        looked, read = (json.loads(request.content) for request in seen)
        assert looked["model"] == decisions.DEFAULT_IMAGE_MODEL
        assert looked["state"][1]["image_url"]["url"] == "data:image/png;base64,cG5n"
        assert seen[0].headers["typesafe-danger-zone-images"] == "true"
        assert read["model"] == "typesafe/jev-1.13"
        assert "typesafe-danger-zone-images" not in seen[1].headers

    async def test_an_unanswered_question_is_none_not_a_guess(self):
        decision = await decide("s", QUESTIONS, slot="t", transport=_transport(_ok))
        assert decision is not None
        assert decision.noul("missing") is None
        assert decision.choice("missing") == (None, {})

    def test_a_probability_is_clamped_and_a_bool_is_refused(self):
        decision = Decision(answers={"a": {"type": "noul", "noul": 1.7}, "b": {"type": "noul", "noul": True}})
        assert decision.noul("a") == 1.0 and decision.noul("b") is None

    def test_a_box_is_four_shares_of_the_image_and_a_malformed_one_is_none(self):
        decision = Decision(
            answers={
                "title_block": {
                    "type": "box",
                    "box": {"left": 0.74, "top": 0.7, "right": 0.96, "bottom": 1.2},
                    "confidence": 0.91,
                },
                "inverted": {"type": "box", "box": {"left": 0.5, "top": 0.1, "right": 0.4, "bottom": 0.2}},
                "partial": {"type": "box", "box": {"left": 0.5, "top": 0.1}},
            }
        )

        assert decision.box("title_block") == ((0.74, 0.7, 0.96, 1.0), 0.91)
        assert decision.box("inverted") is None and decision.box("partial") is None and decision.box("x") is None
        assert decision.summary()["title_block"] == "0.740,0.700,0.960,1.000"
        assert decision.summary()["title_block.p"] == 0.91
        assert decisions.box("Where is the title block?") == {
            "type": "box",
            "instructions": "Where is the title block?",
        }

    def test_the_question_builders_refuse_what_the_endpoint_would(self):
        with pytest.raises(ValueError):
            choice("x", {})
        with pytest.raises(ValueError):
            score("x", ["only one"])


class TestFailOpen:
    async def test_a_5xx_is_none_and_recorded(self, records):
        decision = await decide("s", QUESTIONS, slot="t", transport=_transport(lambda r: httpx.Response(503)))
        assert decision is None
        assert records.call_args.args[1] == {"skipped": "error", "detail": "http_503"}

    async def test_a_timeout_is_none(self, records):
        def handler(request):
            raise httpx.ReadTimeout("slow", request=request)

        assert await decide("s", QUESTIONS, slot="t", transport=_transport(handler)) is None
        assert records.call_args.args[1]["skipped"] == "timeout"

    async def test_garbage_is_none(self, records):
        assert (
            await decide("s", QUESTIONS, slot="t", transport=_transport(lambda r: httpx.Response(200, json={"x": 1})))
            is None
        )
        assert records.call_args.args[1]["skipped"] == "error"

    async def test_disabled_skips_without_a_request(self, records, monkeypatch):
        monkeypatch.setenv(decisions.ENABLED_ENV, "false")
        called = []
        assert await decide("s", QUESTIONS, slot="t", transport=_transport(lambda r: called.append(r))) is None
        assert not called
        assert records.call_args.args[1] == {"skipped": "disabled"}

    async def test_a_byok_key_on_another_host_skips(self):
        with patch("agent.common.credential_resolution.resolve_llm_credential") as resolve:
            resolve.return_value.api_key = "k"
            resolve.return_value.base_url = "https://api.openai.com/v1"
            resolve.return_value.source = "byok"
            endpoint, skipped = _RESOLVE_ENDPOINT("org-1")
        assert endpoint is None and skipped == "byok_host"

    async def test_a_caller_without_an_organization_resolves_under_the_requests_one(self):
        with (
            patch("agent.project_context.get_organization_id_from_context", return_value="org-ctx"),
            patch.object(decisions, "_resolve_endpoint_blocking", return_value=(_ENDPOINT, None)) as resolve,
        ):
            await decisions._endpoint(None)
            await decisions._endpoint("org-given")
        assert [c.args[0] for c in resolve.call_args_list] == ["org-ctx", "org-given"]

    async def test_a_zdr_organization_is_decided_for_not_skipped(self, records):
        seen: list[httpx.Request] = []

        def handler(request: httpx.Request) -> httpx.Response:
            seen.append(request)
            return _ok(request)

        with patch("agent.common.model_overrides.resolve_org_zdr_only", return_value=True):
            decision = await decide("s", QUESTIONS, slot="t", transport=_transport(handler))
        assert decision is not None
        assert json.loads(seen[0].content)["provider"]["zdr"] is True

    def test_decide_blocking_runs_from_sync_code_and_inside_a_loop(self, records):
        with patch.object(httpx, "AsyncHTTPTransport", side_effect=lambda: _transport(_ok)):
            assert decisions.decide_blocking("s", QUESTIONS, slot="t").noul("needs_evidence") == 0.93

            async def inside():
                return decisions.decide_blocking("s", QUESTIONS, slot="t")

            import asyncio

            assert asyncio.run(inside()).noul("needs_evidence") == 0.93

    async def test_the_breaker_opens_after_repeated_server_failures(self, records):
        transport = _transport(lambda r: httpx.Response(503))
        for _ in range(decisions._BREAKER_THRESHOLD):
            await decide("s", QUESTIONS, slot="t", transport=transport)
        called = []
        assert await decide("s", QUESTIONS, slot="t", transport=_transport(lambda r: called.append(r))) is None
        assert not called
        assert records.call_args.args[1] == {"skipped": "breaker"}

    async def test_an_offices_failing_key_opens_only_that_offices_breaker(self, records):
        spent = decisions._Endpoint(
            url="https://openrouter.ai/api/alpha/decisions", api_key="k", model="m", own_key_of="org_1"
        )
        with patch.object(decisions, "_resolve_endpoint_blocking", return_value=(spent, None)):
            for _ in range(decisions._BREAKER_THRESHOLD):
                await decide("s", QUESTIONS, slot="t", transport=_transport(lambda r: httpx.Response(503)))
            assert await decide("s", QUESTIONS, slot="t", transport=_transport(_ok)) is None
            assert records.call_args.args[1] == {"skipped": "breaker"}
        assert await decide("s", QUESTIONS, slot="t", transport=_transport(_ok)) is not None

    def test_an_office_key_is_counted_per_office_and_is_not_byok(self, monkeypatch):
        keys = OrgKeys(platform=PlatformKey(api_key="sk-office"))
        with patch("agent.common.llm_credentials.resolve_org_keys", return_value=keys):
            endpoint, _ = _RESOLVE_ENDPOINT("org_1")
        assert (endpoint.api_key, endpoint.own_key_of, endpoint.byok) == ("sk-office", "org_1", False)

    def test_an_unreadable_office_key_skips_instead_of_using_the_shared_one(self, monkeypatch):
        monkeypatch.setenv("OPENROUTER_API_KEY", "sk-shared")
        down = OrgCredentialUnavailable("down")
        with patch("agent.common.llm_credentials.resolve_org_keys", side_effect=down):
            assert _RESOLVE_ENDPOINT("org_1") == (None, "credential_unavailable")

    async def test_licensed_text_held_back_from_another_host_never_opens_the_breaker(self, records):
        elsewhere = decisions._Endpoint(url="https://elsewhere.example/decisions", api_key="k", model="m")
        called: list = []
        with (
            patch.object(decisions, "_resolve_endpoint_blocking", return_value=(elsewhere, None)),
            licensed_document_scope(LicenceTerms(licence_class=LICENSED, ai_processing=True)),
        ):
            for _ in range(decisions._BREAKER_THRESHOLD):
                await decide("s", QUESTIONS, slot="t", transport=_transport(lambda r: called.append(r)))
        assert called == [] and not decisions._breaker_open()

    async def test_a_4xx_is_ours_and_never_opens_the_breaker(self):
        transport = _transport(lambda r: httpx.Response(422))
        for _ in range(decisions._BREAKER_THRESHOLD + 1):
            await decide("s", QUESTIONS, slot="t", transport=transport)
        assert not decisions._breaker_open()

    async def test_a_hint_that_fails_does_not_switch_the_model_off_for_the_rest(self):
        failing = _transport(lambda r: httpx.Response(503))
        for _ in range(decisions._BREAKER_THRESHOLD + 1):
            await decide("s", QUESTIONS, slot="t", transport=failing, may_open_breaker=False)
        assert not decisions._breaker_open()


class TestManyStates:
    async def test_each_state_gets_its_own_decision_in_order(self, records):
        def handler(request: httpx.Request) -> httpx.Response:
            state = json.loads(request.content)["state"]
            if state["passage"] == "bad":
                return httpx.Response(500)
            return httpx.Response(
                200, json={"answers": {"hit": {"type": "noul", "noul": 0.1 * len(state["passage"])}}, "usage": {}}
            )

        decided = await decide_many(
            [{"passage": "aaa"}, {"passage": "bad"}, {"passage": "a"}],
            {"hit": noul("hit?", true="y", false="n")},
            slot="rerank",
            transport=_transport(handler),
        )
        assert [d.noul("hit") if d else None for d in decided] == [pytest.approx(0.3), None, pytest.approx(0.1)]
        values = records.call_args.args[1]
        assert values["count"] == 3 and values["decided"] == 2 and values["skipped"] == "error"

    async def test_one_transport_serves_every_call_of_a_batch(self, records):
        transport = _ClosingTransport(_ok)
        decided = await decide_many(["a", "b", "c", "d"], QUESTIONS, slot="fingerprint_verify", transport=transport)
        assert all(decision is not None for decision in decided)
        assert transport.requests == 4
        assert not decisions._breaker_open()

    def test_decide_many_blocking_decides_every_state(self, records):
        transports: list[_ClosingTransport] = []

        def build() -> _ClosingTransport:
            transports.append(_ClosingTransport(_ok))
            return transports[-1]

        with patch.object(httpx, "AsyncHTTPTransport", side_effect=build):
            decided = decisions.decide_many_blocking(["a", "b", "c"], QUESTIONS, slot="fingerprint_verify")
        assert [decision is not None for decision in decided] == [True, True, True]
        assert all(transport.closed for transport in transports)


class _ClosingTransport(httpx.AsyncBaseTransport):
    def __init__(self, handler) -> None:
        self._inner = httpx.MockTransport(handler)
        self.closed = False
        self.requests = 0

    async def handle_async_request(self, request: httpx.Request) -> httpx.Response:
        import asyncio

        await asyncio.sleep(0)  # in flight together, as concurrent calls are
        if self.closed:
            raise httpx.ReadError("the transport was closed", request=request)
        self.requests += 1
        return await self._inner.handle_async_request(request)

    async def aclose(self) -> None:
        self.closed = True


class TestTheCostIsOnTheLedger:
    async def test_a_decision_records_a_usage_event(self):
        with patch("agent.common.cost_tracking.record_usage_event") as record:
            await decide("s", QUESTIONS, slot="t", transport=_transport(_ok))
        record.assert_called_once()
        kwargs = record.call_args.kwargs
        assert kwargs["role"] == "decision" and kwargs["prompt_tokens"] == 476
        assert kwargs["cost_source"] == "usage_field"
        assert kwargs["cost_source"] in _bff_cost_sources()


class TestLangfuseSeesEveryDecision:
    @pytest.fixture
    def spans(self, monkeypatch):
        seen: list[tuple[str, dict, dict]] = []
        monkeypatch.setattr(
            "agent.observability.decision_trace.emit_decision_span",
            lambda slot, body_in, body_out: seen.append((slot, body_in, body_out)),
        )
        return seen

    async def test_a_decision_is_one_observation_with_answers_usage_and_no_state(self, spans):
        await decide({"message": "Wie haben wir die Traufe gelöst?"}, QUESTIONS, slot="turn", transport=_transport(_ok))

        [(slot, body_in, body_out)] = spans
        assert slot == "turn"
        assert body_in == {"questions": ["needs_evidence", "corpus", "urgency"], "states": 1}
        assert body_out["answers"][0]["needs_evidence"] == 0.93
        assert body_out["model"] == "typesafe/jev-1.13-20260917"
        assert body_out["usage"] == {
            "prompt_tokens": 476,
            "completion_tokens": 70,
            "total_tokens": 546,
            "cost": 0.00002,
        }
        assert "Traufe" not in json.dumps([body_in, body_out], ensure_ascii=False)

    async def test_a_batch_is_one_observation_summed_over_its_states(self, spans):
        await decide_many(["a", "b"], QUESTIONS, slot="reference_fit", transport=_transport(_ok))

        [(slot, body_in, body_out)] = spans
        assert slot == "reference_fit" and body_in["states"] == 2 and body_out["decided"] == 2
        assert body_out["usage"]["prompt_tokens"] == 952 and body_out["usage"]["cost"] == pytest.approx(0.00004)

    async def test_a_failed_batch_names_the_cause_its_endpoint_gave(self, spans):
        await decide_many(["a", "b"], QUESTIONS, slot="count:look", transport=_transport(lambda r: httpx.Response(400)))

        [(_, _, body_out)] = spans
        assert body_out["decided"] == 0 and body_out["skipped"] == "error" and body_out["detail"] == "http_400"

    async def test_a_refusal_carries_the_reason_the_endpoint_gave(self, spans):
        refused = httpx.Response(400, json={"error": {"message": "Image   too small\nfor this model"}})
        await decide_many(["a"], QUESTIONS, slot="count:look", transport=_transport(lambda r: refused))

        [(_, _, body_out)] = spans
        assert body_out["detail"] == "http_400: Image too small for this model"


class TestADeadline:
    async def test_a_call_still_running_at_the_deadline_is_cut_and_its_state_left_undecided(self, records, monkeypatch):
        clock = SimpleNamespace(now=100.0)
        monkeypatch.setattr(decisions, "time", SimpleNamespace(monotonic=lambda: clock.now))
        both_asked = asyncio.Barrier(2)
        asked: list[str] = []

        async def handler(request: httpx.Request) -> httpx.Response:
            asked.append("one")
            if len(asked) > 2:
                await asyncio.Event().wait()
            await both_asked.wait()
            clock.now = 159.95
            return _ok(request)

        decided = await decide_many(
            ["a", "b", "c", "d"],
            QUESTIONS,
            slot="count:look",
            concurrency=2,
            transport=_transport(handler),
            timeout=120.0,
            deadline=160.0,
        )

        assert [decision is not None for decision in decided] == [True, True, False, False]
        assert len(asked) == 4
        assert records.call_args.args[1]["skipped"] == decisions.SKIPPED_DEADLINE

    async def test_a_deadline_already_past_asks_nothing(self, records):
        asked: list[str] = []

        def handler(request: httpx.Request) -> httpx.Response:
            asked.append("one")
            return _ok(request)

        decided = await decide_many(
            ["a", "b"], QUESTIONS, slot="count:look", transport=_transport(handler), deadline=time.monotonic() - 1
        )

        assert decided == [None, None] and asked == []
