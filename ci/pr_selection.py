#!/usr/bin/env python3

from __future__ import annotations

import ast
import fnmatch
import json
import os
import posixpath
import re
import subprocess
import sys
import tomllib
import urllib.parse
from collections.abc import Callable
from collections.abc import Iterable
from pathlib import Path
from typing import Any

import run_time_inputs
import script_reach
from passed_tiers import available
from passed_tiers import jobs_of
from shared_testmon import RECORDING

ROOT = Path(__file__).resolve().parents[1]
UI = "apps/workspace/"

Get = Callable[[str], Any]

CACHE_PREFIX = f"testmon-{RECORDING}-"

SELECTION = ("ci/pr_selection.py", "ci/run_time_inputs.py")
PY_SELECTION = (*SELECTION, "ci/script_reach.py", "ci/python_imports.py")

PY_FULL = (
    "**/conftest.py",
    "conftest.py",
    "tests/fixtures/*.py",
    "tests/__init__.py",
    "uv.lock",
    "pyproject.toml",
    "**/pyproject.toml",
    "Taskfile.yml",
    "taskfiles/backend.yml",
    ".github/actions/setup-python-env/**",
    ".github/actions/setup-workspace/**",
    ".github/actions/setup-bun/**",
    *PY_SELECTION,
    "scripts/rls-test-db.sh",
    "scripts/rls-test-db/**",
    "contracts/cards/**",
    "contracts/wire/**",
)

PY_TRACKED = (
    "tests/**",
    "apps/agent-host/src/**",
    "apps/agent-host/tests/**",
    "packages/*/src/**",
    "packages/*/tests/**",
    "packages/*/testing/**",
    "evals/**",
)

PY_TEST_ROOTS = ("tests", "apps/agent-host/tests", "packages", "evals")

PY_FIXTURES = "tests/fixtures/"

PY_PACKAGE_SRC = ("apps/agent-host/src/**", "packages/*/src/**", "evals/*/src/**", "evals/*/fixtures/**")

UI_FULL = (
    UI + "package.json",
    UI + "bun.lock",
    UI + "tsconfig*.json",
    UI + "bunfig.toml",
    UI + "next.config.ts",
    UI + "config/test-runner/**",
    UI + "tests/mocks/**",
    UI + "ui/adapters/api/documents-schemas.ts",
    UI + "ui/features/documents/types.ts",
    UI + "bff/upload-screening/policy.ts",
    "Taskfile.yml",
    "taskfiles/workspace.yml",
    ".github/actions/setup-bun/**",
    ".github/actions/setup-workspace/**",
    *SELECTION,
)

RLS_FULL = (
    UI + "migrations/**",
    UI + "backfills/**",
    UI + "bff/db/**",
    UI + "tests/test-utils/**",
    "deploy/postgres/**",
    "scripts/rls-test-db.sh",
    "scripts/rls-test-db/**",
    # A suite starts the code runner, which `bun test --changed` cannot see through the process boundary.
    "apps/code-runner/**",
)

UI_INPUTS = (
    UI + "**",
    "configs/**",
    "contracts/**",
    "scripts/**",
    "packages/agent/src/agent/cards/**",
    "tests/fixtures/**",
    "ci/*.json",
)

UI_SPECS = ("*.spec.ts", "*.spec.tsx", "*.test.ts", "*.test.tsx", "*.spec.mjs")

READS_DISK = re.compile(
    r"""from ['"](?:node:)?fs(?:/promises)?['"]|require\(['"](?:node:)?fs|readdirSync|readFileSync|globSync"""
)
DISK_INPUTS = re.compile(r"^\s*//\s*@disk-inputs:\s*(.+)$", re.MULTILINE)
SPAWNS = re.compile(r"""['"](?:node:)?child_process['"]""")

DiskReaders = dict[str, tuple[str, ...] | None]


def declared_inputs(source: str) -> tuple[str, ...] | None:
    found = DISK_INPUTS.search(source)
    if not found or SPAWNS.search(source):
        return None
    globs = (glob.strip() for glob in found.group(1).split(","))
    return tuple(posixpath.normpath(posixpath.join(UI, glob)).replace("[", "[[]") for glob in globs if glob)


def _matches(path: str, patterns: Iterable[str]) -> bool:
    return any(fnmatch.fnmatchcase(path, pattern) for pattern in patterns)


