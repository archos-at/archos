import os
import socket
import subprocess
import sys
from pathlib import Path

from multiconn_archicad.constants import DEFAULT_PORT_RANGE

START = "from own_network import keep_away_from_archicad as start; start()"


def start_a_run(path: str) -> subprocess.CompletedProcess:
    env = os.environ | {"PYTHONPATH": str(Path(__file__).parent), "PATH": path}
    return subprocess.run([sys.executable, "-c", START], env=env, capture_output=True, text=True)


def test_a_run_never_meets_an_archicad_that_is_open(tmp_path):
    with socket.create_server(("127.0.0.1", DEFAULT_PORT_RANGE[-1])):
        without_its_own_network = start_a_run(path=str(tmp_path))
        assert f"Port {DEFAULT_PORT_RANGE[-1]} answers" in without_its_own_network.stderr
        with_its_own = start_a_run(path=os.environ["PATH"])
        assert with_its_own.returncode == 0 or "answers. Close Archicad" in with_its_own.stderr
    assert start_a_run(path=str(tmp_path)).returncode == 0
