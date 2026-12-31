from __future__ import annotations

import importlib.util
import subprocess
import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]
READERS = {"tests/english-names.spec.ts": None, "app/api/authz-coverage.spec.ts": ("apps/workspace/app/api/**",)}


@pytest.fixture(scope="module")
def verify_plan():
    sys.path.insert(0, str(ROOT / "ci"))
    spec = importlib.util.spec_from_file_location("verify_plan", ROOT / "ci" / "verify_plan.py")
    module = importlib.util.module_from_spec(spec)
    sys.modules["verify_plan"] = module
    spec.loader.exec_module(module)
    return module


@pytest.fixture(scope="module")
def filters(verify_plan):
    return verify_plan.load_filters()


def test_every_tier_with_tasks_is_a_filter(verify_plan, filters) -> None:
    assert set(verify_plan.TIER_TASKS) | set(verify_plan.ALSO_RUN) <= set(filters)


def test_every_task_it_names_exists(verify_plan) -> None:
    taskfiles = "".join(path.read_text(encoding="utf-8") for path in (ROOT / "taskfiles").glob("*.yml"))
    taskfiles += (ROOT / "Taskfile.yml").read_text(encoding="utf-8")
    named = {task for tasks in verify_plan.TIER_TASKS.values() for task in tasks}
    named |= {"workspace:test", verify_plan.UI_CHANGED, verify_plan.HARNESS, verify_plan.HARNESS_REACHED}
    named |= {"be:verify:affected"}
    named |= {verify_plan.LINT_ALL, verify_plan.LINT_CHANGED, "be:test:selected"}
    named |= {command.removeprefix("task ") for command in verify_plan.ALSO_RUN.values()}
    missing = sorted(task for task in named if f"\n  {task}:\n" not in taskfiles)
    assert not missing


def test_a_ui_change_runs_the_specs_bun_finds_from_the_merge_base_and_those_that_read_the_tree(
    verify_plan, filters
) -> None:
    decided = verify_plan.plan(["apps/workspace/ui/features/tasks/components/run-ledger.tsx"], filters, READERS)
    assert decided.tasks == (
        "lint:changed",
        "workspace:lint",
        "workspace:types",
        "workspace:blast-radius",
        verify_plan.UI_CHANGED,
    )
    assert decided.ui_specs == ("tests/english-names.spec.ts",)
    run = verify_plan.command("task", verify_plan.dataclasses.replace(decided, merge_base="abc123"))
    assert run[-2:] == ["BASE=abc123", "SPECS=tests/english-names.spec.ts"]


def test_a_product_change_runs_only_the_harness_tests_that_read_what_changed(verify_plan, filters) -> None:
    tests = {"tests/test_repo_layout.py": "files = _run('git ls-files')", "tests/test_ci_workflows.py": "ci.yml"}
    decided = verify_plan.plan(["apps/workspace/ui/features/tasks/components/run-ledger.tsx"], filters, READERS, tests)
    assert decided.tasks[-1] == verify_plan.HARNESS_REACHED
    assert decided.harness_tests == ("tests/test_repo_layout.py",)
    assert verify_plan.command("task", decided)[-1] == "TESTS=tests/test_repo_layout.py"
    assert set(decided.harness_tests) <= set(verify_plan.harness_tests())
    backend = (ROOT / "taskfiles" / "backend.yml").read_text(encoding="utf-8")
    task = backend.split(f"\n  {verify_plan.HARNESS_REACHED}:\n", 1)[1].split("\n\n", 1)[0]
    harness = backend.split(f"\n  {verify_plan.HARNESS}:\n", 1)[1].split("\n\n", 1)[0]
    assert task.split("cmds:", 1)[1].replace("{{.TESTS}}", "{{.HARNESS_TESTS}}") == harness.split("cmds:", 1)[1]


@pytest.mark.parametrize("path", ["ci/pr_selection.py", "ci/verify_plan.py", "releasenotes/notes/x.yaml"])
def test_a_change_to_the_machinery_runs_every_harness_test(verify_plan, filters, path) -> None:
    assert verify_plan.HARNESS in verify_plan.plan([path], filters, READERS, {}).tasks


def test_a_changed_spec_that_reads_the_tree_runs_once_through_bun(verify_plan, filters) -> None:
    decided = verify_plan.plan(["apps/workspace/app/api/authz-coverage.spec.ts"], filters, READERS)
    assert decided.ui_specs == ("tests/english-names.spec.ts",)


