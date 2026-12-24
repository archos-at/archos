from __future__ import annotations

import os
import subprocess
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import pytest

STACK = Path(__file__).resolve().parents[1] / "scripts" / "local-stack"


def _sourced(tmp_path: Path, script: str, **env: str) -> str:
    source = "; ".join(f'. "{STACK / name}"' for name in ("defaults.sh", "processes.sh", "services.sh", "ui.sh"))
    given = {"PATH": os.environ["PATH"], "HOME": str(tmp_path), "UI_URL": "", "WORKOS_URL": "", "RUN_DIR": "", **env}
    given |= {"LOCAL_STACK_DIR": str(tmp_path / "stack"), "LOCAL_STACK_UI_DIR": str(tmp_path / "ui")}
    command = ["bash", "-euo", "pipefail", "-c", f'{source}; REPO_ROOT="{tmp_path}"\n{script}']
    return subprocess.run(command, env=given, capture_output=True, text=True, check=True).stdout.strip()


CARGO = """#!/usr/bin/env bash
program="$CARGO_TARGET_DIR/debug/files"
[ "$1" != clean ] || { rm -f "$program"; exit; }
mkdir -p "$(dirname "$program")"
[ -e "$program" ] || { sleep 0.2; cp main.rs "$program"; }
sleep 0.2
"""


def test_two_checkouts_that_compile_at_once_each_get_a_program_of_their_own_code(tmp_path):
    tools = tmp_path / "tools"
    tools.mkdir()
    for name, does in {"cargo": CARGO, "strip": '#!/bin/sh\ncp "$3" "$2"\n'}.items():
        (tools / name).write_text(does)
        (tools / name).chmod(0o755)
    path = f"{tools}:{os.environ['PATH']}"

    def compiled(code: str) -> str:
        checkout = tmp_path / code
        (checkout / "apps" / "files").mkdir(parents=True)
        (checkout / "apps" / "files" / "main.rs").write_text(code)
        program = tmp_path / "programs" / code
        _sourced(tmp_path, f'REPO_ROOT="{checkout}"; FILES_RUNS="{program}"; files_compile', PATH=path)
        return program.read_text()

    codes = ["one", "two", "three"]
    with ThreadPoolExecutor() as at_once:
        assert list(at_once.map(compiled, codes)) == codes


def test_only_the_file_services_used_last_are_kept(tmp_path):
    programs = tmp_path / "programs"
    programs.mkdir()
    for age in range(8):
        program = programs / f"built-{age}-days-ago"
        program.touch()
        os.utime(program, (1_000_000 - age, 1_000_000 - age))
    _sourced(tmp_path, f'drop_old_programs "{programs}"')
    assert sorted(kept.name for kept in programs.iterdir()) == [f"built-{age}-days-ago" for age in range(5)]


@pytest.mark.parametrize(
    ("built_at", "running", "kept"),
    [("none", False, True), ("another commit", False, False), ("another commit", True, True)],
    ids=["this commit", "another commit", "another commit, in use"],
)
def test_a_dev_build_nobody_can_use_any_more_is_dropped(tmp_path, built_at, running, kept):
    build = tmp_path / "ui" / ".next" / "dev"
    build.mkdir(parents=True)
    (build.parent / "dev-checkout").write_text(f"{built_at}\n")
    if running:
        (build / "lock").write_text(f'{{"pid":{os.getpid()},"port":3001}}')
    _sourced(tmp_path, "drop_old_dev_build", GIT_CEILING_DIRECTORIES=str(tmp_path.parent))
    assert build.exists() is kept


@pytest.mark.parametrize(("limit", "kept"), [("1", False), ("3", True)])
def test_the_ui_build_cache_is_dropped_when_it_outgrows_its_limit(tmp_path, limit, kept):
    cache = tmp_path / "ui" / ".next" / "cache"
    cache.mkdir(parents=True)
    (cache / "compiled").write_bytes(os.urandom(2 * 1024 * 1024))
    _sourced(tmp_path, "drop_big_ui_cache", LOCAL_STACK_UI_CACHE_MB=limit)
    assert cache.exists() is kept


def test_a_checkout_that_never_built_has_nothing_to_drop(tmp_path):
    assert _sourced(tmp_path, "drop_big_ui_cache; drop_old_dev_build; echo went on") == "went on"


@pytest.mark.parametrize(("given", "newest"), [("", "used"), ('FILES_BINARY="$FILES_RUNS"', "built")])
def test_a_file_service_in_use_counts_as_the_newest_unless_a_person_named_it(tmp_path, given, newest):
    for name, age in {"used": 1, "built": 2}.items():
        (tmp_path / name).touch(mode=0o755)
        os.utime(tmp_path / name, (age, age))
    _sourced(tmp_path, f'FILES_RUNS="{tmp_path}/used"; {given}\nfiles_build')
    assert max((tmp_path / "used", tmp_path / "built"), key=lambda path: path.stat().st_mtime).name == newest


@pytest.mark.parametrize(("answers", "remembered"), [("exit 1", "real"), (":", "fake")])
def test_a_stack_remembers_a_file_service_only_once_it_answered(tmp_path, answers, remembered):
    script = f"""
      RUN_DIR="$LOCAL_STACK_DIR/run"; mkdir -p "$RUN_DIR"; echo real >"$LOCAL_STACK_DIR/files-kind"
      fake_files_up() {{ :; }}; wait_http() {{ {answers}; }}
      FILES_KIND=fake; (files_up) || true; cat "$LOCAL_STACK_DIR/files-kind"
    """
    assert _sourced(tmp_path, script) == remembered


@pytest.mark.parametrize(("setting", "does"), [("true", "start jobs"), ("false", "stop jobs")])
def test_the_job_runner_can_be_left_out_for_a_tool_that_works_the_queue_itself(tmp_path, setting, does):
    script = 'UI_ENV=(); start() { echo "start $1"; }; stop() { echo "stop $1"; }; jobs_up code'
    assert _sourced(tmp_path, script, LOCAL_STACK_JOBS=setting) == does
