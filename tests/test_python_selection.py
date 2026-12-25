from __future__ import annotations

import importlib.util
import os
import re
import subprocess
import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]
BACKEND = (ROOT / "taskfiles" / "backend.yml").read_text(encoding="utf-8")

LIMITS = "LIMIT = 12\n\n\ndef share(value):\n    return value if 0 <= value <= 1 else None\n"
PROJECT = {
    "pytest.ini": "[pytest]\npythonpath = .\n",
    "limits.py": LIMITS,
    "halves.py": "from limits import share\n\n\ndef half(value):\n    return share(value / 2)\n",
    "lazy.py": "def limit():\n    from limits import LIMIT\n\n    return LIMIT\n",
    "test_limits.py": (
        "from limits import share\n\n\ndef test_one():\n    assert share(0.5)\n\n\n"
        "def test_two():\n    assert share(0.25)\n"
    ),
    "test_halves.py": "from halves import half\n\n\ndef test_half():\n    assert half(1) == 0.5\n",
    "test_reads_the_limit.py": "from limits import LIMIT\n\n\ndef test_limit():\n    assert LIMIT > 10\n",
    "test_lazy.py": "from lazy import limit\n\n\ndef test_lazy():\n    assert limit() > 10\n",
    "test_other.py": "def test_other():\n    assert True\n",
}


def _load(name: str):
    sys.path.insert(0, str(ROOT / "ci"))
    spec = importlib.util.spec_from_file_location(name, ROOT / "ci" / f"{name}.py")
    module = importlib.util.module_from_spec(spec)
    sys.modules[name] = module
    spec.loader.exec_module(module)
    return module


@pytest.fixture(scope="module")
def imports():
    return _load("python_imports")


@pytest.fixture(scope="module")
def shared():
    return _load("shared_testmon")


def _trace_env() -> dict[str, str]:
    value = re.search(r"^  TESTMON_TRACE: (\S+)$", BACKEND, re.MULTILINE).group(1)
    name, _, setting = value.partition("=")
    return {name: setting}


def _testmon(project: Path, data: Path) -> set[str]:
    env = {**os.environ, **_trace_env(), "TESTMON_DATAFILE": str(data)}
    done = subprocess.run(
        [sys.executable, "-m", "pytest", "-p", "no:xdist", "-p", "no:cacheprovider", "--testmon-forceselect", "-rA"],
        cwd=project,
        env=env,
        capture_output=True,
        text=True,
        check=False,
    )
    assert done.returncode in (0, 5), done.stdout + done.stderr
    return {line.split()[1] for line in done.stdout.splitlines() if line.startswith("PASSED ")}


@pytest.fixture
def project(tmp_path: Path) -> Path:
    for name, text in PROJECT.items():
        (tmp_path / name).write_text(text, encoding="utf-8")
    return tmp_path


def test_the_selection_records_what_it_runs_with_the_recordings_tracer() -> None:
    selected = BACKEND.split("\n  be:test:selected:\n", 1)[1].split("\n\n", 1)[0]
    assert "'{{.TESTMON_TRACE}} TESTMON_DATAFILE=" in selected
    assert "--testmon-forceselect" in selected
    assert "--testmon-nocollect" not in selected


def test_a_changed_function_runs_every_test_that_ran_it_and_no_other(project: Path, shared) -> None:
    data = project / ".testmondata"
    assert len(_testmon(project, data)) == 6
    tied = shared.tests_tied_to_database(data, {"limits.py"})
    assert {"test_limits.py", "test_halves.py"} <= tied
    (project / "limits.py").write_text(LIMITS.replace("0 <= value <= 1", "0.0 <= value <= 1.0"), encoding="utf-8")
    assert _testmon(project, data) == {
        "test_limits.py::test_one",
        "test_limits.py::test_two",
        "test_halves.py::test_half",
    }


