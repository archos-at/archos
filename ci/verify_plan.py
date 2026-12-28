#!/usr/bin/env python3

from __future__ import annotations

import argparse
import dataclasses
import os
import shlex
import subprocess
import sys
import tempfile
import time
from dataclasses import dataclass
from dataclasses import field
from pathlib import Path

import yaml
from wcmatch import glob

sys.path[:0] = [str(Path(__file__).resolve().parent), str(Path(__file__).resolve().parents[1] / "scripts" / "checkout")]

import pr_selection  # noqa: E402 - a sibling script, loaded by path like github_api
import python_imports  # noqa: E402
import require_release_note  # noqa: E402
import run_time_inputs  # noqa: E402
import shared_testmon  # noqa: E402
import xdist_workers  # noqa: E402

ROOT = pr_selection.ROOT
FILTERS = ROOT / ".github" / "filters.yml"
DEFAULT_BASE = "origin/develop"
FLAGS = glob.GLOBSTAR | glob.DOTGLOB

TIER_TASKS: dict[str, tuple[str, ...]] = {
    "backend": ("be:verify:fast",),
    "workspace": ("workspace:lint", "workspace:types", "workspace:blast-radius"),
    "site": ("verify:website:fast",),
    "cms": ("verify:cms",),
    "infra": ("infra:types", "infra:test"),
    "files": ("files:verify:if-rust",),
    "migrations": ("db:test:rls:if-postgres",),
    "skills": ("agents:audit",),
}

ALSO_RUN: dict[str, str] = {
    "packages": "task pkg:test",
    "cms": "task cms:test:db",
    "files": "task files:test:proof",
}

HARNESS = "be:test:harness"
HARNESS_REACHED = "be:test:files"
LINT_ALL = "lint:repo"
LINT_CHANGED = "lint:changed"
SELECTED = "be:verify:affected"
BACKEND_RUNNERS = frozenset({"be:verify:fast", SELECTED})
BACKEND_COVERS = ("ruff-check", "ruff-format", "english-names", "tool-declarations")


UI_CHANGED = "workspace:test:changed"


@dataclass(frozen=True)
class Plan:
    tasks: tuple[str, ...]
    ui_specs: tuple[str, ...] = ()
    py_extra: tuple[str, ...] = ()
    harness_tests: tuple[str, ...] = ()
    lint_files: tuple[str, ...] = ()
    merge_base: str = ""
    notes: tuple[str, ...] = field(default=())


def load_filters(path: Path = FILTERS) -> dict[str, list[str]]:
    return yaml.safe_load(path.read_text(encoding="utf-8"))


def tiers_for(changed: list[str], filters: dict[str, list[str]]) -> set[str]:
    return {
        tier for tier, globs in filters.items() if any(glob.globmatch(path, globs, flags=FLAGS) for path in changed)
    }


def _backend_tasks(
    changed: list[str], test_files: dict[str, str], code: pr_selection.Code | None, runners: pr_selection.Code | None
) -> tuple[str, list[str], str]:
    mode, extra, reason = pr_selection.decide_python(changed, test_files, recorded=True, code=code, runners=runners)
    if mode == "full":
        return "be:verify:fast", [], f"Python suites: whole ({reason})"
    return SELECTED, extra, f"Python suites: what testmon selects ({reason})"


def _ui_tasks(changed: list[str], disk_readers: pr_selection.DiskReaders) -> tuple[list[str], list[str], str]:
    mode, readers, reason = pr_selection.decide_ui(changed, disk_readers)
    if mode == "full":
        return ["workspace:test"], [], f"UI suite: whole ({reason})"
    if mode == "none":
        return [], [], f"UI suite: skipped ({reason})"
    return [UI_CHANGED], readers, f"UI suite: the specs `bun test --changed` finds from the merge base ({reason})"


def harness_tests(backend: Path = ROOT / "taskfiles" / "backend.yml") -> list[str]:
    return yaml.safe_load(backend.read_text(encoding="utf-8"))["vars"]["HARNESS_TESTS"].split()


def _harness_tasks(
    changed: list[str],
    filters: dict[str, list[str]],
    test_files: dict[str, str],
    code: pr_selection.Code | None,
    runners: pr_selection.Code | None,
) -> tuple[list[str], list[str], str]:
    machinery = [path for path in changed if not tiers_for([path], filters) & TIER_TASKS.keys()]
    mode, extra, _ = pr_selection.decide_python(changed, test_files, recorded=True, code=code, runners=runners)
    if machinery or mode == "full":
        return [HARNESS], [], f"harness tests: all ({(machinery or changed)[0]} is in no product tier)"
    tests = harness_tests()
    reached = [path for path in tests if path in extra]
    note = f"harness tests: the {len(reached)} of {len(tests)} that read what changed"
    return ([HARNESS_REACHED] if reached else []), reached, note