def _reads(path: str, file: str, text: str) -> bool:
    name = Path(path).name
    if Path(file).name.startswith("test_") and (path in text or name in text):
        return True
    if any(f"{lead}{name}{quote}" in text for lead in ("/", '"', "'") for quote in ('"', "'")):
        return True
    if not path.startswith(PY_FIXTURES):
        return False
    parts = Path(path).parent.relative_to(PY_FIXTURES).parts
    return any(form in text for part in parts for form in (f"fixtures/{part}", f"/{part}/", f"'{part}'", f'"{part}"'))


def declared_python_inputs(source: str) -> tuple[str, ...]:
    if "DISK_INPUTS" not in source:
        return ()
    for node in ast.parse(source).body:
        if isinstance(node, ast.Assign) and any(getattr(t, "id", None) == "DISK_INPUTS" for t in node.targets):
            return tuple(ast.literal_eval(node.value))
    return ()


def _declarers(path: str, test_files: dict[str, str]) -> set[str]:
    return {
        file
        for file, text in test_files.items()
        if Path(file).name.startswith("test_") and _matches(path, declared_python_inputs(text))
    }


def _readers(path: str, test_files: dict[str, str]) -> set[str]:
    words = [Path(path).name]
    if path.startswith(PY_FIXTURES):
        words += Path(path).parent.relative_to(PY_FIXTURES).parts
    return {
        file for file, text in test_files.items() if any(word in text for word in words) and _reads(path, file, text)
    }


SUPPORT_MODULE = re.compile(r"/testing/(?P<module>\w+_testing(?:/\w+)*)\.py$")


def _importers(helper: str, test_files: dict[str, str]) -> set[str] | None:
    match = SUPPORT_MODULE.search(f"/{helper}")
    if not match:
        return None
    dotted = match["module"].replace("/", ".").removesuffix(".__init__")
    package, _, leaf = dotted.rpartition(".")
    spellings = [rf"\b{re.escape(dotted)}\b"]
    if package:
        spellings.append(rf"from\s+{re.escape(package)}\s+import\s+[^\n]*\b{re.escape(leaf)}\b")
    imports = re.compile("|".join(spellings))
    return {file for file, text in test_files.items() if Path(file).name.startswith("test_") and imports.search(text)}


SPAWNS_PYTHON = re.compile(r"\bsys\.executable\b")
MEASURED_CHILD = "packages/agent/tests/testing/agent_testing/measured_child.py"
MEASURES_CHILDREN = re.compile(r"\bagent_testing\.measured_child\b")
READS_THE_TREE = run_time_inputs.LISTS_THE_TREE


def _tree_readers(test_files: dict[str, str]) -> set[str]:
    return {file for file, text in test_files.items() if run_time_inputs.is_test(file) and READS_THE_TREE.search(text)}


def _spawners(test_files: dict[str, str]) -> tuple[set[str], set[str], str | None]:
    spawners: set[str] = set()
    measured: set[str] = set()
    for file, text in test_files.items():
        if file == MEASURED_CHILD:
            continue
        found = spawners if SPAWNS_PYTHON.search(text) else measured if MEASURES_CHILDREN.search(text) else None
        if found is None:
            continue
        if Path(file).name.startswith("test_"):
            found.add(file)
            continue
        importers = _importers(file, test_files)
        if importers is None:
            return set(), set(), file
        found |= importers
    return spawners, measured - spawners, None


def _tests_reading(path: str, test_files: dict[str, str]) -> tuple[set[str], str]:
    named = _readers(path, test_files) | _declarers(path, test_files)
    for helper in sorted(name for name in named if not Path(name).name.startswith("test_")):
        importers = _importers(helper, test_files)
        if not importers:
            return set(), f"{path} is read by {helper}, which no test file connects to it"
        named = (named - {helper}) | importers
    return named, ""


Code = dict[str, str]


def _read_by_the_app(path: str, code: Code | None, runs: tuple[str, ...]) -> str:
    if code is None:
        return f"{path} may be read at run time, and no code was searched"
    found = run_time_inputs.run_time_readers(path, code, runs)
    if found:
        return f"{path} is read at run time by {min(found)}"
    if not run_time_inputs.is_known(path, code):
        return f"{path} is named by no code, so what reads it is unknown"
    return ""


def _tests_of_a_tool(tool: str, test_files: dict[str, str]) -> tuple[set[str], str]:
    named, unconnected = _tests_reading(tool, test_files)
    loading = {
        file
        for file, text in test_files.items()
        if run_time_inputs.is_test(file) and script_reach.names_its_parts(text, tool)
    }
    return named | loading, unconnected


