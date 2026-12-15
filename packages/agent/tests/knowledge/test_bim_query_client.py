from __future__ import annotations

import io
import json
import urllib.error
from typing import Any

import pytest

from agent.common import bff_http
from agent.knowledge import bim_query
from agent.knowledge.bim_query import BimQueryRejectedError
from agent.knowledge.bim_query import BimQueryUnavailableError
from agent.knowledge.bim_query import run_bim_query

ENVELOPE = bff_http.SignedEnvelope(header="envelope-header", signature="envelope-sig")


def http_error(status: int, body: Any) -> urllib.error.HTTPError:
    payload = json.dumps(body).encode("utf-8") if body is not None else b"not json"
    return urllib.error.HTTPError(
        "http://frontend:3000/api/internal/bim/query",
        status,
        "Bad Request",
        {},  # type: ignore[arg-type]
        io.BytesIO(payload),
    )


def rejection_message(error: urllib.error.HTTPError) -> str:
    refusal = bff_http.BffRefusedError("refused", status=error.code, body=bff_http._error_envelope(error))
    return bim_query._rejection_message(refusal)


class TestTheMessageAnAgentSeesWhenAQueryIsRefused:
    def test_reads_the_key_the_envelope_actually_carries(self):
        error = http_error(400, {"error": "gt/gte/lt/lte need a numeric value", "code": "BAD_REQUEST"})
        assert rejection_message(error) == "gt/gte/lt/lte need a numeric value"

    def test_names_the_key_the_schema_did_not_recognise(self):
        error = http_error(
            400,
            {
                "error": "Invalid request body",
                "code": "BAD_REQUEST",
                "details": [
                    {
                        "code": "unrecognized_keys",
                        "path": ["query", "filter"],
                        "message": "Unrecognized key(s) in object: 'storey'",
                    }
                ],
            },
        )
        message = rejection_message(error)
        assert "Invalid request body" in message
        assert "query.filter" in message
        assert "'storey'" in message

    def test_carries_at_most_three_issues_and_stays_short(self):
        error = http_error(
            400,
            {
                "error": "Invalid request body",
                "details": [{"path": ["query", f"f{index}"], "message": "Required"} for index in range(20)],
            },
        )
        message = rejection_message(error)
        assert message.count("Required") == 3
        assert len(message) <= 350

    def test_never_repeats_a_value_the_caller_sent(self):
        error = http_error(
            400,
            {
                "error": "Invalid request body",
                "details": [
                    {
                        "code": "invalid_type",
                        "path": ["query", "filter", "properties", 0, "value"],
                        "message": "Expected number, received string",
                        "received": "Brandabschnitt Nord — Bauteil 4711",
                        "input": "Brandabschnitt Nord — Bauteil 4711",
                    }
                ],
            },
        )
        assert "Brandabschnitt" not in rejection_message(error)

    def test_falls_back_to_the_status_when_the_body_says_nothing(self):
        assert rejection_message(http_error(422, {})) == "the query was refused (422)"
        assert rejection_message(http_error(400, None)) == "the query was refused (400)"


class TestWhichErrorTheCallerGets:
    @pytest.fixture(autouse=True)
    def _token(self, monkeypatch):
        monkeypatch.setenv("INTERNAL_API_TOKEN", "test-token")

    def _raise(self, monkeypatch, error: Exception) -> None:
        def opener(_request, timeout=None):  # noqa: ANN001, ARG001
            raise error

        monkeypatch.setattr("agent.common.bff_http._opener", type("O", (), {"open": staticmethod(opener)})())

    def test_a_correctable_400_is_a_rejection(self, monkeypatch):
        self._raise(monkeypatch, http_error(400, {"error": 'groupBy "property" needs groupProperty {set, name}'}))
        with pytest.raises(BimQueryRejectedError) as caught:
            run_bim_query(organization_id="org", project_id="p", query={"op": "aggregate"}, envelope=ENVELOPE)
        assert "groupProperty" in str(caught.value)

    @pytest.mark.parametrize("status", [401, 403, 429, 500, 503])
    def test_everything_else_is_unavailable(self, monkeypatch, status):
        self._raise(monkeypatch, http_error(status, {"error": "nope"}))
        with pytest.raises(BimQueryUnavailableError):
            run_bim_query(organization_id="org", project_id="p", query={"op": "overview"}, envelope=ENVELOPE)

    def test_a_missing_service_token_never_reaches_the_network(self, monkeypatch):
        monkeypatch.delenv("INTERNAL_API_TOKEN", raising=False)
        with pytest.raises(BimQueryUnavailableError):
            run_bim_query(organization_id="org", project_id="p", query={"op": "overview"}, envelope=ENVELOPE)


class TestTheQueryActsForThePerson:
    def test_it_forwards_the_signed_request_context(self, monkeypatch):
        monkeypatch.setenv("INTERNAL_API_TOKEN", "test-token")
        sent: dict[str, Any] = {}

        class _Response:
            def read(self):
                return b'{"resolved": true}'

            def __enter__(self):
                return self

            def __exit__(self, *_):
                return False

        def opener(request, timeout=None):  # noqa: ANN001, ARG001
            sent["headers"] = request.headers
            return _Response()

        monkeypatch.setattr("agent.common.bff_http._opener", type("O", (), {"open": staticmethod(opener)})())

        run_bim_query(organization_id="org", project_id="p", query={"op": "overview"}, envelope=ENVELOPE)

        assert sent["headers"]["X-request-context"] == "envelope-header"
        assert sent["headers"]["X-request-context-sig"] == "envelope-sig"
