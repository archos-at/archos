from __future__ import annotations

from pathlib import Path

import httpx
import pytest
from agent_testing.file_service import FILE_ID
from agent_testing.file_service import TOKEN
from agent_testing.file_service import StandIn
from agent_testing.file_service import stand_in_file_service
from fastapi import APIRouter
from fastapi import FastAPI
from fastapi.testclient import TestClient

from agent_host.mail import limits
from agent_host.mail.read import read_message
from agent_host.routes import mail as route

OFFICE = "org_01HZX"
MESSAGE = {"organization_id": OFFICE, "file_id": FILE_ID}
RAW = (Path(__file__).parent / "fixtures" / "outlook-reply-de.eml").read_bytes()


@pytest.fixture
def service(monkeypatch) -> StandIn:
    stand_in = stand_in_file_service(monkeypatch)
    monkeypatch.setenv("INTERNAL_API_TOKEN", TOKEN)
    stand_in.hold(data=RAW, media="message/rfc822", organisation=OFFICE)
    return stand_in


@pytest.fixture
def client(service, monkeypatch):
    async def read_in_process(raw):
        return read_message(raw)

    monkeypatch.setattr(route, "read_message_within", read_in_process)
    router = APIRouter()
    route.add_mail_routes(router)
    app = FastAPI()
    app.include_router(router)
    return TestClient(app)


def post(client: TestClient, body: dict, token: str | None = TOKEN) -> httpx.Response:
    headers = {"x-internal-token": token} if token else {}
    return client.post("/v1/mail/read", json=body, headers=headers)


def test_a_caller_without_the_token_is_refused_before_the_body_is_looked_at(client, service):
    assert post(client, {"file_ref": "http://169.254.169.254/"}, token=None).status_code == 403
    assert post(client, MESSAGE, token="wrong").status_code == 403
    assert service.asked == []


@pytest.mark.parametrize(
    ("body", "field"),
    [
        ({"file_ref": "http://seaweedfs:8333/grid-documents/raw.eml?X-Amz-Signature=abc"}, "organization_id"),
        ({**MESSAGE, "file_ref": "http://seaweedfs:8333/raw.eml"}, "file_ref"),
        ({**MESSAGE, "file_id": "../../v1/zip"}, "file_id"),
        ({**MESSAGE, "file_id": f"{FILE_ID}/pages"}, "file_id"),
        ({**MESSAGE, "organization_id": ""}, "organization_id"),
        ({**MESSAGE, "organization_id": "org one"}, "organization_id"),
        ({"file_id": FILE_ID}, "organization_id"),
    ],
    ids=["a URL alone", "a URL beside", "a path", "a longer path", "no office", "a spaced office", "office left out"],
)
def test_a_body_that_names_anything_but_an_office_and_a_file_is_refused_before_the_service_is_asked(
    client, service, body, field
):
    response = post(client, body)

    assert response.status_code == 422
    assert ["body", field] in [error["loc"] for error in response.json()["detail"]]
    assert service.asked == []


def test_the_message_is_read_from_the_file_service_as_the_office_that_owns_it(client, service):
    response = post(client, MESSAGE)

    assert response.status_code == 200
    (asked,) = service.asked
    assert (asked.route, asked.path, asked.query) == ("GET /v1/files/{id}/bytes", f"/v1/files/{FILE_ID}/bytes", {})
    assert asked.headers["x-internal-token"] == TOKEN
    assert asked.headers["x-organization-id"] == OFFICE
    assert service.off_contract == []


def test_the_read_comes_back_in_the_wire_shape(client):
    response = post(client, MESSAGE)

    assert response.status_code == 200
    body = response.json()
    assert body["reader_version"] == 1
    assert body["body_source"] == "plain"
    assert body["own_text"].startswith("Sehr geehrte Frau Berger,")
    assert body["quoted"][0]["header"].startswith("Von: Eva Berger")
    assert (body["unreadable"], body["unreadable_reasons"]) == (False, [])
    assert set(body) == {
        "reader_version",
        "body_source",
        "own_text",
        "own_text_truncated",
        "split",
        "signature_removed",
        "quoted",
        "quoted_truncated",
        "calendar",
        "calendar_truncated",
        "encrypted",
        "unreadable_reasons",
        "unreadable",
    }


def test_a_message_of_another_office_is_not_read(client, service):
    response = post(client, {**MESSAGE, "organization_id": "org_other"})

    assert response.status_code == 502
    assert [asked.headers["x-organization-id"] for asked in service.asked] == ["org_other"]


@pytest.mark.parametrize(
    "arrange",
    [
        lambda service, monkeypatch: setattr(service, "down", True),
        lambda service, monkeypatch: service.files.clear(),
        lambda service, monkeypatch: monkeypatch.setenv("FILES_URL", "http://127.0.0.1:9"),
        lambda service, monkeypatch: monkeypatch.delenv("FILES_URL"),
    ],
    ids=["service down", "no such file", "nothing listening", "no FILES_URL"],
)
def test_a_service_that_gives_no_message_is_a_502_the_job_retries(client, service, monkeypatch, arrange):
    arrange(service, monkeypatch)

    response = post(client, MESSAGE)

    assert response.status_code == 502
    assert FILE_ID not in response.text


@pytest.mark.parametrize("states_no_length", [False, True], ids=["by its stated length", "by what arrives"])
def test_a_message_past_the_cap_is_unreadable_not_an_error(client, service, monkeypatch, states_no_length):
    monkeypatch.setattr(limits, "MAX_MESSAGE_BYTES", 10)
    service.hold(data=b"x" * 11, organisation=OFFICE, states_no_length=states_no_length)

    response = post(client, MESSAGE)

    assert response.status_code == 200
    assert response.json()["unreadable_reasons"] == ["message_too_large"]