CHILD = "from agent_testing.measured_child import measured_once, run_python\n\n\n@measured_once\ndef child():\n    "
CHILD_RAN = {
    "pytest.ini": f"[pytest]\npythonpath = . {ROOT / 'packages' / 'agent' / 'tests' / 'testing'}\n",
    "lib.py": "def used():\n    return 1\n\n\ndef unused():\n    return 2\n",
    "test_child.py": (
        CHILD
        + "return run_python(['-c', 'import lib; print(lib.used())'], check=True, capture_output=True).stdout\n\n\n"
        "def test_first():\n    assert child() == b'1\\n'\n\n\ndef test_second():\n    assert child() == b'1\\n'\n"
    ),
}


def test_a_test_is_tied_to_what_its_measured_child_ran_and_to_nothing_else(tmp_path: Path) -> None:
    for name, text in CHILD_RAN.items():
        (tmp_path / name).write_text(text, encoding="utf-8")
    data, lib, both = (
        tmp_path / ".testmondata",
        tmp_path / "lib.py",
        {"test_child.py::test_first", "test_child.py::test_second"},
    )
    assert _testmon(tmp_path, data) == both
    lib.write_text(CHILD_RAN["lib.py"].replace("return 2", "return 3"), encoding="utf-8")
    assert _testmon(tmp_path, data) == set()
    lib.write_text(CHILD_RAN["lib.py"].replace("return 1", "return 0 + 1"), encoding="utf-8")
    assert _testmon(tmp_path, data) == both


def test_a_change_at_import_time_reaches_every_test_that_imports_the_module(project: Path, imports, shared) -> None:
    data = project / ".testmondata"
    _testmon(project, data)
    sources = {path.name: path.read_text(encoding="utf-8") for path in project.glob("*.py")}
    changed = {**sources, "limits.py": LIMITS.replace("LIMIT = 12", "LIMIT = 13")}
    modules = imports.import_time_changes(["limits.py"], sources.get, changed, ["."])
    assert modules == {"limits"}
    reached, lazy = imports.import_time_reach(modules, changed, ["."])
    assert imports.tests_among(reached, changed) == {"test_limits.py", "test_halves.py", "test_reads_the_limit.py"}
    assert lazy == {"lazy.py"}
    assert shared.tests_tied_to_database(data, lazy) == {"test_lazy.py"}


def test_a_test_another_checkout_recorded_is_not_asked_for_here(project: Path, shared) -> None:
    _testmon(project, shared.database(project, "core"))
    assert shared.tests_tied_to(project, {"halves.py", "lazy.py"}, project) == {"test_halves.py", "test_lazy.py"}
    (project / "test_lazy.py").unlink()
    assert shared.tests_tied_to(project, {"halves.py", "lazy.py"}, project) == {"test_halves.py"}


def test_a_change_inside_a_function_is_not_an_import_time_change(imports) -> None:
    edited = LIMITS.replace("0 <= value <= 1", "0.0 <= value <= 1.0")
    assert imports.import_time_shape(LIMITS) == imports.import_time_shape(edited)
    assert imports.import_time_shape(LIMITS) != imports.import_time_shape(LIMITS.replace("12", "13"))
    assert imports.import_time_shape(LIMITS) != imports.import_time_shape(LIMITS.replace("(value)", "(value=0)"))


def test_a_new_or_deleted_module_counts_as_changed_at_import_time(imports) -> None:
    assert imports.import_time_changes(["new.py"], lambda path: None, {"new.py": "X = 1\n"}, ["."]) == {"new"}
    assert imports.import_time_changes(["gone.py"], lambda path: "X = 1\n", {}, ["."]) == {"gone"}


def test_imports_only_for_type_checking_do_not_run_at_import_time(imports) -> None:
    source = "from typing import TYPE_CHECKING\n\nif TYPE_CHECKING:\n    import heavy\n\nimport light\n"
    now, later = imports.imports(source, "pkg.mod", is_package=False)
    assert "light" in now
    assert "heavy" not in now | later


