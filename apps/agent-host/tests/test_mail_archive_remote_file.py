from __future__ import annotations

import io
import uuid

import pytest
from agent_testing.file_service import TOKEN
from agent_testing.file_service import StandIn
from agent_testing.file_service import stand_in_file_service

from agent_host.mail_archive import remote_file
from agent_host.mail_archive.remote_file import ArchiveParts
from agent_host.mail_archive.remote_file import MissingPartError
from agent_host.mail_archive.remote_file import RangeFile
from agent_host.mail_archive.remote_file import RemoteFileError

BLOB = bytes(range(256)) * 40  # 10,240 bytes
OFFICE = "org_01HZX"
PART_SIZE = 4000


@pytest.fixture(autouse=True)
def small_blocks(monkeypatch):
    monkeypatch.setattr(remote_file, "BLOCK_SIZE", 1024)
    monkeypatch.setattr(remote_file, "CACHE_BLOCKS", 3)


@pytest.fixture
def service(monkeypatch) -> StandIn:
    return stand_in_file_service(monkeypatch)


def stored(service: StandIn, blob: bytes = BLOB, part_size: int = PART_SIZE, **held) -> ArchiveParts:
    parts = tuple(str(uuid.uuid4()) for _ in range(0, len(blob), part_size))
    for number, part in enumerate(parts):
        service.hold(part, data=blob[number * part_size : (number + 1) * part_size], organisation=OFFICE, **held)
    return ArchiveParts(OFFICE, parts, part_size, len(blob))


def ranges(service: StandIn, archive: ArchiveParts) -> list[tuple[int, str]]:
    return [(archive.parts.index(asked.path.split("/")[3]), asked.headers["range"]) for asked in service.asked]


def test_a_read_across_a_block_boundary_returns_the_exact_bytes(service):
    archive = stored(service)
    file = RangeFile(archive)

    file.seek(1000)
    assert file.read(100) == BLOB[1000:1100]
    assert ranges(service, archive) == [(0, "bytes=0-1023"), (0, "bytes=1024-2047")]
    assert file.tell() == 1100


def test_every_read_asks_the_bytes_route_of_a_part_as_the_office_with_the_internal_token(service):
    file = RangeFile(stored(service))

    file.read(1)

    (asked,) = service.asked
    assert asked.route == "GET /v1/files/{id}/bytes"
    assert asked.query == {}
    assert asked.headers["x-internal-token"] == TOKEN
    assert asked.headers["x-organization-id"] == OFFICE
    assert service.off_contract == []


def test_a_block_that_lies_in_two_parts_asks_each_part_for_its_own_bytes(service):
    archive = stored(service)
    file = RangeFile(archive)

    file.seek(3990)
    assert file.read(20) == BLOB[3990:4010]
    assert ranges(service, archive) == [(0, "bytes=3072-3999"), (1, "bytes=0-95")]


def test_byte_o_of_the_archive_is_byte_o_mod_part_size_of_part_o_div_part_size(service):
    archive = stored(service)
    file = RangeFile(archive)

    file.seek(2 * PART_SIZE + 7)
    assert file.read(1) == BLOB[2 * PART_SIZE + 7 : 2 * PART_SIZE + 8]
    assert ranges(service, archive) == [(1, "bytes=3168-3999"), (2, "bytes=0-191")]


@pytest.mark.parametrize(
    ("size", "part_size"),
    [(40, 1), (10_240, 1000), (10_240, 1024), (10_240, 4000), (10_240, 10_239), (10_240, 10_240), (10_240, 50_000)],
)
def test_the_archive_is_the_concatenation_of_its_parts_whatever_their_size(service, size, part_size):
    file = RangeFile(stored(service, BLOB[:size], part_size))

    assert file.read() == BLOB[:size]


def test_a_block_already_read_is_served_from_the_cache(service):
    archive = stored(service)
    file = RangeFile(archive)

    file.read(10)
    file.seek(500)
    file.read(10)
    assert ranges(service, archive) == [(0, "bytes=0-1023")]


def test_the_cache_is_bounded_and_evicts_the_least_recently_used_block(service):
    archive = stored(service)
    file = RangeFile(archive)

    for offset in (0, 1024, 2048, 5120):
        file.seek(offset)
        file.read(1)
    file.seek(0)
    file.read(1)
    assert ranges(service, archive)[-1] == (0, "bytes=0-1023")
    assert len(service.asked) == 5


def test_the_last_block_is_short_and_a_read_past_the_end_is_empty(service):
    archive = stored(service)
    file = RangeFile(archive)

    assert file.seek(-40, io.SEEK_END) == len(BLOB) - 40
    assert file.read(100) == BLOB[-40:]
    assert ranges(service, archive) == [(2, "bytes=1216-2239")]
    assert file.read(10) == b""


def test_a_service_that_ignores_the_range_is_an_error_not_a_wrong_byte(service):
    file = RangeFile(stored(service, ignores_range=True))

    with pytest.raises(RemoteFileError):
        file.read(10)
    assert isinstance(file.last_error, RemoteFileError)


def test_an_archive_stated_larger_than_its_parts_is_an_error_not_a_short_read(service):
    archive = stored(service)
    file = RangeFile(ArchiveParts(OFFICE, archive.parts, PART_SIZE, len(BLOB) + 500))

    file.seek(len(BLOB) - 10)
    with pytest.raises(RemoteFileError):
        file.read(100)


def test_the_parts_of_one_office_give_another_office_no_byte(service):
    archive = stored(service)
    file = RangeFile(ArchiveParts("org_other", archive.parts, archive.part_size, archive.size))

    with pytest.raises(RemoteFileError):
        file.read(10)
    assert [asked.headers["x-organization-id"] for asked in service.asked] == ["org_other"]


def test_a_part_the_service_no_longer_holds_is_missing_not_a_passing_failure(service):
    archive = stored(service)
    gone = (archive.parts[0], str(uuid.uuid4()), archive.parts[2])
    file = RangeFile(ArchiveParts(OFFICE, gone, PART_SIZE, archive.size))

    assert file.read(10) == BLOB[:10]
    file.seek(PART_SIZE)
    with pytest.raises(MissingPartError):
        file.read(10)
    assert isinstance(file.last_error, MissingPartError)


def test_a_service_that_is_down_is_an_error_the_reader_can_see(service):
    file = RangeFile(stored(service))
    service.down = True

    with pytest.raises(RemoteFileError) as raised:
        file.read(10)
    assert not isinstance(raised.value, MissingPartError)
    assert isinstance(file.last_error, RemoteFileError)
    file.clear_error()
    assert file.last_error is None