def _tests_of_an_input(path: str, test_files: dict[str, str], code: Code | None) -> tuple[set[str], str]:
    forced = _read_by_the_app(path, code, run_time_inputs.PYTHON_RUNS)
    if forced or code is None:
        return set(), forced
    found = {
        file
        for file, text in test_files.items()
        if run_time_inputs.is_test(file) and run_time_inputs.may_read(text, path)
    }
    for tool in sorted(run_time_inputs.tools(path, code) - set(PY_SELECTION)):
        holding, unconnected = _tests_of_a_tool(tool, test_files)
        if unconnected or not holding:
            return set(), unconnected or f"{path} is read by {tool}, which no test names"
        found |= holding
    for lister in run_time_inputs.tree_listers(code):
        found |= _tests_of_a_tool(lister, test_files)[0]
    return found, ""


def _tests_of_data(path: str, test_files: dict[str, str], code: Code | None) -> tuple[set[str], str]:
    named, unconnected = _tests_reading(path, test_files)
    if unconnected:
        return set(), unconnected
    if run_time_inputs.is_input(path):
        found, forced = _tests_of_an_input(path, test_files, code)
        return named | found, forced
    if not named and path.startswith(PY_FIXTURES):
        return set(), f"{path} is a fixture no test names"
    if not named and _matches(path, PY_PACKAGE_SRC):
        return set(), f"{path} is package data no test names"
    return named, ""


def _is_script(path: str) -> bool:
    return path.endswith(".py") and not _matches(path, PY_TRACKED)


def runners_of(changed: Iterable[str]) -> Code:
    return script_reach.runners() if any(map(_is_script, changed)) else {}


def _tests_of_scripts(changed: list[str], test_files: dict[str, str], runners: Code | None) -> tuple[set[str], str]:
    scripts = [path for path in changed if _is_script(path)]
    if scripts and runners is None:
        return set(), f"{scripts[0]} is Python outside the tested packages, and nothing was searched for what runs it"
    return script_reach.tests_of(scripts, {**(runners or {}), **test_files}, PY_SELECTION)


def decide_python(
    changed: list[str],
    test_files: dict[str, str],
    recorded: bool,
    code: Code | None = None,
    runners: Code | None = None,
) -> tuple[str, list[str], str]:
    if not recorded:
        return "full", [], "no recorded testmon database to select from"
    forced = [path for path in changed if _matches(path, PY_FULL)]
    if forced:
        return "full", [], f"{forced[0]} changes how every test runs"
    extra, unknown = _tests_of_scripts(changed, test_files, runners)
    if unknown:
        return "full", [], unknown
    for path in changed:
        if path.endswith(".py"):
            continue
        named, unknown = _tests_of_data(path, test_files, code)
        if unknown:
            return "full", [], unknown
        extra |= named
    reason = (
        f"{len(changed)} changed files; testmon selects, plus {len(extra)} test files that reach what it cannot see"
    )
    package = [path for path in changed if _matches(path, PY_PACKAGE_SRC)]
    if package:
        spawners, measured, unconnected = _spawners(test_files)
        if unconnected:
            return "full", [], f"{unconnected} runs Python in a subprocess, and no test file connects to it"
        extra |= spawners
        reason += f" and {len(spawners)} that run package code in a subprocess"
        data = [path for path in package if not path.endswith(".py")]
        if data:
            extra |= measured
            reason += f" and {len(measured)} whose measured subprocess may read {data[0]}"
    tree_readers = _tree_readers(test_files) - set(changed)
    if tree_readers:
        extra |= tree_readers
        reason += f" and {len(tree_readers)} that read the whole tracked tree"
    return "select", sorted(extra), reason


def decide_ui(changed: list[str], disk_readers: DiskReaders) -> tuple[str, list[str], str]:
    forced = [path for path in changed if _matches(path, UI_FULL)]
    if forced:
        return "full", [], f"{forced[0]} reaches every spec"
    declared = {glob for inputs in disk_readers.values() if inputs for glob in inputs}
    if not any(_matches(path, UI_INPUTS) or _matches(path, declared) for path in changed):
        return "none", [], "nothing a UI spec reads changed"
    mine = {path.removeprefix(UI) for path in changed if path.startswith(UI)}
    undeclared = {spec for spec, inputs in disk_readers.items() if inputs is None}
    reached = {spec for spec, inputs in disk_readers.items() if inputs and any(_matches(p, inputs) for p in changed)}
    readers = sorted((undeclared | reached) - mine)
    reason = (
        f"{len(mine)} changed UI files for `bun test --changed`, plus {len(reached)} of "
        f"{len(disk_readers) - len(undeclared)} tree-reading specs whose declared inputs changed "
        f"and {len(undeclared)} that declare none"
    )
    return "select", readers, reason


