from collections.abc import Iterator
from dataclasses import dataclass

import pytest

from cad_simulator.archicad import Archicad
from cad_simulator.schema_check import SCHEMA_PINS, TAPIR_VERSION
from cad_simulator.server import ArchicadServer, start_server
from fake_workspace import FakeWorkspace
from own_network import keep_away_from_archicad
from running_connector import RunningConnector


def pytest_sessionstart() -> None:
    try:
        keep_away_from_archicad()
    except RuntimeError as error:
        pytest.exit(str(error), returncode=2)


@dataclass
class Office:
    archicad: Archicad
    server: ArchicadServer
    workspace: FakeWorkspace
    connector: RunningConnector


@pytest.fixture
def workspace() -> Iterator[FakeWorkspace]:
    fake = FakeWorkspace()
    yield fake
    fake.close()
    assert fake.faults == []


def _open_office(folder, workspace: FakeWorkspace, version: int, tapir: str = TAPIR_VERSION) -> Iterator[Office]:
    archicad = Archicad(version=version, tapir_version=tapir)
    server = start_server(archicad)
    connector = RunningConnector(folder, workspace)
    try:
        connector.enroll()
        yield Office(archicad, server, workspace, connector)
    finally:
        archicad.close_dialog()
        connector.stop()
        server.stop()
    assert archicad.schema_problems == []


@pytest.fixture
def office(tmp_path, workspace) -> Iterator[Office]:
    yield from _open_office(tmp_path, workspace, 30)


def _one_office_a_module(request, tmp_path_factory) -> Iterator[Office]:
    fake = FakeWorkspace()
    yield from _open_office(tmp_path_factory.mktemp("office"), fake, request.param)
    fake.close()
    assert fake.faults == []


@pytest.fixture(scope="module", params=[25, 30], ids=lambda version: f"archicad-{version}")
def shared_office(request, tmp_path_factory) -> Iterator[Office]:
    yield from _one_office_a_module(request, tmp_path_factory)


@pytest.fixture(scope="module", params=range(25, 31), ids=lambda version: f"archicad-{version}")
def office_of_each_version(request, tmp_path_factory) -> Iterator[Office]:
    yield from _one_office_a_module(request, tmp_path_factory)


@pytest.fixture(scope="module", params=[one for one in SCHEMA_PINS if one != TAPIR_VERSION])
def office_with_older_tapir(request, tmp_path_factory) -> Iterator[Office]:
    fake = FakeWorkspace()
    yield from _open_office(tmp_path_factory.mktemp("office"), fake, 30, request.param)
    fake.close()
    assert fake.faults == []
