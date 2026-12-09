from __future__ import annotations

import threading
import uuid

import pytest
from agent_testing.file_service import TOKEN
from agent_testing.file_service import StandIn
from agent_testing.file_service import stand_in_file_service

from agent_host.mail_archive import archives
from agent_host.mail_archive.remote_file import ArchiveParts
from agent_host.mail_archive.remote_file import RangeFile
from agent_host.mail_archive.remote_file import RemoteFileError

OFFICE = "org_a"
PART_SIZE = 6


class FakeArchive:
    def __init__(self, file: RangeFile) -> None:
        self.lock = threading.Lock()
        self.closed = False
        self.header = file.read(4)

    def close(self) -> None:
        self.closed = True


@pytest.fixture
def service(monkeypatch) -> StandIn:
    monkeypatch.setenv("INTERNAL_API_TOKEN", TOKEN)
    return stand_in_file_service(monkeypatch)


@pytest.fixture(autouse=True)
def fake_open(monkeypatch, service):
    opened: list[FakeArchive] = []

    def open_archive(file):
        archive = FakeArchive(file)
        opened.append(archive)
        return archive

    monkeypatch.setattr(archives, "open_archive", open_archive)
    monkeypatch.setattr(archives, "_ensure_janitor", lambda: None)
    archives.reset_open_archives()
    yield opened
    archives.reset_open_archives()


def stored(service: StandIn, office: str = OFFICE, blob: bytes = b"!BDN-archive") -> ArchiveParts:
    parts = tuple(str(uuid.uuid4()) for _ in range(0, len(blob), PART_SIZE))
    for number, part in enumerate(parts):
        service.hold(part, data=blob[number * PART_SIZE : (number + 1) * PART_SIZE], organisation=office)
    return ArchiveParts(office, parts, PART_SIZE, len(blob))


def test_an_archive_is_opened_once_for_the_same_parts(fake_open, service):
    archive = stored(service)

    with archives.use_archive(archive) as first:
        assert first.header == b"!BDN"
    with archives.use_archive(ArchiveParts(OFFICE, archive.parts, PART_SIZE, archive.size)) as second:
        assert second is first
    assert len(fake_open) == 1
    assert [asked.path.split("/")[3] for asked in service.asked] == list(archive.parts)


def test_other_parts_never_reach_an_open_archive(fake_open, service):
    with archives.use_archive(stored(service)) as theirs:
        pass
    with archives.use_archive(stored(service, "org_b", b"!BDN-another")) as mine:
        assert mine is not theirs
    assert len(fake_open) == 2


def test_a_part_sent_again_opens_the_archive_anew(fake_open, service):
    archive = stored(service)
    resent = stored(service, blob=b"!BDN-resent!")

    with archives.use_archive(archive) as before:
        pass
    with archives.use_archive(ArchiveParts(OFFICE, (archive.parts[0], resent.parts[1]), PART_SIZE, 12)) as after:
        assert after is not before
    assert len(fake_open) == 2


def test_an_archive_one_office_opened_is_never_handed_to_a_caller_naming_another(fake_open, service):
    archive = stored(service)
    with archives.use_archive(archive) as theirs:
        pass

    with (
        pytest.raises(RemoteFileError),
        archives.use_archive(ArchiveParts("org_b", archive.parts, PART_SIZE, archive.size)),
    ):
        pytest.fail("another office was handed the open archive")

    assert [asked.headers["x-organization-id"] for asked in service.asked] == [OFFICE, OFFICE, "org_b"]
    assert list(archives._open) == [archive]
    with archives.use_archive(archive) as again:
        assert again is theirs
    assert len(fake_open) == 1


def test_eviction_passes_over_an_archive_in_use_until_it_is_released(fake_open, service):
    with archives.use_archive(stored(service)) as held:
        for _ in range(3):
            with archives.use_archive(stored(service)):
                pass
        assert held.closed is False
    with archives.use_archive(stored(service)):
        pass
    assert held.closed is True
    assert sum(1 for archive in fake_open if not archive.closed) <= archives.MAX_OPEN


def test_idle_archives_are_closed_after_the_idle_window(fake_open, service):
    with archives.use_archive(stored(service)) as archive:
        pass
    archives._close_idle(archives.time.monotonic() + archives.IDLE_SECONDS + 1)
    assert archive.closed is True


def test_the_route_reads_the_archive_it_was_given_as_the_office_it_was_given(fake_open, service, monkeypatch):
    from fastapi import APIRouter
    from fastapi import FastAPI
    from fastapi.testclient import TestClient

    from agent_host.mail_archive.reader import MessagePage
    from agent_host.routes import mail_archive as route

    monkeypatch.setattr(FakeArchive, "page", lambda self, start, limit: MessagePage((), None, 0), raising=False)
    router = APIRouter()
    route.add_mail_archive_routes(router)
    app = FastAPI()
    app.include_router(router)
    client = TestClient(app)
    archive = stored(service)

    def ask(office: str) -> int:
        on_wire = {"organization_id": office, "parts": archive.parts, "part_size": PART_SIZE, "size": archive.size}
        response = client.post(
            "/v1/mail-archive/messages", json={"archive": on_wire, "start": 0}, headers={"x-internal-token": TOKEN}
        )
        return response.status_code

    assert ask(OFFICE) == 200
    assert ask("org_b") == 410
    assert ask(OFFICE) == 200

    assert len(fake_open) == 1
    assert [(asked.route, asked.path, asked.headers["x-organization-id"]) for asked in service.asked] == [
        ("GET /v1/files/{id}/bytes", f"/v1/files/{archive.parts[0]}/bytes", OFFICE),
        ("GET /v1/files/{id}/bytes", f"/v1/files/{archive.parts[1]}/bytes", OFFICE),
        ("GET /v1/files/{id}/bytes", f"/v1/files/{archive.parts[0]}/bytes", "org_b"),
    ]
    assert {asked.headers["x-internal-token"] for asked in service.asked} == {TOKEN}
    assert service.off_contract == []