def test_the_ui_task_reads_every_variable_the_plan_passes_it(verify_plan) -> None:
    workspace = (ROOT / "taskfiles" / "workspace.yml").read_text(encoding="utf-8")
    task = workspace.split(f"\n  {verify_plan.UI_CHANGED}:\n", 1)[1].split("\n\n", 1)[0]
    decided = verify_plan.Plan(tasks=(verify_plan.UI_CHANGED,), ui_specs=("a.spec.ts",), merge_base="abc123")
    passed = [arg.split("=", 1)[0] for arg in verify_plan.command("task", decided)[4:]]
    assert passed == ["BASE", "SPECS"]
    assert all(f".{name}" in task for name in passed)
    assert "--changed={{shellQuote .BASE}}" in task


def test_the_entrypoint_hands_the_ui_task_its_merge_base(verify_plan, monkeypatch, tmp_path) -> None:
    _diff(verify_plan, monkeypatch, tmp_path, ["apps/workspace/ui/features/tasks/components/run-ledger.tsx"])
    decided = verify_plan.decide(verify_plan.argparse.Namespace(all=False, base="origin/develop"), tmp_path)
    assert "BASE=base" in verify_plan.command("task", decided)


def test_a_change_every_spec_loads_runs_the_whole_ui_suite(verify_plan, filters) -> None:
    decided = verify_plan.plan(["apps/workspace/bunfig.toml"], filters, READERS)
    assert "workspace:test" in decided.tasks
    assert decided.ui_specs == ()


def test_a_backend_change_runs_what_testmon_selects_and_no_ui_suite(verify_plan, filters) -> None:
    tests = {"tests/test_config.py": "load('configs/config_oib_openrouter.yml')"}
    changed = ["packages/agent/src/agent/common/source_kinds.py"]
    assert verify_plan.plan(changed, filters, READERS, tests).tasks == ("lint:changed", "be:verify:affected")


def test_a_change_testmon_cannot_see_runs_the_python_suites_whole(verify_plan, filters) -> None:
    decided = verify_plan.plan(["uv.lock"], filters, READERS, {})
    assert "be:verify:fast" in decided.tasks
    assert "be:verify:affected" not in decided.tasks


def test_test_files_naming_a_changed_input_ride_along(verify_plan, filters) -> None:
    tests = {"tests/test_config.py": "read('apps/files/openapi.json')"}
    decided = verify_plan.plan(["apps/files/openapi.json"], filters, READERS, tests)
    assert decided.py_extra == ("tests/test_config.py",)
    assert "EXTRA_CORE=tests/test_config.py" in verify_plan.command("task", decided)


def test_a_config_only_a_generator_reads_runs_what_holds_the_generator(verify_plan, filters) -> None:
    changed = ["configs/subprocessors/attio.yaml"]
    tests = {"tests/test_subprocessor_pages.py": "REPO_ROOT / 'scripts' / 'generate' / 'subprocessor_pages.py'"}
    code = {"scripts/generate/subprocessor_pages.py": "REGISTRY = ROOT / 'configs' / 'subprocessors' / 'attio.yaml'"}
    decided = verify_plan.plan(changed, filters, READERS, tests, code)
    assert "be:verify:affected" in decided.tasks
    assert decided.py_extra == ("tests/test_subprocessor_pages.py",)
    assert "be:verify:fast" in verify_plan.plan(changed, filters, READERS, tests).tasks


def test_a_script_runs_the_tests_that_reach_it(verify_plan, filters) -> None:
    changed = ["scripts/generate/subprocessor_pages.py"]
    tests = {"tests/test_subprocessor_pages.py": "REPO_ROOT / 'scripts' / 'generate' / 'subprocessor_pages.py'"}
    decided = verify_plan.plan(changed, filters, READERS, tests, runners={changed[0]: ""})
    assert "be:verify:affected" in decided.tasks
    assert decided.py_extra == ("tests/test_subprocessor_pages.py",)
    assert "be:verify:fast" in verify_plan.plan(changed, filters, READERS, tests).tasks