def test_a_relative_import_names_its_package_module(imports) -> None:
    now, _ = imports.imports("from .sibling import name\nfrom .. import top\n", "pkg.sub.mod", is_package=False)
    assert {"pkg.sub.sibling", "pkg.sub.sibling.name", "pkg.top"} <= now


def test_a_module_is_named_from_the_longest_root_it_sits_under(imports) -> None:
    roots = imports.import_roots()
    assert imports.module_name("packages/agent/src/agent/common/answer_places.py", roots) == (
        "agent.common.answer_places"
    )
    assert imports.module_name("tests/conftest.py", roots) == "tests.conftest"


@pytest.mark.parametrize(
    ("module", "file"),
    [
        ("agent.common.answer_places", "packages/agent/src/agent/common/answer_places.py"),
        ("agent.common", "packages/agent/src/agent/common/__init__.py"),
        ("tests.test_python_selection", "tests/test_python_selection.py"),
        ("json", None),
    ],
)
def test_a_module_is_found_in_the_file_it_is_named_from(imports, module: str, file: str | None) -> None:
    assert imports.module_file(module, imports.import_roots()) == file


def test_every_worktree_of_a_clone_shares_one_directory_per_package_set(shared, tmp_path: Path) -> None:
    one = shared.directory_for(tmp_path, "pytest 9.0", "3.14.10")
    assert one == shared.directory_for(tmp_path, "pytest 9.0", "3.14.10")
    assert one != shared.directory_for(tmp_path, "pytest 9.1", "3.14.10")
    assert one != shared.directory_for(tmp_path, "pytest 9.0", "3.14.11")
    assert one.parent == tmp_path / "testmon"


def test_a_database_recorded_another_way_is_never_read(shared, tmp_path: Path, monkeypatch) -> None:
    one = shared.directory_for(tmp_path, "pytest 9.0", "3.14.10")
    monkeypatch.setattr(shared, "RECORDING", "parent-only")
    assert one != shared.directory_for(tmp_path, "pytest 9.0", "3.14.10")


def test_the_directory_is_the_clones_whichever_worktree_asks(shared) -> None:
    common = subprocess.run(
        ["git", "rev-parse", "--path-format=absolute", "--git-common-dir"],
        cwd=ROOT,
        check=True,
        capture_output=True,
        text=True,
    ).stdout.strip()
    assert shared.clone_directory().parent == Path(common) / "testmon"


def test_a_directory_unused_for_two_weeks_is_removed(shared, tmp_path: Path) -> None:
    current, stale, recent = (tmp_path / "testmon" / name for name in ("current", "stale", "recent"))
    for directory in (stale, recent):
        directory.mkdir(parents=True)
    now = 10 * 86400 * shared.KEPT_DAYS
    os.utime(stale, (now - 86400 * (shared.KEPT_DAYS + 1),) * 2)
    os.utime(recent, (now - 86400,) * 2)
    shared.keep(current, now)
    assert sorted(path.name for path in (tmp_path / "testmon").iterdir()) == ["current", "recent"]


def test_the_databases_it_reads_are_the_ones_the_suites_write(shared, tmp_path: Path) -> None:
    selected = BACKEND.split("\n  be:test:selected:\n", 1)[1].split("\n\n", 1)[0]
    assert 'TESTMON_DATAFILE="{{.TESTMON_DIR}}/.testmondata-{{.SUITE}}"' in selected
    assert shared.database(tmp_path, "core") == tmp_path / ".testmondata-core"
    affected = BACKEND.split("\n  be:verify:affected:\n", 1)[1].split("\n\n", 1)[0]
    assert sorted(re.findall(r"SUITE: (\w+),", affected)) == sorted(shared.SUITES)
    assert not shared.recorded(tmp_path)
    for suite in shared.SUITES:
        shared.database(tmp_path, suite).write_text("")
    assert shared.recorded(tmp_path)
