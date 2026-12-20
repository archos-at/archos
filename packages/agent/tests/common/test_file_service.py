from __future__ import annotations

import pytest
from agent_testing.file_service import FILE_ID
from agent_testing.file_service import GRANT
from agent_testing.file_service import JPEG
from agent_testing.file_service import ORGANISATION
from agent_testing.file_service import TOKEN
from agent_testing.file_service import StandIn
from agent_testing.file_service import page
from agent_testing.file_service import stand_in_file_service
from agent_testing.file_service import word
from agent_testing.file_service import words

from agent.common import file_service
from agent.common import files_grant
from agent.common import stored_file
from agent.common.stored_file import StoredFile
from agent.common.stored_file import StoredFileUnavailable

STORED = StoredFile(ORGANISATION, FILE_ID)


@pytest.fixture
def service(monkeypatch: pytest.MonkeyPatch) -> StandIn:
    return stand_in_file_service(monkeypatch)


def test_bytes_are_asked_of_the_service_as_the_office_with_the_internal_token(service: StandIn) -> None:
    service.hold(data=b"%PDF-1.7 plan")

    assert stored_file.read_stored_file(STORED, 1024) == b"%PDF-1.7 plan"

    (asked,) = service.asked
    assert asked.route == "GET /v1/files/{id}/bytes"
    assert asked.path == f"/v1/files/{FILE_ID}/bytes"
    assert asked.query == {}
    assert asked.headers["x-internal-token"] == TOKEN
    assert asked.headers["x-organization-id"] == ORGANISATION
    assert service.off_contract == []