def test_each_suite_runs_the_extra_test_files_under_its_own_roots(verify_plan) -> None:
    extra = ("apps/agent-host/tests/test_a.py", "packages/public-sources/tests/test_b.py", "tests/test_c.py")
    assert verify_plan.by_suite(extra) == {
        "core": ["tests/test_c.py"],
        "api": ["apps/agent-host/tests/test_a.py"],
        "sources": ["packages/public-sources/tests/test_b.py"],
    }
    decided = verify_plan.Plan(tasks=("be:verify:affected",), py_extra=extra)
    run = verify_plan.command("task", decided, testmon=Path("/clone/testmon/key"))
    assert run[-4:] == [
        "EXTRA_CORE=tests/test_c.py",
        "EXTRA_API=apps/agent-host/tests/test_a.py",
        "EXTRA_SOURCES=packages/public-sources/tests/test_b.py",
        "TESTMON_DIR=/clone/testmon/key",
    ]


def test_a_filter_line_is_read_as_ci_reads_it(verify_plan) -> None:
    filters = {"packages": ["packages/*.md"], "backend": ["packages/agent/**"]}
    assert verify_plan.tiers_for(["packages/agent/README.md"], filters) == {"backend"}


def test_a_docs_change_still_runs_the_harness_tests(verify_plan, filters) -> None:
    decided = verify_plan.plan(["docs/user-guides/connect-your-agent.md"], filters, READERS)
    assert decided.tasks == ("lint:changed", "be:test:harness")


@pytest.mark.parametrize("path", ["packages/knowledge-layer/src/knowledge_layer/env.py", "apps/workspace/bff/brand.ts"])
def test_a_product_change_without_a_release_note_says_so_before_the_push(verify_plan, filters, path) -> None:
    note = "releasenotes/notes/x-1.yaml"
    assert any("no release note" in line for line in verify_plan.plan([path], filters, READERS).notes)
    assert not any("no release note" in line for line in verify_plan.plan([path, note], filters, READERS).notes)


def test_every_product_path_the_release_note_check_names_exists(verify_plan) -> None:
    listed = subprocess.run(
        ["git", "ls-files"], cwd=ROOT, check=True, capture_output=True, text=True
    ).stdout.splitlines()
    for pattern in verify_plan.require_release_note.PRODUCT_PATTERNS:
        assert any(pattern.search(path) for path in listed), pattern.pattern


def test_the_root_taskfile_runs_every_tier_whole(verify_plan, filters) -> None:
    decided = verify_plan.plan(["Taskfile.yml"], filters, READERS)
    whole = set(verify_plan.full_plan("x").tasks) - {verify_plan.LINT_ALL}
    assert whole <= set(decided.tasks)


def test_a_change_to_a_gate_outside_verify_names_that_gate(verify_plan, filters) -> None:
    decided = verify_plan.plan(["packages/ifc-spatial-py/pyproject.toml"], filters, READERS)
    assert any("task pkg:test" in note for note in decided.notes)


def test_a_migration_runs_the_tenant_isolation_suite(verify_plan, filters) -> None:
    decided = verify_plan.plan(["apps/workspace/migrations/0001_init.sql"], filters, READERS)
    assert "db:test:rls:if-postgres" in decided.tasks


def test_the_whole_gate_runs_the_tenant_isolation_suite() -> None:
    verify = (ROOT / "Taskfile.yml").read_text(encoding="utf-8").split("\n  verify:\n", 1)[1].split("\n\n", 1)[0]
    assert "db:test:rls:if-postgres" in verify


def test_no_base_runs_everything(verify_plan, monkeypatch) -> None:
    monkeypatch.setattr(verify_plan, "_git", lambda *args: None)
    assert verify_plan.changed_paths("origin/develop") is None


def _diff(verify_plan, monkeypatch, tmp_path, changed: list[str]) -> None:
    monkeypatch.setattr(verify_plan, "merge_base_of", lambda base: "base")
    monkeypatch.setattr(verify_plan, "changed_paths", lambda base: changed)
    monkeypatch.setattr(verify_plan.shared_testmon, "clone_directory", lambda: tmp_path)


def test_the_entrypoint_selects_python_tests_from_the_clones_databases(
    verify_plan, monkeypatch, capsys, tmp_path
) -> None:
    _diff(verify_plan, monkeypatch, tmp_path, ["packages/agent/src/agent/common/source_kinds.py"])
    assert verify_plan.main(["verify_plan.py", "--dry-run"]) == 0
    assert capsys.readouterr().out.strip().endswith("task --parallel --output=group lint:changed be:verify:affected")


