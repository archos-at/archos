from __future__ import annotations

import json
from pathlib import Path

import httpx
import pytest

from agent.common import file_service
from agent.common import files_contract
from agent.common import files_grant

SERVICE = "http://files.test:8097"
TOKEN = "an-internal-token-of-this-test"
FIXTURE = Path(__file__).parents[4] / "apps/workspace/tests/fixtures/files-changed.json"
DOCUMENT = json.loads(FIXTURE.read_text())["documents"][0]
DECLARED = files_contract.Declared(
    file=DOCUMENT["file"],
    scope=DOCUMENT["scope"],
    name=DOCUMENT["name"],
    folder=DOCUMENT["folder"],
    wanted="searchable",
    round=DOCUMENT["round"],
    reading=files_contract.Reading(
        priority="bulk",
        facts=files_contract.Facts(doc_class="law", country="AT"),
        screening=files_contract.ScreeningOff(check="off"),
    ),
)


@pytest.fixture
def service(monkeypatch):
    monkeypatch.setenv("FILES_URL", f"{SERVICE}/")
    monkeypatch.setenv("INTERNAL_API_TOKEN", TOKEN)
    monkeypatch.setenv("FILES_TOKEN", TOKEN)
    monkeypatch.setattr(files_grant, "granted", lambda organization_id: None)
    requests: list[httpx.Request] = []
    answers: list[httpx.Response] = []

    def answer(_transport, request: httpx.Request) -> httpx.Response:
        request.read()
        requests.append(request)
        return answers.pop(0)

    monkeypatch.setattr(httpx.HTTPTransport, "handle_request", answer)
    return requests, answers


def test_a_file_is_put_under_its_id_and_home_with_its_media_type_as_the_named_organisation(service):
    requests, answers = service
    stored = {
        "id": "f-1",
        "home": "base_corpus",
        "media": "application/pdf",
        "size": 3,
        "sha256": "a" * 64,
        "created": "2026-12-09T08:00:00Z",
    }
    answers.append(httpx.Response(201, json=stored))

    file_service.store_file("platform", "f-1", "base_corpus", b"abc", media="application/pdf")

    (request,) = requests
    assert (request.method, str(request.url)) == ("PUT", f"{SERVICE}/v1/files/f-1?home=base_corpus")
    assert request.content == b"abc"
    assert request.headers["content-type"] == "application/pdf"
    assert request.headers["x-internal-token"] == TOKEN
    assert request.headers["x-organization-id"] == "platform"


def test_bytes_the_service_already_holds_are_stored_and_any_other_refusal_is_an_error(service):
    _requests, answers = service
    answers.append(httpx.Response(409, json={"error": "already_stored", "message": "the file is stored"}))
    answers.append(httpx.Response(409, json={"error": "id_in_use", "message": "other bytes are stored under this id"}))

    file_service.store_file("platform", "f-1", "base_corpus", b"abc", media="application/pdf")
    with pytest.raises(file_service.FileServiceError) as refused:
        file_service.store_file("platform", "f-1", "base_corpus", b"abd", media="application/pdf")

    assert (refused.value.status, refused.value.code) == (409, "id_in_use")


def test_a_declaration_sends_the_whole_declared_object_and_reads_the_document_back(service):
    requests, answers = service
    answers.append(httpx.Response(200, json=DOCUMENT))

    document = file_service.declare("org-1", DOCUMENT["id"], DECLARED)

    (request,) = requests
    assert (request.method, request.url.path) == ("PUT", f"/v1/documents/{DOCUMENT['id']}")
    sent = json.loads(request.content)
    assert set(sent) == {"file", "scope", "name", "folder", "wanted", "round", "reading"}
    assert sent["reading"]["facts"]["doc_class"] == "law" and sent["reading"]["screening"] == {"check": "off"}
    assert request.headers["x-organization-id"] == "org-1"
    assert (document.id, document.revision, document.state) == (DOCUMENT["id"], DOCUMENT["revision"], "queued")


def test_a_document_the_service_does_not_know_is_none_and_a_known_one_is_read(service):
    _requests, answers = service
    answers.append(httpx.Response(404, json={"error": "no_such_document", "message": "no such document"}))
    answers.append(httpx.Response(200, json=DOCUMENT))

    assert file_service.document("platform", "unknown") is None
    assert file_service.document("platform", DOCUMENT["id"]).name == DOCUMENT["name"]


def test_forgetting_what_is_already_gone_is_done_and_a_refusal_is_an_error(service):
    requests, answers = service
    answers.extend([httpx.Response(204), httpx.Response(404), httpx.Response(204), httpx.Response(500)])

    file_service.forget_document("platform", "d-1")
    file_service.forget_document("platform", "d-1")
    file_service.forget_file("platform", "f-1")
    with pytest.raises(file_service.FileServiceError):
        file_service.forget_file("platform", "f-1")

    assert [(request.method, request.url.path) for request in requests] == [
        ("DELETE", "/v1/documents/d-1"),
        ("DELETE", "/v1/documents/d-1"),
        ("DELETE", "/v1/files/f-1"),
        ("DELETE", "/v1/files/f-1"),
    ]


def test_a_service_that_gives_no_answer_is_unreachable_and_one_without_an_address_is_not_configured(
    service, monkeypatch
):
    def refuse(_transport, _request):
        raise httpx.ConnectError("refused")

    monkeypatch.setattr(httpx.HTTPTransport, "handle_request", refuse)
    with pytest.raises(file_service.FileServiceUnreachableError):
        file_service.document("platform", "d-1")

    monkeypatch.delenv("FILES_URL")
    with pytest.raises(file_service.FileServiceNotConfiguredError):
        file_service.document("platform", "d-1")


def test_an_answer_that_is_no_document_is_an_error_not_a_guess(service):
    _requests, answers = service
    answers.append(httpx.Response(200, json={"id": "d-1"}))

    with pytest.raises(file_service.FileServiceError):
        file_service.document("platform", "d-1")
