from __future__ import annotations

import gc
import importlib.metadata
import json
import os
import runpy
import sys
from pathlib import Path


def load_every_plugin() -> None:
    os.environ.setdefault("OPENBLAS_NUM_THREADS", "1")
    gc.disable()
    for entry_point in importlib.metadata.entry_points(group="nat.plugins"):
        entry_point.load()
    gc.freeze()
    gc.enable()


def _start(program: str, log: str) -> int:
    child = os.fork()
    if child:
        return child
    from sitecustomize import record_in

    record_in(f"{log}.files")
    said = os.open(f"{log}.said", os.O_WRONLY | os.O_CREAT, 0o600)
    os.dup2(said, sys.stdout.fileno())
    os.dup2(said, sys.stderr.fileno())
    sys.argv = [program]
    sys.path.insert(0, str(Path(program).parent))
    runpy.run_path(program, run_name="__main__")
    raise SystemExit


def main(logs: str, programs: list[str]) -> None:
    load_every_plugin()
    sys.stdout.flush()
    children = [_start(program, f"{logs}/{index}") for index, program in enumerate(programs)]
    print(json.dumps([os.waitstatus_to_exitcode(os.waitpid(child, 0)[1]) for child in children]))


if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2:])