def test_an_empty_diff_runs_nothing(verify_plan, monkeypatch, capsys, tmp_path) -> None:
    ran: list[list[str]] = []
    _diff(verify_plan, monkeypatch, tmp_path, [])
    monkeypatch.setattr(verify_plan.subprocess, "run", lambda argv, **kwargs: ran.append(argv))
    assert verify_plan.main(["verify_plan.py"]) == 0
    assert ran == []
    assert "nothing to verify" in capsys.readouterr().out


def test_a_change_lints_the_files_it_touches_and_all_lints_every_file(verify_plan, filters) -> None:
    decided = verify_plan.plan(["docs/README.md", "apps/workspace/bff/brand.ts"], filters, READERS)
    assert decided.lint_files == ("docs/README.md", "apps/workspace/bff/brand.ts")
    assert verify_plan.command("task", decided, lint_list=Path("/tmp/x"))[-1] == "LINT_FILES=/tmp/x"
    repo = (ROOT / "taskfiles" / "repo.yml").read_text(encoding="utf-8")
    changed = repo.split("\n  lint:changed:\n", 1)[1].split("\n\n", 1)[0]
    assert 'run --files0-from "{{.LINT_FILES}}"' in changed
    assert verify_plan.full_plan("x").tasks[0] == verify_plan.LINT_ALL
    whole = repo.split("\n  lint:repo:\n", 1)[1].split("\n\n", 1)[0]
    assert "run --all-files" in whole
    assert "- task: agents:audit" in whole


def test_the_skill_lockfile_is_audited_only_when_a_skill_changes(verify_plan, filters) -> None:
    assert "agents:audit" in verify_plan.plan(["skills/pdf/SKILL.md"], filters, READERS).tasks
    assert "agents:audit" not in verify_plan.plan(["docs/README.md"], filters, READERS).tasks


@pytest.mark.parametrize(
    "root",
    [
        "conftest.py",
        "packages/agent/tests/conftest.py",
        "pyproject.toml",
        "packages/agent/pyproject.toml",
        "uv.lock",
        "taskfiles/backend.yml",
        "scripts/checkout/xdist_workers.py",
        "tests/fixtures/__init__.py",
    ],
)
def test_a_change_to_what_every_python_test_runs_on_runs_every_suite(verify_plan, filters, root) -> None:
    tests = {"tests/test_config.py": "load('configs/config_oib_openrouter.yml')"}
    decided = verify_plan.plan([root], filters, READERS, tests)
    assert "be:verify:fast" in decided.tasks
    assert "be:verify:affected" not in decided.tasks


@pytest.mark.parametrize(
    "root",
    [
        "apps/workspace/package.json",
        "apps/workspace/bun.lock",
        "apps/workspace/bunfig.toml",
        "apps/workspace/tsconfig.json",
        "apps/workspace/config/test-runner/setup.ts",
        "taskfiles/workspace.yml",
    ],
)
def test_a_change_to_what_every_spec_runs_on_runs_the_whole_ui_suite(verify_plan, filters, root) -> None:
    decided = verify_plan.plan([root], filters, READERS)
    assert "workspace:test" in decided.tasks
    assert verify_plan.UI_CHANGED not in decided.tasks


def test_all_runs_what_be_test_and_the_harness_list_cover(verify_plan) -> None:
    backend = (ROOT / "taskfiles" / "backend.yml").read_text(encoding="utf-8")
    fast = backend.split("  be:verify:fast:\n", 1)[1].split("\n\n", 1)[0]
    assert "- task: be:test\n" in fast
    assert "be:test:harness" not in verify_plan.full_plan("x").tasks


def test_python_and_ui_runners_in_parallel_share_the_machine(verify_plan) -> None:
    both = ("be:verify:fast", "workspace:lint", verify_plan.UI_CHANGED)
    assert verify_plan.worker_env(both, 6, {})["PYTEST_XDIST_AUTO_NUM_WORKERS"] == "6"
    assert "PYTEST_XDIST_AUTO_NUM_WORKERS" not in verify_plan.worker_env(("be:verify:fast",), 4, {})
    assert (
        verify_plan.worker_env(both, 4, {"PYTEST_XDIST_AUTO_NUM_WORKERS": "3"})["PYTEST_XDIST_AUTO_NUM_WORKERS"] == "3"
    )


