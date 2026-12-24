from __future__ import annotations

import os
import subprocess
from pathlib import Path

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
