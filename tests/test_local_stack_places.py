from __future__ import annotations

import os
import signal
import subprocess
import threading
from pathlib import Path

import pytest

STACK = Path(__file__).resolve().parents[1] / "scripts" / "local-stack"

RESET = """
  set -- status; . "{stack}/local-stack.sh" >/dev/null
  cmd_down() {{ touch "{place}/dropping"; while [ ! -e "{place}/tried" ]; do sleep 0.05; done; }}
  cmd_reset
"""
UP = """
  while [ ! -e "{place}/dropping" ]; do sleep 0.05; done
  . "{stack}/places.sh"; REPO_ROOT={other}
  claim_place "{place}" && echo "in too early"; touch "{place}/tried"
  until claim_place "{place}"; do :; done
  ls "{place}/postgres" 2>/dev/null; echo "in after the drop"
"""


def test_a_checkout_that_starts_during_a_reset_gets_in_only_after_the_drop(tmp_path):
    place, other = tmp_path / "local-stack", tmp_path / "other"
    other.mkdir()
    (place / "postgres").mkdir(parents=True)
    (place / "postgres" / "data").touch()
    env = {"PATH": os.environ["PATH"], "HOME": str(tmp_path), "LOCAL_STACK_PLACES": str(place)}
    names = {"stack": STACK, "place": place, "other": other}
    run = {"env": env, "stdout": subprocess.PIPE, "stderr": subprocess.PIPE, "text": True}
    reset = subprocess.Popen(["bash", "-c", RESET.format(**names)], **run)
    up = subprocess.Popen(["bash", "-c", UP.format(**names)], **run)
    told, errors = up.communicate(timeout=30)
    reset.communicate(timeout=30)
    assert told.splitlines() == ["in after the drop"], errors
    assert reset.returncode == 0
    assert (place / "checkout").read_text().strip() == str(other)


WITHOUT_FLOCK = 'command() { [ "$2" != flock ] && builtin command "$@"; }'


def _bash(script: str, checkout: Path) -> subprocess.Popen[str]:
    script = f'. "{STACK / "places.sh"}"; REPO_ROOT="{checkout}"\n{script}'
    env = {"PATH": os.environ["PATH"], "HOME": str(checkout)}
    pipe = subprocess.PIPE
    process = subprocess.Popen(["bash", "-c", script], env=env, stdin=pipe, stdout=pipe, stderr=pipe, text=True)
    limit = threading.Timer(20, process.kill)
    limit.daemon = True
    limit.start()
    return process


@pytest.mark.parametrize("lock_with", [":", WITHOUT_FLOCK], ids=["flock", "perl"])
def test_a_second_command_waits_for_the_first_and_a_killed_one_blocks_nobody(tmp_path, lock_with):
    place = tmp_path / "local-stack"
    first = _bash(f'{lock_with}; claim_place "{place}"; echo in; read -r', tmp_path)
    assert first.stdout is not None and first.stdout.readline() == "in\n"
    second = _bash(f'{lock_with}; claim_place "{place}" && echo in', tmp_path)
    assert second.stderr is not None and f"(pid {first.pid})" in second.stderr.readline()
    assert second.poll() is None
    first.send_signal(signal.SIGKILL)
    assert second.communicate(timeout=10)[0] == "in\n"
    first.communicate(timeout=10)


def test_what_a_command_leaves_running_does_not_keep_its_lock(tmp_path):
    place = tmp_path / "local-stack"
    started = _bash(f'up() {{ sleep 30 >/dev/null 2>&1 & echo $!; }}; claim_place "{place}"; up 9>&-', tmp_path)
    left_running = int(started.communicate(timeout=10)[0])
    try:
        assert _bash(f'lock_place "{place}" && echo free', tmp_path).communicate(timeout=10)[0] == "free\n"
    finally:
        os.kill(left_running, signal.SIGKILL)


def test_a_place_whose_checkout_vanished_after_it_was_chosen_is_refused_while_its_stack_runs(tmp_path):
    place = tmp_path / "local-stack"
    (place / "run").mkdir(parents=True)
    (place / "checkout").write_text(f"{tmp_path / 'gone'}\n")
    (place / "run" / "api.pid").write_text(f"{os.getpid()}\n")
    claim = f'claim_place "{place}" && echo mine || echo refused'
    assert _bash(claim, tmp_path).communicate(timeout=10)[0] == "refused\n"
    (place / "run" / "api.pid").unlink()
    assert _bash(claim, tmp_path).communicate(timeout=10)[0] == "mine\n"


def test_a_reset_of_a_directory_named_by_hand_waits_for_the_command_at_work_there(tmp_path):
    place = tmp_path / "by-hand"
    (place / "postgres").mkdir(parents=True)
    up = _bash(f'lock_place "{place}"; echo in; read -r', tmp_path)
    assert up.stdout is not None and up.stdout.readline() == "in\n"
    names_it = f'export LOCAL_STACK_DIR="{place}"; cmd_down() {{ :; }}'
    reset = _bash(f'set -- status; {names_it}; . "{STACK}/local-stack.sh" >/dev/null; {names_it}; cmd_reset', tmp_path)
    assert reset.stderr is not None and "waiting for it" in reset.stderr.readline()
    assert (place / "postgres").exists()
    up.communicate("\n", timeout=10)
    reset.communicate(timeout=10)
    assert not (place / "postgres").exists()


def test_a_start_that_waited_uses_the_file_service_the_other_command_chose(tmp_path):
    place = tmp_path / "local-stack"
    place.mkdir()
    (place / "files-kind").write_text("fake\n")
    stack = f'set -- status; export LOCAL_STACK_PLACES="{place}"; . "{STACK}/local-stack.sh" >/dev/null'
    chosen = 'echo "$FILES_KIND $FILES_AGENT_TOKEN"'
    waited = _bash(f'{stack}; echo real >"{place}/files-kind"; take_place; {chosen}', tmp_path)
    told, errors = waited.communicate(timeout=10)
    assert told == "real local-stack-files-agent\n", errors
