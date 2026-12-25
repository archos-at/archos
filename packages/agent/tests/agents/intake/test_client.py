from __future__ import annotations

import json

import pytest
from agent_testing.intake import HEADER
from agent_testing.intake import JOB
from agent_testing.intake import PROJECT
from agent_testing.intake import SIGNATURE
from agent_testing.intake import TOKEN
from agent_testing.intake import validator

from agent.agents.intake import client

REQUEST = "InternalIntakeRequest"
DOOR_PATH = "/api/mcp"

VALUE = {
    "key": "storeys_above_ground@bldg1",
    "value": 3,
    "evidence": {"fileName": "Baubeschreibung.pdf", "page": 3, "quote": "drei oberirdische Geschoße"},
}


class TestTheWireContract:
    @pytest.mark.parametrize(
        "name",
        [REQUEST, "InternalIntakeProgressResponse", "InternalIntakeFinishResponse"],
    )
    def test_the_fixture_is_where_the_contract_lives(self, intake_schema, name):
        assert name in intake_schema["$defs"]

    @pytest.mark.parametrize(
        "body",
        [
            client.finish_request(JOB, "Drei Dokumente gelesen.", ["Baubeschreibung.pdf"], "a" * 32),
            client.finish_request(JOB, "", [], None),
            client.progress_request(JOB, ["Baubeschreibung.pdf", "", "Einreichplan.pdf"]),
            client.progress_request(JOB, [f"Datei {n}.pdf" for n in range(600)]),
        ],
        ids=["finish", "finish-empty", "progress", "progress-bounded"],
    )
    def test_every_body_the_client_builds_is_one_the_route_accepts(self, intake_schema, body):
        errors = sorted(validator(intake_schema, REQUEST).iter_errors(body), key=str)
        assert not errors, [error.message for error in errors]

    def test_a_finish_is_bounded_to_the_contract(self, intake_schema):
        body = client.finish_request(JOB, "x" * 5000, [f"Datei {n}.pdf" for n in range(600)], None)
        assert len(body["summary"]) == client.MAX_SUMMARY_CHARS
        assert len(body["documentsRead"]) == client.MAX_DOCUMENTS_READ
        assert not list(validator(intake_schema, REQUEST).iter_errors(body))


class TestEchoNeverSign:
    async def test_the_envelope_goes_out_unchanged_beside_the_service_token(self, signed_run, route):
        fake = route()
        reply = await client.call_intake("progress", client.progress_request(JOB, ["Baubeschreibung.pdf"]))

        assert reply.ok
        (request,) = fake.requests
        assert request.full_url == "http://bff.test/api/internal/project-intake"
        assert request.get_header("X-internal-token") == TOKEN
        assert request.get_header("X-request-context") == HEADER
        assert request.get_header("X-request-context-sig") == SIGNATURE

    async def test_a_run_without_an_envelope_sends_nothing_and_says_so(self, unsigned_run, route):
        fake = route()
        reply = await client.call_intake("progress", client.progress_request(JOB, []))

        assert not reply.ok and reply.reason == "no_envelope"
        assert "no signed identity" in reply.refusal
        assert fake.requests == []


class TestTheReadingOperations:
    async def test_needs_goes_through_the_door_as_the_run_calls_it(self, signed_run, project, route):
        fake = route()
        reply = await client.call_needs(JOB)

        assert reply.ok and reply.body["mode"] == "active"
        (request,) = fake.requests
        assert request.full_url == "http://bff.test" + DOOR_PATH
        message = json.loads(request.data)
        assert message["params"]["name"] == "call-operation"
        assert message["params"]["arguments"] == {
            "name": "project-get",
            "input": {"view": "intake-needs", "projectId": PROJECT, "jobId": JOB},
        }
        assert request.get_header("X-request-context") == HEADER
        assert request.get_header("X-request-context-sig") == SIGNATURE

    async def test_record_and_withdraw_send_the_run_job_in_the_body(self, signed_run, project, route):
        fake = route(
            record={"results": [{"key": VALUE["key"], "outcome": "suggested"}], "opened": []},
            withdraw={"results": []},
        )
        recorded = await client.call_record(JOB, [VALUE])
        withdrawn = await client.call_withdraw(JOB, ["project_phase"])

        assert recorded.ok and withdrawn.ok
        record, withdraw = (json.loads(request.data)["params"]["arguments"] for request in fake.requests)
        assert record["name"] == "project-intake-change"
        assert record["input"] == {
            "act": "reading-record",
            "projectId": PROJECT,
            "jobId": JOB,
            "values": [VALUE],
        }
        assert withdraw["name"] == "project-intake-change"
        assert withdraw["input"] == {
            "act": "reading-withdraw",
            "projectId": PROJECT,
            "jobId": JOB,
            "keys": ["project_phase"],
        }

    async def test_record_never_sends_more_values_than_the_operation_takes(self, signed_run, project, route):
        fake = route()
        await client.call_record(JOB, [VALUE] * 25)
        (request,) = fake.requests
        sent = json.loads(request.data)["params"]["arguments"]["input"]["values"]
        assert len(sent) == client.MAX_RECORD_VALUES

    async def test_a_stale_reading_from_the_door_is_a_409_with_its_reason(self, signed_run, project, route):
        route(needs=409)
        reply = await client.call_needs(JOB)
        assert not reply.ok and reply.stale and reply.status == 409 and reply.reason == "stale-reading"
        assert "finish_intake" in reply.refusal

    async def test_a_run_outside_a_project_is_refused_before_any_call(self, signed_run, route, monkeypatch):
        monkeypatch.setattr(client.project_context, "get_project_id_from_context", lambda: None)
        fake = route()
        reply = await client.call_needs(JOB)
        assert not reply.ok and reply.reason == "no-project"
        assert fake.requests == []


class TestRefusalsAreText:
    async def test_a_stale_reading_is_named(self, signed_run, route):
        route(progress=409)
        reply = await client.call_intake("progress", client.progress_request(JOB, []))
        assert not reply.ok and reply.stale and reply.reason == "stale-reading"
        assert "finish_intake" in reply.refusal

    async def test_an_unreachable_route_never_raises(self, signed_run, route):
        route(progress=OSError("connection refused"))
        reply = await client.call_intake("progress", client.progress_request(JOB, []))
        assert not reply.ok and not reply.stale
        assert "not reachable" in reply.refusal

    async def test_an_unreachable_door_never_raises(self, signed_run, project, route):
        route(needs=OSError("connection refused"))
        reply = await client.call_needs(JOB)
        assert not reply.ok and not reply.stale
        assert "not reachable" in reply.refusal