def decide_rls(changed: list[str], disk_readers: DiskReaders, code: Code | None = None) -> tuple[str, str]:
    forced = [path for path in changed if _matches(path, RLS_FULL)]
    if forced:
        return "full", f"{forced[0]} decides what every suite may read"
    for path in filter(run_time_inputs.is_input, changed):
        read = _read_by_the_app(path, code, run_time_inputs.WORKSPACE_RUNS)
        if read:
            return "full", read
    mode, _, reason = decide_ui(changed, disk_readers)
    if mode == "none":
        return "full", "no workspace file to select by"
    return mode, reason


SUITE_ROOTS = {
    "core": ("tests/", "evals/", "packages/agent/tests/"),
    "api": ("apps/agent-host/tests/",),
    "sources": tuple(f"packages/{n}/" for n in ("knowledge-layer", "public-sources", "tavily-web-search")),
}


def tests_to_run_by_name(changed: list[str], test_files: dict[str, str]) -> list[str]:
    found = {path for path in changed if path in test_files} | _tree_readers(test_files)
    for path in changed:
        if not path.endswith(".py"):
            found |= _readers(path, test_files) | _declarers(path, test_files)
    if any(_matches(path, PY_PACKAGE_SRC) for path in changed):
        spawners, measured, _ = _spawners(test_files)
        found |= spawners | measured
    return sorted(path for path in found if run_time_inputs.is_test(path))


def python_jobs(changed: list[str], extra: list[str]) -> list[dict[str, Any]]:
    """testmon selects by Python, so without any the named files are all. The agent host's job always runs."""
    if any(path.endswith((".py", "uv.lock", "pyproject.toml")) for path in changed):
        return [*({"suite": "core", "shard": shard} for shard in (1, 2, 3, 4)), {"suite": "api"}, {"suite": "sources"}]
    named = {suite for suite, roots in SUITE_ROOTS.items() if any(path.startswith(roots) for path in extra)}
    return [{"suite": suite} for suite in SUITE_ROOTS if suite in named | {"api"}]


def _git(*args: str) -> str:
    return subprocess.run(["git", *args], cwd=ROOT, check=True, capture_output=True, text=True).stdout


def _names(*args: str) -> list[str]:
    return [line for line in _git(*args).splitlines() if line]


def _python_test_files() -> dict[str, str]:
    files: dict[str, str] = {}
    for root in PY_TEST_ROOTS:
        for path in (ROOT / root).rglob("*.py"):
            relative = path.relative_to(ROOT).as_posix()
            if root in ("packages", "evals") and "/tests/" not in f"/{relative}" and "/testing/" not in f"/{relative}":
                continue
            if "/.venv/" in f"/{relative}":
                continue
            files[relative] = path.read_text(encoding="utf-8", errors="ignore")
    return files


def _not_run_by_bun(ui: Path) -> tuple[str, ...]:
    config = tomllib.loads((ui / "bunfig.toml").read_text(encoding="utf-8"))
    return tuple(config.get("test", {}).get("pathIgnorePatterns", ()))


def _disk_readers() -> DiskReaders:
    ui = ROOT / UI
    ignored = _not_run_by_bun(ui)
    readers: DiskReaders = {}
    for directory, subdirs, names in os.walk(ui):
        subdirs[:] = [name for name in subdirs if name not in ("node_modules", ".next", "coverage", ".cache")]
        for name in names:
            path = Path(directory, name)
            relative = path.relative_to(ui).as_posix()
            if not _matches(relative, UI_SPECS) or _matches(relative, ignored):
                continue
            source = path.read_text(encoding="utf-8", errors="ignore")
            if READS_DISK.search(source) or DISK_INPUTS.search(source):
                readers[relative] = declared_inputs(source)
    return dict(sorted(readers.items()))


Reference = tuple[list[str], str, str, str]
WORKFLOW = ".github/workflows/ci.yml"
SUITE_JOBS = {
    "py": ("backend", "backend-coverage", "backend-suites", "backend-affected"),
    "ui": ("workspace-test",),
    "rls": ("workspace-rls",),
}


def rewired(before: str, now: str) -> set[str]:
    """The suites whose own job is defined differently: a selection would prove little about the new one."""
    old, new = jobs_of(before), jobs_of(now)
    return {suite for suite, jobs in SUITE_JOBS.items() if any(old.get(job) != new.get(job) for job in jobs)}


