import asyncio
import subprocess
import sys

import pytest

from cad_connector import file_in_folder
from cad_connector.wire import CallFailed, RevealInput


@pytest.fixture
def opened(monkeypatch) -> list:
    commands: list = []
    monkeypatch.setattr(subprocess, "Popen", lambda command, **_: commands.append(command))
    return commands


def reveal(path: str) -> dict:
    return asyncio.run(file_in_folder.reveal(RevealInput(path=path)))


def test_the_folder_of_a_written_file_opens_with_the_file_selected(opened, tmp_path, monkeypatch):
    monkeypatch.setattr(sys, "platform", "darwin")
    written = tmp_path / "Ansicht A, Süd.png"
    written.write_bytes(b"x")
    assert reveal(str(written)) == {"revealed": True}
    assert opened == [["/usr/bin/open", "-R", str(written)]]


@pytest.mark.parametrize("name", ["weg.png", "start.exe", "../Haus.png", 'a" /root,"b.png'])
def test_nothing_opens_for_a_file_that_is_gone_or_that_archicad_does_not_write(opened, tmp_path, name):
    (tmp_path / "start.exe").write_bytes(b"MZ")
    (tmp_path.parent / "Haus.png").write_bytes(b"x")
    with pytest.raises(CallFailed, match=r"no longer there|whole path"):
        reveal(f"{tmp_path}/{name}")
    assert opened == []


@pytest.mark.e2e
def test_the_workspace_is_told_when_the_file_is_gone(office):
    told = office.workspace.error("reveal", {"path": "/nirgends/weg.png"})
    assert (told["code"], told["message"]) == ("invalid", file_in_folder.NOT_THERE)


def test_windows_gets_the_path_as_one_quoted_argument(monkeypatch):
    monkeypatch.setattr(sys, "platform", "win32")
    monkeypatch.setenv("SYSTEMROOT", r"C:\Windows")
    command = file_in_folder._command(r"C:\Projekte\Haus 1, Süd\Schnitt.png")
    assert command.endswith(r'explorer.exe" /select,"C:\Projekte\Haus 1, Süd\Schnitt.png"')