def test_the_tests_leave_the_memory_lint_and_the_infra_suite_take_beside_them(verify_plan) -> None:
    gib = 2**30
    assert verify_plan.memory_for_tests(("be:verify:fast", "workspace:types"), 12 * gib) == 12 * gib
    assert verify_plan.memory_for_tests(("workspace:lint", "infra:test", "workspace:test"), 12 * gib) == 5.5 * gib
    assert verify_plan.memory_for_tests(("workspace:lint", "infra:test"), 2 * gib) == 0


def test_a_dry_run_prints_the_plan_and_runs_nothing(verify_plan, monkeypatch, tmp_path) -> None:
    ran: list[list[str]] = []
    _diff(verify_plan, monkeypatch, tmp_path, ["docs/README.md"])
    monkeypatch.setattr(verify_plan.subprocess, "run", lambda argv, **kwargs: ran.append(argv))
    assert verify_plan.main(["verify_plan.py", "--dry-run"]) == 0
    assert ran == []


def test_a_run_builds_the_release_note_artifacts_before_the_gate(verify_plan, monkeypatch, tmp_path) -> None:
    ran: list[list[str]] = []

    class Done:
        returncode = 0

    def record(argv, **kwargs):
        ran.append(argv)
        return Done()

    _diff(verify_plan, monkeypatch, tmp_path, ["docs/README.md"])
    monkeypatch.setattr(verify_plan.subprocess, "run", record)
    assert verify_plan.main(["verify_plan.py"]) == 0
    assert ran[0] == ["task", verify_plan.PREPARE]
    assert ran[1][:2] == ["task", "--parallel"]
    assert f"\n  {verify_plan.PREPARE}:\n" in (ROOT / "taskfiles" / "repo.yml").read_text(encoding="utf-8")


def test_every_runner_it_shares_cores_between_is_a_task_it_plans(verify_plan) -> None:
    planned = {task for tasks in verify_plan.TIER_TASKS.values() for task in tasks}
    planned |= {"be:verify:affected", verify_plan.HARNESS, verify_plan.HARNESS_REACHED}
    planned |= {"workspace:test", verify_plan.UI_CHANGED}
    assert verify_plan.PYTHON_RUNNERS | verify_plan.UI_RUNNERS <= planned


def test_the_hooks_the_backend_tier_covers_are_skipped_only_when_it_runs(verify_plan) -> None:
    taskfile = (ROOT / "Taskfile.yml").read_text(encoding="utf-8")
    assert f"VERIFY_SKIP: {','.join(verify_plan.BACKEND_COVERS)}\n" in taskfile
    backend = (ROOT / "taskfiles" / "backend.yml").read_text(encoding="utf-8")
    lint = backend.split("\n  be:lint:\n", 1)[1].split("\n\n", 1)[0]
    assert "check ." in lint
    assert "format --check ." in lint
    test_files = verify_plan.pr_selection._python_test_files()
    assert "tests/test_english_names.py" in verify_plan.pr_selection._tree_readers(test_files)
    _, measured, _ = verify_plan.pr_selection._spawners(test_files)
    assert "packages/agent/tests/common/test_tool_declarations.py" in measured
    skipped = verify_plan.lint_env(("lint:changed", "be:verify:affected"), {"SKIP": "docs"})["SKIP"]
    assert skipped == "docs,ruff-check,ruff-format,english-names,tool-declarations"
    assert "SKIP" not in verify_plan.lint_env(("lint:changed", "be:test:harness"), {})


def test_a_renamed_file_counts_where_it_was_and_where_it_went(verify_plan, tmp_path, monkeypatch):
    def git(*args):
        identity = ["-c", "user.name=t", "-c", "user.email=t@t.invalid"]
        subprocess.run(["git", *identity, *args], cwd=tmp_path, check=True, capture_output=True)

    git("init", "-q")
    (tmp_path / "old.ts").write_text("export const kept = 1\n")
    git("add", "-A")
    git("commit", "-qm", "first")
    git("mv", "old.ts", "new.ts")
    monkeypatch.setattr(verify_plan, "ROOT", tmp_path)

    assert verify_plan.changed_paths("HEAD") == ["new.ts", "old.ts"]