def changed_paths(base: str, tested: str) -> list[Reference]:
    def since(commit: str) -> list[str]:
        return _names("diff", "--name-only", "--no-renames", commit, "HEAD")

    merge_base = _git("merge-base", base, "HEAD").strip()
    references = [(since(merge_base), f"the base {merge_base[:12]}", "base", merge_base)]
    if tested and available(tested):
        references.append((since(tested), f"{tested[:12]}, whose tests passed", "green", tested))
    return references


def cheaper(candidates: list[Reference], cost: Callable[[Reference], int]) -> Reference:
    return min(candidates, key=lambda candidate: (cost(candidate), len(candidate[0])))


def changed_since(base: str, chosen: Reference) -> str:
    *_, reference, commit = chosen
    return _git("rev-parse", base).strip() if reference == "base" else commit


def recorded_database(get: Get) -> bool:
    cached_in_the_cluster_which_github_does_not_list = os.environ.get("CI_RUNNER")
    if cached_in_the_cluster_which_github_does_not_list:
        return True
    repo = os.environ.get("GITHUB_REPOSITORY", "")
    query = urllib.parse.urlencode({"key": CACHE_PREFIX, "ref": "refs/heads/develop", "per_page": "1"})
    try:
        return bool(get(f"/repos/{repo}/actions/caches?{query}").get("actions_caches"))
    except Exception as error:  # noqa: BLE001 - a lookup failure means a full run, never a red Plan
        print(f"cache lookup failed ({error}); running the full Python suite", file=sys.stderr)
        return False


USAGE = (
    "usage: pr_selection.py BASE\n"
    "environment (all optional): GITHUB_TOKEN, GITHUB_REPOSITORY, GITHUB_API_URL, TESTED, CI_RUNNER"
)


def main(argv: list[str]) -> int:
    if len(argv) != 2:
        print(USAGE, file=sys.stderr)
        return 2
    token = os.environ.get("GITHUB_TOKEN", "")
    recorded = False
    if token:
        from github_api import github_get

        recorded = recorded_database(github_get(os.environ.get("GITHUB_API_URL", "https://api.github.com"), token))
    test_files, disk_readers = _python_test_files(), _disk_readers()

    workflow = (ROOT / WORKFLOW).read_text(encoding="utf-8")

    references = changed_paths(argv[1], os.environ.get("TESTED", ""))
    touched = {path for paths, *_ in references for path in paths}
    code, runners = run_time_inputs.code_naming(touched), runners_of(touched)

    def full_suites(candidate: Reference) -> int:
        paths, *_, commit = candidate
        redefined = rewired(_git("show", f"{commit}:{WORKFLOW}"), workflow)
        python = "py" in redefined or decide_python(paths, test_files, recorded, code, runners)[0] == "full"
        ui = "ui" in redefined or decide_ui(paths, disk_readers)[0] == "full"
        return python + ui

    chosen = cheaper(references, full_suites)
    changed, since, reference, commit = chosen
    py_mode, py_extra, py_reason = decide_python(changed, test_files, recorded, code, runners)
    ui_mode, ui_specs, ui_reason = decide_ui(changed, disk_readers)
    rls_mode, rls_reason = decide_rls(changed, disk_readers, code)
    redefined = rewired(_git("show", f"{commit}:{WORKFLOW}"), workflow)
    if "py" in redefined:
        py_mode, py_extra, py_reason = "full", [], "the job that runs it changed"
    if "ui" in redefined:
        ui_mode, ui_specs, ui_reason = "full", [], "the job that runs it changed"
    if "rls" in redefined:
        rls_mode, rls_reason = "full", "the job that runs it changed"
    if py_mode == "full":
        py_extra = tests_to_run_by_name(changed, test_files)
    print(f"changes since {since}: {len(changed)} files")
    print(f"python: {py_mode} ({py_reason})")
    print(f"ui: {ui_mode} ({ui_reason})")
    print(f"rls: {rls_mode} ({rls_reason})")
    output = os.environ.get("GITHUB_OUTPUT")
    if output:
        with open(output, "a", encoding="utf-8") as handle:
            handle.write(f"since={since}\nreference={reference}\n")
            handle.write(f"py_mode={py_mode}\npy_extra={json.dumps(py_extra)}\n")
            handle.write(f"py_matrix={json.dumps(python_jobs(changed, py_extra))}\n")
            handle.write(f"ui_mode={ui_mode}\nui_specs={json.dumps(ui_specs)}\n")
            handle.write(f"ui_since={changed_since(argv[1], chosen)}\n")
            handle.write(f"rls_mode={rls_mode}\n")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
