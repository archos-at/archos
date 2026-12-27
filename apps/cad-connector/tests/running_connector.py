import json
import os
import queue
import subprocess
import sys
import threading
import time
from collections.abc import Callable
from pathlib import Path

import psutil

from fake_workspace import CODE, FakeWorkspace

TESTS = Path(__file__).parent
PROGRAM = (sys.executable, "-m", "cad_connector")


def environment(folder: Path) -> dict[str, str]:
    return os.environ | {
        "CAD_CONNECTOR_HOME": str(folder / "home"),
        "PYTHON_KEYRING_BACKEND": "file_keyring.FileKeyring",
        "PYTHONPATH": str(TESTS),
        "TEST_KEYRING_FILE": str(folder / "keyring.json"),
        "TMPDIR": str(folder),
    }


def run_cli(
    folder: Path, *arguments: str, program: tuple[str, ...] = PROGRAM, own_store: bool = False, **options
) -> subprocess.CompletedProcess:
    env = environment(folder)
    if own_store:
        env.pop("PYTHON_KEYRING_BACKEND")
    return subprocess.run([*program, *arguments], env=env, capture_output=True, text=True, timeout=60, **options)


class RunningConnector:
    def __init__(
        self,
        folder: Path,
        workspace: FakeWorkspace,
        program: tuple[str, ...] = PROGRAM,
        pipe: int | None = 1,
        more: dict[str, str] | None = None,
    ) -> None:
        self.folder = folder
        self.lines: queue.Queue[dict] = queue.Queue()
        self.seen: list[dict] = []
        piped = ["--pipe", str(pipe)] if pipe is not None else []
        self.process = subprocess.Popen(
            [*program, "run", "--parent", "addon", "--workspace", workspace.url, *piped],
            env=environment(folder) | (more or {}),
            stdin=subprocess.PIPE,
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
        )
        threading.Thread(target=self._read, daemon=True).start()

    def _read(self) -> None:
        for line in self.process.stdout:
            self.lines.put(json.loads(line))

    def say(self, **message) -> None:
        self.process.stdin.write(json.dumps(message).encode() + b"\n")
        self.process.stdin.flush()

    def hears(self, holds: Callable[[dict], bool], seconds: float = 30) -> dict:
        ends = time.monotonic() + seconds
        while True:
            try:
                line = self.lines.get(timeout=max(0.0, ends - time.monotonic()))
            except queue.Empty as error:
                raise AssertionError(f"The connector did not say that; it said {self.seen}") from error
            self.seen.append(line)
            if holds(line):
                return line

    def reaches(self, state: str, seconds: float = 30) -> dict:
        return self.hears(lambda line: line["type"] == "status" and line["state"] == state, seconds)

    def enroll(self, code: str = CODE) -> None:
        self.reaches("not-connected")
        self.say(type="enroll", code=code)
        self.hears(lambda line: line["type"] == "confirm")
        self.say(type="confirmed", yes=True)
        self.reaches("connected")

    def children(self) -> list[int]:
        return [one.pid for one in psutil.Process(self.process.pid).children(recursive=True)]

    def log(self) -> str:
        path = self.folder / "home" / "connector.log"
        return path.read_text(encoding="utf-8") if path.exists() else ""

    def stop(self) -> None:
        if self.process.poll() is None:
            self.process.stdin.close()
            try:
                self.process.wait(10)
            except subprocess.TimeoutExpired:
                self.process.kill()
                self.process.wait()