def test_a_call_proves_its_office_by_the_token_the_bff_granted_and_the_retiring_one_while_it_lasts(
    service: StandIn, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(files_grant, "granted", lambda organization_id: GRANT)
    service.hold(data=b"%PDF-1.7 plan")

    stored_file.read_stored_file(STORED, 1024)

    (sent,) = service.asked
    assert sent.headers["authorization"] == f"Bearer {GRANT}"
    assert (sent.headers["x-internal-token"], sent.headers["x-organization-id"]) == (TOKEN, ORGANISATION)


def test_a_granted_call_needs_no_retiring_token(service: StandIn, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(files_grant, "granted", lambda organization_id: GRANT)
    monkeypatch.delenv(file_service.TOKEN_ENV)
    service.hold(data=b"%PDF-1.7 plan")

    assert stored_file.read_stored_file(STORED, 1024) == b"%PDF-1.7 plan"

    (sent,) = service.asked
    assert sent.headers["authorization"] == f"Bearer {GRANT}"
    assert "x-internal-token" not in sent.headers
    assert "x-organization-id" not in sent.headers


def test_a_grant_the_service_refuses_is_dropped_and_asked_for_again_once(
    service: StandIn, monkeypatch: pytest.MonkeyPatch
) -> None:
    handed = iter(["ended", GRANT])
    forgotten: list[str] = []
    monkeypatch.setattr(files_grant, "granted", lambda organization_id: next(handed))
    monkeypatch.setattr(files_grant, "forget", forgotten.append)
    service.hold(data=b"%PDF-1.7 plan")

    assert stored_file.read_stored_file(STORED, 1024) == b"%PDF-1.7 plan"

    assert forgotten == [ORGANISATION]
    assert [sent.headers["authorization"] for sent in service.asked] == ["Bearer ended", f"Bearer {GRANT}"]


def test_a_grant_refused_again_is_not_asked_for_a_third_time(service: StandIn, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(files_grant, "granted", lambda organization_id: "ended")
    service.hold(data=b"%PDF-1.7 plan")

    with pytest.raises(file_service.FileServiceRefusedError) as refused:
        file_service.stored_file(ORGANISATION, FILE_ID, timeout=5)

    assert refused.value.status == 401
    assert len(service.asked) == 2


def test_a_call_with_neither_a_grant_nor_the_retiring_token_is_not_configured(
    service: StandIn, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.delenv(file_service.TOKEN_ENV)

    with pytest.raises(file_service.FileServiceNotConfiguredError):
        file_service.stored_file(ORGANISATION, FILE_ID, timeout=5)

    assert service.asked == []


def test_the_pdf_form_of_an_office_file_is_asked_by_name(service: StandIn) -> None:
    service.hold(data=b"PK docx", media="application/msword", pdf=b"%PDF-1.7 rendition")

    assert stored_file.read_stored_file(STORED, 1024, form="pdf") == b"%PDF-1.7 rendition"

    assert [(asked.route, asked.query) for asked in service.asked] == [("GET /v1/files/{id}/bytes", {"form": "pdf"})]


def test_a_file_over_the_limit_is_refused_by_its_stated_length_before_it_is_read(service: StandIn) -> None:
    service.hold(data=b"x" * 2048)

    with pytest.raises(StoredFileUnavailable) as refused:
        stored_file.read_stored_file(STORED, 1024)

    assert (refused.value.reason, refused.value.size) == ("too_large", 2048)


def test_a_file_stated_larger_than_the_limit_is_refused_before_its_body_is_read(service: StandIn) -> None:
    service.hold(data=b"x" * 16, stated_size=5_000_000)

    with pytest.raises(StoredFileUnavailable) as refused:
        stored_file.read_stored_file(STORED, 1024)

    assert (refused.value.reason, refused.value.size) == ("too_large", 5_000_000)


def test_a_file_that_states_no_length_is_still_bounded(service: StandIn) -> None:
    service.hold(data=b"x" * 2048, states_no_length=True)

    with pytest.raises(StoredFileUnavailable) as refused:
        stored_file.read_stored_file(STORED, 1024)

    assert refused.value.reason == "too_large"


@pytest.mark.parametrize(
    ("arrange", "reason"),
    [
        (lambda service, monkeypatch: None, "missing"),
        (lambda service, monkeypatch: setattr(service, "down", True), "read_failed"),
        (lambda service, monkeypatch: monkeypatch.delenv(file_service.URL_ENV), "no_store"),
        (lambda service, monkeypatch: monkeypatch.setenv(file_service.URL_ENV, "http://127.0.0.1:9"), "read_failed"),
        (lambda service, monkeypatch: monkeypatch.setenv(file_service.TOKEN_ENV, "wrong"), "read_failed"),
    ],
    ids=["no such file", "service down", "no FILES_URL", "nothing listening", "wrong token"],
)
def test_every_way_the_service_gives_no_bytes_is_one_reason(
    service: StandIn, monkeypatch: pytest.MonkeyPatch, arrange, reason: str
) -> None:
    arrange(service, monkeypatch)

    with pytest.raises(StoredFileUnavailable) as refused:
        stored_file.read_stored_file(STORED, 1024)

    assert refused.value.reason == reason


def test_page_texts_are_read_in_windows_of_two_hundred_until_the_file_ends(service: StandIn) -> None:
    service.hold(pages=[page(number, f"Seite {number}") for number in range(1, 451)])

    served = file_service.page_texts(ORGANISATION, FILE_ID, timeout=5)

    assert [one.number for one in served.pages] == list(range(1, 451)) and served.count == 450
    assert [asked.query for asked in service.asked] == [
        {"from": "1", "limit": "200"},
        {"from": "201", "limit": "200"},
        {"from": "401", "limit": "200"},
    ]
    assert set(service.routes) == {"GET /v1/files/{id}/pages"}


def test_wanted_pages_ask_only_for_the_windows_that_hold_them(service: StandIn) -> None:
    service.hold(pages=[page(number, f"Seite {number}") for number in range(1, 901)])

    served = file_service.page_texts(ORGANISATION, FILE_ID, timeout=5, wanted={3, 4, 850})

    assert served.count == 900
    assert [(one.number, one.text) for one in served.pages] == [(3, "Seite 3"), (4, "Seite 4"), (850, "Seite 850")]
    assert [asked.query for asked in service.asked] == [{"from": "3", "limit": "2"}, {"from": "850", "limit": "1"}]


def test_what_a_model_read_on_a_page_arrives_typed(service: StandIn) -> None:
    service.hold(pages=[page(1, "", kind="drawing", transcript="Abgeschrieben", depicted="Grundriss Erdgeschoss")])

    (served,) = file_service.page_texts(ORGANISATION, FILE_ID, timeout=5).pages

    assert served.read is not None
    assert (served.read.transcript, served.read.depiction.words, served.read.look.kind) == (
        "Abgeschrieben",
        "Grundriss Erdgeschoss",
        "drawing",
    )


def test_a_page_picture_is_asked_at_the_wanted_long_side(service: StandIn) -> None:
    service.hold(pictures={2: JPEG})

    assert file_service.page_picture(ORGANISATION, FILE_ID, 2, long_side=1600, timeout=5) == JPEG

    (asked,) = service.asked
    assert asked.route == "GET /v1/files/{id}/pages/{number}/picture"
    assert (asked.path, asked.query) == (f"/v1/files/{FILE_ID}/pages/2/picture", {"long_side": "1600"})


def test_a_page_the_file_does_not_have_is_a_refusal_that_says_so(service: StandIn) -> None:
    service.hold(pictures={1: JPEG})

    with pytest.raises(file_service.FileServiceRefusedError) as refused:
        file_service.page_picture(ORGANISATION, FILE_ID, 9, long_side=1600, timeout=5)

    assert refused.value.no_such_file
    assert refused.value.code == "no_such_form"


def test_the_first_window_is_one_call_that_counts_the_whole_file(service: StandIn) -> None:
    service.hold(pages=[page(number, f"Seite {number}") for number in range(1, 451)])

    served = file_service.first_pages(ORGANISATION, FILE_ID, limit=20, timeout=5)

    assert ([one.number for one in served.pages], served.count) == (list(range(1, 21)), 450)
    assert [asked.query for asked in service.asked] == [{"from": "1", "limit": "20"}]


def test_a_picture_and_the_words_of_a_part_are_asked_with_the_part_as_shares(service: StandIn) -> None:
    placed = words(word("2,38", 300.0, 400.0), word("EG", 50.0, 50.0), width=595.0, height=842.0)
    service.hold(pictures={1: JPEG}, words={1: placed})
    part = (0.25, 0.25, 0.5, 0.5)

    assert file_service.page_picture(ORGANISATION, FILE_ID, 1, long_side=800, timeout=5, region=part) == JPEG
    read = file_service.page_words(ORGANISATION, FILE_ID, 1, timeout=5, region=part)

    assert [one.text for one in read.words] == ["2,38"] and read.printed == 2
    box = {"x": "0.25", "y": "0.25", "width": "0.5", "height": "0.5"}
    assert [(asked.route, asked.query) for asked in service.asked] == [
        ("GET /v1/files/{id}/pages/{number}/picture", {"long_side": "800", **box}),
        ("GET /v1/files/{id}/pages/{number}/words", box),
    ]
    assert service.off_contract == []


def test_the_file_as_the_service_describes_it(service: StandIn) -> None:
    service.hold(data=b"abc", pages=[page(1, "a"), page(2, "b")])

    held = file_service.stored_file(ORGANISATION, FILE_ID, timeout=5)

    assert (held.id, held.media, held.size, held.pages) == (FILE_ID, "application/pdf", 3, 2)
    assert service.routes == ["GET /v1/files/{id}"]


def test_an_answer_of_another_shape_is_named_malformed(service: StandIn) -> None:
    service.hold(pages=[{"number": 1, "text": "no size"}])

    with pytest.raises(file_service.FileServiceMalformedError):
        file_service.page_texts(ORGANISATION, FILE_ID, timeout=5)


def test_a_range_is_asked_of_the_bytes_route_with_the_range_header_as_the_office(service: StandIn) -> None:
    service.hold(data=b"0123456789")

    assert file_service.file_range(ORGANISATION, FILE_ID, 2, 5, timeout=5) == b"2345"

    (asked,) = service.asked
    assert (asked.route, asked.path, asked.query) == ("GET /v1/files/{id}/bytes", f"/v1/files/{FILE_ID}/bytes", {})
    assert asked.headers["range"] == "bytes=2-5"
    assert asked.headers["x-internal-token"] == TOKEN
    assert asked.headers["x-organization-id"] == ORGANISATION
    assert service.off_contract == []


def test_a_service_that_ignores_the_range_is_an_error_and_never_the_whole_file(service: StandIn) -> None:
    service.hold(data=b"0123456789", ignores_range=True)

    with pytest.raises(file_service.FileServiceMalformedError) as malformed:
        file_service.file_range(ORGANISATION, FILE_ID, 0, 3, timeout=5)

    assert malformed.value.status == 200


def test_a_range_the_file_does_not_hold_in_full_is_never_answered_short(service: StandIn) -> None:
    service.hold(data=b"0123456789")

    with pytest.raises(file_service.FileServiceMalformedError):
        file_service.file_range(ORGANISATION, FILE_ID, 8, 11, timeout=5)

    with pytest.raises(file_service.FileServiceRefusedError) as refused:
        file_service.file_range(ORGANISATION, FILE_ID, 10, 11, timeout=5)

    assert (refused.value.status, refused.value.code) == (416, "bad_request")


def test_a_file_of_another_office_gives_no_range(service: StandIn) -> None:
    service.hold(data=b"0123456789", organisation="org_other")

    with pytest.raises(file_service.FileServiceRefusedError) as refused:
        file_service.file_range(ORGANISATION, FILE_ID, 0, 3, timeout=5)

    assert refused.value.no_such_file


def test_the_calls_of_one_process_share_one_pooled_connection(service: StandIn) -> None:
    service.hold(data=b"0123456789", pages=[page(1, "a")], pictures={1: JPEG})

    for first in range(3):
        file_service.file_range(ORGANISATION, FILE_ID, first, first, timeout=5)
    file_service.page_texts(ORGANISATION, FILE_ID, timeout=5)
    file_service.page_picture(ORGANISATION, FILE_ID, 1, long_side=400, timeout=5)
    print(f"[measured] {len(service.asked)} sequential calls: {service.connections} TCP connections")

    assert len(service.asked) == 5 and service.connections == 1


def test_an_object_under_an_old_key_is_asked_after_as_the_office_and_a_gone_one_is_told_apart(service: StandIn) -> None:
    service.waiting.add("base-corpus/oib-rl_1.pdf")

    assert file_service.object_waits(ORGANISATION, "base-corpus/oib-rl_1.pdf") is True
    assert file_service.object_waits(ORGANISATION, "base-corpus/oib-rl_9.pdf") is False
    assert [asked.query for asked in service.asked_of("GET /v1/adoptable")] == [
        {"key": "base-corpus/oib-rl_1.pdf"},
        {"key": "base-corpus/oib-rl_9.pdf"},
    ]
    service.down = True
    with pytest.raises(file_service.FileServiceError):
        file_service.object_waits(ORGANISATION, "base-corpus/oib-rl_1.pdf")


def test_a_server_error_of_the_lookup_is_an_outage_not_a_refusal(monkeypatch) -> None:
    from agent.common import bff_http

    def broken(*_args, **_kwargs):
        raise bff_http.BffRefusedError("boom", status=503, body={})

    monkeypatch.setattr(bff_http, "get_json", broken)
    with pytest.raises(stored_file.StoredFileUnavailable) as raised:
        stored_file.locate_stored_file("proj_1", "Plan.pdf", {})
    assert raised.value.reason == "unreachable"