def full_plan(reason: str) -> Plan:
    tasks = [task for tier in TIER_TASKS if tier != "skills" for task in TIER_TASKS[tier]]
    return Plan(tasks=(LINT_ALL, *tasks, "workspace:test"), notes=(f"every tier, whole: {reason}",))


def plan(
    changed: list[str],
    filters: dict[str, list[str]],
    disk_readers: pr_selection.DiskReaders,
    test_files: dict[str, str] | None = None,
    code: pr_selection.Code | None = None,
    runners: pr_selection.Code | None = None,
) -> Plan:
    if not changed:
        return Plan(tasks=(), notes=("nothing changed against the base, so there is nothing to verify",))
    hit = tiers_for(changed, filters)
    tasks = [LINT_CHANGED, *(task for tier in TIER_TASKS if tier in hit for task in TIER_TASKS[tier])]
    notes = [f"{len(changed)} changed paths; tiers: {', '.join(sorted(hit & TIER_TASKS.keys())) or 'none'}"]
    ui_specs: list[str] = []
    py_extra: list[str] = []
    harness: list[str] = []
    if "backend" in hit:
        backend, py_extra, note = _backend_tasks(changed, test_files or {}, code, runners)
        tasks[tasks.index("be:verify:fast")] = backend
        notes.append(note)
    if "workspace" in hit:
        ui, ui_specs, note = _ui_tasks(changed, disk_readers)
        tasks += ui
        notes.append(note)
    if "backend" not in hit:
        reached, harness, note = _harness_tasks(changed, filters, test_files or {}, code, runners)
        tasks += reached
        notes.append(note)
    notes += [f"not in verify, and this change touches it: {ALSO_RUN[tier]}" for tier in ALSO_RUN if tier in hit]
    if require_release_note.needs_note(changed) and not any(
        p.startswith(require_release_note.NOTES_PREFIX) for p in changed
    ):
        notes.append("no release note yet: `task release:note -- <slug>`, or the `no-release-note` label")
    return Plan(
        tasks=tuple(tasks),
        ui_specs=tuple(ui_specs),
        py_extra=tuple(py_extra),
        harness_tests=tuple(harness),
        lint_files=tuple(changed),
        notes=tuple(notes),
    )


def import_time_tests(
    changed: list[str], before: python_imports.Source, sources: dict[str, str], testmon: Path
) -> tuple[set[str], str]:
    roots = python_imports.import_roots()
    modules = python_imports.import_time_changes(changed, before, sources, roots)
    if not modules:
        return set(), "no module changed at import time"
    reached, lazy = python_imports.import_time_reach(modules, sources, roots)
    tests = python_imports.tests_among(reached, sources) | shared_testmon.tests_tied_to(testmon, lazy)
    return tests, f"{len(modules)} modules changed at import time; {len(tests)} test files import them"


def with_import_time(decided: Plan, changed: list[str], merge_base: str, testmon: Path) -> Plan:
    if SELECTED not in decided.tasks or not shared_testmon.recorded(testmon):
        return decided
    tests, note = import_time_tests(
        changed, lambda path: _git("show", f"{merge_base}:{path}"), python_imports.tracked_python(), testmon
    )
    extra = tuple(sorted(set(decided.py_extra) | tests))
    return dataclasses.replace(decided, py_extra=extra, notes=(*decided.notes, f"Python suites: {note}"))


def _git(*args: str) -> str | None:
    done = subprocess.run(["git", *args], cwd=ROOT, check=False, capture_output=True, text=True)
    return done.stdout if done.returncode == 0 else None


def merge_base_of(base: str) -> str | None:
    found = _git("merge-base", "HEAD", base)
    return found.strip() if found else None


def changed_paths(base: str) -> list[str] | None:
    merge_base = merge_base_of(base)
    if merge_base is None:
        return None
    diff = _git("diff", "--name-only", "--no-renames", merge_base)
    untracked = _git("ls-files", "--others", "--exclude-standard")
    if diff is None or untracked is None:
        return None
    return sorted(set(diff.split("\n") + untracked.split("\n")) - {""})


def by_suite(files: tuple[str, ...]) -> dict[str, list[str]]:
    return {
        suite: [path for path in files if path.startswith(roots)] for suite, roots in pr_selection.SUITE_ROOTS.items()
    }


