from __future__ import annotations

import json
import os
import shutil
import subprocess
import threading
import time
from collections.abc import Iterator
from pathlib import Path

import httpx
import pytest

REPO = Path(__file__).resolve().parents[5]
RUNNER_DIR = REPO / "apps" / "code-runner"


def _missing_toolchain() -> str | None:
    if shutil.which("node") is None:
        return "node is not on the PATH"
    if not (RUNNER_DIR / "node_modules" / "workerd").is_dir():
        return "the code runner's toolchain is not installed (task runner:install)"
    if not (RUNNER_DIR / "dist" / "worker.js").is_file():
        return "the code runner is not built (task runner:build)"
    return None


def _wait_for_port(process: subprocess.Popen[str]) -> int:
    assert process.stdout is not None
    line = process.stdout.readline()
    if not line:
        raise RuntimeError(f"the code runner exited before listening (code {process.wait()})")
    threading.Thread(target=process.stdout.read, daemon=True).start()
    return int(json.loads(line)["port"])


def _wait_healthy(url: str) -> None:
    deadline = time.monotonic() + 30
    while time.monotonic() < deadline:
        try:
            if httpx.get(f"{url}/health", timeout=2).status_code == 200:
                return
        except httpx.HTTPError:
            pass
        time.sleep(0.1)
    raise RuntimeError("the code runner did not become healthy in 30 s")


@pytest.fixture(scope="module")
def runner_url(tmp_path_factory: pytest.TempPathFactory) -> Iterator[str]:
    missing = _missing_toolchain()
    if missing:
        pytest.skip(missing)
    env = {
        **os.environ,
        "PORT": "0",
        "HOST": "127.0.0.1",
        "CODE_RUNNER_SLOTS": "2",
        "CODE_RUNNER_STORAGE_DIR": str(tmp_path_factory.mktemp("code-runner-do")),
    }
    process = subprocess.Popen(  # noqa: S603 - fixed argv, the repository's own server
        ["node", "bin/server.mjs"],  # noqa: S607 - node from the PATH, as task runner:serve runs it
        cwd=RUNNER_DIR,
        env=env,
        stdout=subprocess.PIPE,
        text=True,
    )
    try:
        url = f"http://127.0.0.1:{_wait_for_port(process)}"
        _wait_healthy(url)
        yield url
    finally:
        process.terminate()
        try:
            process.wait(timeout=10)
        except subprocess.TimeoutExpired:
            process.kill()