def command(task_exe: str, decided: Plan, lint_list: Path | None = None, testmon: Path | None = None) -> list[str]:
    argv = [task_exe, "--parallel", "--output=group", *decided.tasks]
    if UI_CHANGED in decided.tasks:
        argv += [f"BASE={decided.merge_base}", "SPECS=" + " ".join(decided.ui_specs)]
    if decided.py_extra and SELECTED in decided.tasks:
        argv += [f"EXTRA_{suite.upper()}=" + " ".join(files) for suite, files in by_suite(decided.py_extra).items()]
    if HARNESS_REACHED in decided.tasks:
        argv.append("TESTS=" + " ".join(decided.harness_tests))
    if lint_list is not None and LINT_CHANGED in decided.tasks:
        argv.append(f"LINT_FILES={lint_list}")
    if testmon is not None and SELECTED in decided.tasks:
        argv.append(f"TESTMON_DIR={testmon}")
    return argv


PREPARE = "release:artifacts:present"
PYTHON_RUNNERS = frozenset({"be:verify:fast", SELECTED, HARNESS, HARNESS_REACHED})
UI_RUNNERS = frozenset({"workspace:test", UI_CHANGED})
PEAK_BYTES_BESIDE_THE_TESTS = {"workspace:lint": 4 * 2**30, "infra:test": 5 * 2**29}


def lint_env(tasks: tuple[str, ...], environ: dict[str, str]) -> dict[str, str]:
    if not BACKEND_RUNNERS & set(tasks):
        return dict(environ)
    skipped = [name for name in environ.get("SKIP", "").split(",") if name]
    return {**environ, "SKIP": ",".join(dict.fromkeys([*skipped, *BACKEND_COVERS]))}


def worker_env(tasks: tuple[str, ...], beside_the_ui: int, environ: dict[str, str]) -> dict[str, str]:
    if "PYTEST_XDIST_AUTO_NUM_WORKERS" in environ or not (PYTHON_RUNNERS & set(tasks) and UI_RUNNERS & set(tasks)):
        return dict(environ)
    return {**environ, "PYTEST_XDIST_AUTO_NUM_WORKERS": str(beside_the_ui)}


def memory_for_tests(tasks: tuple[str, ...], free_bytes: int) -> int:
    return max(0, free_bytes - sum(PEAK_BYTES_BESIDE_THE_TESTS.get(task, 0) for task in tasks))


def decide(args: argparse.Namespace, testmon: Path) -> Plan:
    if args.all:
        return full_plan("--all")
    merge_base = merge_base_of(args.base)
    changed = changed_paths(args.base)
    if merge_base is None or changed is None:
        return full_plan(f"no merge base with {args.base} (git fetch origin develop, or pass --base)")
    decided = plan(
        changed,
        load_filters(),
        pr_selection._disk_readers(),
        pr_selection._python_test_files(),
        run_time_inputs.code_naming(changed),
        pr_selection.runners_of(changed),
    )
    return with_import_time(dataclasses.replace(decided, merge_base=merge_base), changed, merge_base, testmon)


def run(task_exe: str, decided: Plan, testmon: Path) -> int:
    prepared = subprocess.run([task_exe, PREPARE], cwd=ROOT, check=False)
    if prepared.returncode != 0:
        return prepared.returncode
    if SELECTED in decided.tasks:
        shared_testmon.keep(testmon, time.time())
        if not shared_testmon.recorded(testmon):
            print(f"verify:fast: no testmon database for these packages yet: this run records one in {testmon}")
    memory = memory_for_tests(decided.tasks, xdist_workers.free_memory())
    beside_the_ui = xdist_workers.workers_beside_the_ui(os.cpu_count() or 1, memory)
    env = lint_env(decided.tasks, worker_env(decided.tasks, beside_the_ui, dict(os.environ)))
    with tempfile.NamedTemporaryFile("w", encoding="utf-8", prefix="verify-fast-", suffix=".files") as listing:
        listing.write("".join(f"{path}\0" for path in decided.lint_files if (ROOT / path).exists()))
        listing.flush()
        argv = command(task_exe, decided, Path(listing.name), testmon)
        return subprocess.run(argv, cwd=ROOT, check=False, env=env).returncode


def main(argv: list[str]) -> int:
    parser = argparse.ArgumentParser(
        description="Run the part of the local gate a change can break: `task verify:fast`."
    )
    parser.add_argument("--all", action="store_true", help="run every tier whole")
    parser.add_argument("--dry-run", action="store_true", help="print the plan and stop")
    parser.add_argument("--base", default=DEFAULT_BASE, help="the ref to diff against (its merge base with HEAD)")
    parser.add_argument("--task", default="task", help="the go-task executable")
    args = parser.parse_args(argv[1:])

    testmon = shared_testmon.clone_directory()
    decided = decide(args, testmon)
    for note in decided.notes:
        print(f"verify:fast: {note}")
    if not decided.tasks:
        return 0
    print("verify:fast: " + shlex.join(command(args.task, decided)[: 3 + len(decided.tasks)]), flush=True)
    if args.dry_run:
        return 0
    return run(args.task, decided, testmon)


if __name__ == "__main__":
    sys.exit(main(sys.argv))
