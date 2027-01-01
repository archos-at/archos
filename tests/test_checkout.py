from __future__ import annotations

import importlib
import os
import re
import shutil
import subprocess
import sys
import tomllib
from importlib import metadata
from pathlib import Path

import pytest
import venv_state
import yaml
from repo_files import LISTING
from repo_files import keys_of
from repo_files import named_files
from repo_files import removed_lines
from repo_files import repo_files

ROOT = Path(__file__).resolve().parents[1]
PROJECT = tomllib.loads((ROOT / "pyproject.toml").read_text(encoding="utf-8"))
OUTSIDE_AN_AGENT = {
    key: value for key, value in os.environ.items() if not key.startswith("GIT_") and key != "CLAUDECODE"
}


def run(cwd: Path, *argv: str, **env: str) -> subprocess.CompletedProcess[str]:
    return subprocess.run(argv, cwd=cwd, env={**OUTSIDE_AN_AGENT, **env}, capture_output=True, text=True, check=False)


@pytest.fixture
def checkout(tmp_path: Path) -> Path:
    root = tmp_path / "checkout"
    (root / "scripts").mkdir(parents=True)
    shutil.copy(ROOT / "scripts" / "checkout.sh", root / "scripts")
    (root / "apps" / "workspace" / "scripts").mkdir(parents=True)
    shutil.copy(ROOT / "apps" / "workspace" / "scripts" / "check-install.mjs", root / "apps" / "workspace" / "scripts")
    shutil.copytree(ROOT / "scripts/checkout/git-hooks", root / "scripts/checkout/git-hooks")
    (root / "package.json").write_text("{}")
    (root / ".gitignore").write_text(".venv\nnode_modules\n")
    run(root, "git", "init", "-q")
    run(root, "git", "config", "maintenance.auto", "false")
    run(root, "git", "config", "gc.auto", "0")
    run(root, "git", "config", "user.email", "test@example.com")
    run(root, "git", "config", "user.name", "Test")
    run(root, "git", "add", "-A")
    run(root, "git", "commit", "-qm", "first")
    return root


def launcher(root: Path, *argv: str, **env: str) -> subprocess.CompletedProcess[str]:
    return run(root, "bash", "scripts/checkout.sh", *argv, **env)


def give_a_venv(root: Path, prek: str = "exit 0") -> None:
    (root / ".venv" / "bin").mkdir(parents=True)
    (root / ".venv" / "bin" / "python").symlink_to(sys.executable)
    (root / ".venv" / "bin" / "prek").write_text(f"#!/bin/sh\n{prek}\n")
    (root / ".venv" / "bin" / "prek").chmod(0o755)


def test_a_hook_command_runs_from_the_checkouts_own_venv(checkout):
    give_a_venv(checkout)

    done = launcher(checkout, "run", "sh", "-c", "command -v python")

    assert done.stdout.strip() == str(checkout / ".venv" / "bin" / "python")


def test_a_checkout_without_a_venv_is_refused_with_the_fix(checkout):
    done = launcher(checkout, "run", "python", "-V")

    assert done.returncode == 1
    assert "has no .venv" in done.stderr
    assert "task setup" in done.stderr


def test_a_borrowed_venv_is_refused_with_the_fix(checkout, tmp_path):
    (tmp_path / "other" / "bin").mkdir(parents=True)
    (checkout / ".venv").symlink_to(tmp_path / "other")

    done = launcher(checkout, "run", "python", "-V")

    assert done.returncode == 1
    assert "is a link to" in done.stderr
    assert "task setup" in done.stderr


def test_the_venv_ci_borrows_from_the_runner_image_passes_the_guard(checkout, tmp_path):
    baked = tmp_path / "baked"
    (baked / "bin").mkdir(parents=True)
    (baked / "lib").mkdir()
    (baked / "pyvenv.cfg").write_text("version_info = 3.14.0\n")
    action = yaml.safe_load((ROOT / ".github/actions/setup-python-env/action.yml").read_text(encoding="utf-8"))
    (step,) = [step for step in action["runs"]["steps"] if "/opt/ci/venv" in step.get("run", "")]

    run(checkout, "bash", "-euc", step["run"].replace("/opt/ci/venv", str(baked)), PYTHON_VERSION="3.14.0")

    assert (checkout / ".venv" / "lib").resolve() == baked / "lib"
    assert launcher(checkout, "run", "true").returncode == 0


def test_setup_drops_borrowed_installs_and_leaves_what_they_point_at(checkout, tmp_path):
    other = tmp_path / "other"
    (other / "kept").mkdir(parents=True)
    (checkout / ".venv").symlink_to(other)
    (checkout / "node_modules").symlink_to(other)

    done = launcher(checkout, "own", CHECKOUT_MIN_FREE_MB="0")

    assert done.returncode == 0, done.stderr
    assert not (checkout / ".venv").is_symlink()
    assert not (checkout / "node_modules").is_symlink()
    assert (other / "kept").is_dir()


def test_setup_refuses_a_disk_too_full_to_finish(checkout):
    done = launcher(checkout, "own", CHECKOUT_MIN_FREE_MB="999999999")

    assert done.returncode == 1
    assert "MB free" in done.stderr


def test_the_check_names_every_missing_part_and_changes_nothing(checkout):
    before = sorted(checkout.rglob("*"))

    done = launcher(checkout, "check")

    assert done.returncode == 1
    for part in ("has no .venv", "packages/ifc-spatial-py", "apps/workspace", "agent skills", "pre-commit git hook"):
        assert part in done.stderr
    assert done.stderr.endswith("is not whole. Fix: task setup\n")
    assert sorted(checkout.rglob("*")) == before


def test_a_commit_in_a_worktree_runs_that_worktrees_prek(checkout, tmp_path):
    launcher(checkout, "hooks")
    give_a_venv(checkout, prek="echo main; exit 1")
    worktree = tmp_path / "worktree"
    run(checkout, "git", "worktree", "add", "-q", str(worktree))
    commit = ("git", "commit", "--allow-empty", "-m", "second")

    without = run(worktree, *commit)
    give_a_venv(worktree, prek="echo mine")
    with_own = run(worktree, *commit)

    assert without.returncode != 0
    assert "Fix: task setup" in without.stderr
    assert with_own.returncode == 0
    assert "mine" in with_own.stdout + with_own.stderr


@pytest.mark.parametrize("agent", [{"CLAUDECODE": "1"}, {}], ids=["in an agent session", "with a second worktree"])
def test_a_stash_that_takes_other_writers_edits_is_refused_and_keeps_them(checkout, tmp_path, agent):
    launcher(checkout, "hooks")
    if not agent:
        run(checkout, "git", "worktree", "add", "-q", str(tmp_path / "worktree"))
    (checkout / "package.json").write_text('{"edited": true}')

    refused = run(checkout, "git", "stash", **agent)

    assert refused.returncode != 0
    assert "git show HEAD:" in refused.stderr
    assert "edited" in (checkout / "package.json").read_text()


def test_an_existing_stash_can_still_be_popped(checkout):
    launcher(checkout, "hooks")
    (checkout / "package.json").write_text('{"edited": true}')
    run(checkout, "git", "stash", ALLOW_STASH="1")

    popped = run(checkout, "git", "stash", "pop", CLAUDECODE="1")

    assert popped.returncode == 0, popped.stderr
    assert "edited" in (checkout / "package.json").read_text()


def test_every_local_hook_starts_through_the_launcher_or_node():
    config = yaml.safe_load((ROOT / ".pre-commit-config.yaml").read_text(encoding="utf-8"))
    entries = [hook["entry"] for repo in config["repos"] if repo["repo"] == "local" for hook in repo["hooks"]]

    assert entries
    assert [entry for entry in entries if not entry.startswith(("bash scripts/checkout.sh run ", "node "))] == []


JUDGES_NAMED_FILES = {
    "file-size": "check_file_size",
    "brand-names": "check_brand_names",
    "brand-prose": "check_brand_prose",
    "country-in-code": "check_country_in_code",
    "spec-source-reads": "check_spec_source_reads",
    "spec-env-writes": "check_spec_env_writes",
    "package-surfaces": "check_package_surfaces",
    "legacy-expiry": "check_legacy_expiry",
    "data-flow-register": "check_data_flow_register",
    "english-names": "check_english_names",
    "tool-declarations": "declaration_inputs",
}


@pytest.mark.parametrize(("hook_id", "checker"), sorted(JUDGES_NAMED_FILES.items()))
def test_a_hook_that_judges_named_files_is_handed_every_input_its_verdicts_share(hook_id: str, checker: str):
    config = yaml.safe_load((ROOT / ".pre-commit-config.yaml").read_text(encoding="utf-8"))
    [hook] = [hook for repo in config["repos"] for hook in repo["hooks"] if hook["id"] == hook_id]
    gate = re.compile(hook.get("files", ""))

    assert hook.get("pass_filenames", True) and not hook.get("always_run", False)
    assert hook.get("require_serial", False)
    assert [path for path in (*importlib.import_module(checker).SHARED, LISTING) if not gate.search(path)] == []


@pytest.mark.parametrize(("hook_id", "checker"), sorted(JUDGES_NAMED_FILES.items()))
def test_a_hook_that_judges_named_files_judges_the_whole_tree_when_it_is_handed_all_files(hook_id: str, checker: str):
    config = yaml.safe_load((ROOT / ".pre-commit-config.yaml").read_text(encoding="utf-8"))
    [hook] = [hook for repo in config["repos"] for hook in repo["hooks"] if hook["id"] == hook_id]
    all_files = [path for path in repo_files(ROOT) if re.search(hook.get("files", ""), path)]

    assert all_files
    assert named_files(ROOT, all_files, importlib.import_module(checker).SHARED) is None


def test_pytest_takes_every_workspace_package_from_this_checkout():
    members = PROJECT["tool"]["uv"]["workspace"]["members"]
    on_the_path = PROJECT["tool"]["pytest"]["ini_options"]["pythonpath"]

    assert [member for member in members if f"{member}/src" not in on_the_path] == []


class Installed(metadata.Distribution):
    def __init__(self, files: dict[str, str]):
        self.files_by_name = files

    def read_text(self, filename):
        return self.files_by_name.get(filename)

    def locate_file(self, path):
        return Path(path)


MEMBER = Path("/checkout/packages/agent")
DECLARED = {"name": "agent", "entry-points": {"nat.plugins": {"cards": "agent.cards.register"}}}
CURRENT = "[nat.plugins]\ncards = agent.cards.register\n"


def test_a_package_installed_from_another_checkout_is_named():
    elsewhere = Installed({"direct_url.json": '{"url": "file:///other/packages/agent"}', "entry_points.txt": CURRENT})

    assert "/other/packages/agent" in venv_state.distribution_problem(MEMBER, elsewhere, DECLARED)


def test_an_entry_point_the_install_kept_after_its_module_went_is_named():
    stale = Installed({"entry_points.txt": CURRENT + "pinned = agent.tools.pinned\n"})

    assert "(pinned)" in venv_state.distribution_problem(MEMBER, stale, DECLARED)


def test_a_current_install_has_no_problem():
    current = Installed({"direct_url.json": f'{{"url": "{MEMBER.as_uri()}"}}', "entry_points.txt": CURRENT})

    assert venv_state.distribution_problem(MEMBER, current, DECLARED) is None


def test_the_ratchets_see_a_new_file_before_it_is_staged(checkout, monkeypatch):
    monkeypatch.delenv("GIT_INDEX_FILE", raising=False)
    (checkout / "new.py").write_text("x = 1\n")
    (checkout / "node_modules").mkdir()
    (checkout / "node_modules" / "ignored.py").write_text("x = 1\n")
    (checkout / "package.json").unlink()

    assert repo_files(checkout, "*.py", "package.json") == ["new.py"]


def test_a_commit_is_judged_by_its_own_files(checkout, monkeypatch):
    (checkout / "scratch.py").write_text("x = 1\n")
    monkeypatch.setenv("GIT_INDEX_FILE", str(checkout / ".git" / "index"))

    assert repo_files(checkout, "*.py") == []


def test_a_check_takes_every_verdict_again_when_nothing_or_a_shared_input_is_named(tmp_path):
    (tmp_path / "a.py").write_text("x = 1\n")

    assert named_files(tmp_path, [], ("ci/baseline.json",)) is None
    assert named_files(tmp_path, ["a.py", "ci/baseline.json"], ("ci/baseline.json",)) is None
    assert named_files(tmp_path, ["a.py", LISTING], ()) is None


def test_a_check_judges_the_named_files_that_exist_and_that_it_would_list(tmp_path):
    for name in ("a.py", "apps/b.ts", "apps/c.py"):
        (tmp_path / name).parent.mkdir(parents=True, exist_ok=True)
        (tmp_path / name).write_text("x = 1\n")

    assert named_files(tmp_path, ["apps/c.py", "a.py", "gone.py", "apps/b.ts"], (), "*.py") == ["a.py", "apps/c.py"]
    assert named_files(tmp_path, ["apps/b.ts", "a.py"], (), "apps/") == ["apps/b.ts"]


def test_a_check_reads_the_lines_a_change_removes_deleted_and_moved_files_included(checkout):
    (checkout / "a.py").write_text("kept = 1\n\fdropped = 1\n")
    (checkout / "gone.py").write_text("gone = 1\n")
    (checkout / "moved.py").write_text("moved = 1\n")
    run(checkout, "git", "add", "-A")
    run(checkout, "git", "commit", "-qm", "second")
    (checkout / "a.py").write_text("kept = 1\nadded = 1\n")
    (checkout / "gone.py").unlink()
    run(checkout, "git", "mv", "moved.py", "elsewhere.py")

    removed = removed_lines(checkout, "*.py")

    assert [name for name in ("dropped", "gone = 1", "moved = 1", "kept", "added") if name in removed] == [
        "dropped",
        "gone = 1",
        "moved = 1",
    ]


def test_a_tree_without_a_commit_has_no_removed_lines_to_read(tmp_path):
    run(tmp_path, "git", "init", "-q")

    assert removed_lines(tmp_path) is None


def test_a_baseline_key_is_a_path_and_every_directory_it_sits_in():
    assert keys_of(["a/b/c.py", "top.py"]) == {"a/b/c.py", "a/b/", "a/", "top.py"}


def a_task(tmp_path: Path) -> dict[str, str]:
    bin_dir = tmp_path / "bin"
    bin_dir.mkdir(exist_ok=True)
    (bin_dir / "task").write_text(f'#!/bin/sh\necho "$@" >> "{tmp_path}/task-calls"\n')
    (bin_dir / "task").chmod(0o755)
    return {"PATH": f"{bin_dir}:{os.environ['PATH']}"}


def test_a_fresh_worktree_is_told_to_set_itself_up_and_nothing_is_installed(checkout, tmp_path):
    worktree = tmp_path / "worktree"
    run(checkout, "git", "worktree", "add", "-q", str(worktree))

    done = launcher(worktree, "first-session", **a_task(tmp_path))

    assert done.returncode == 0
    assert "run task setup before tests or a commit" in done.stderr
    assert not (tmp_path / "task-calls").exists()
    assert not (worktree / ".venv").exists()


def test_a_worktree_that_is_set_up_and_the_main_checkout_hear_nothing(checkout, tmp_path):
    worktree = tmp_path / "worktree"
    run(checkout, "git", "worktree", "add", "-q", str(worktree))
    (worktree / ".venv").mkdir()
    (worktree / "apps" / "workspace" / "node_modules").mkdir(parents=True)

    assert launcher(worktree, "first-session").stderr == ""
    assert launcher(checkout, "first-session").stderr == ""


def test_the_cloud_session_hook_installs_everything_setup_check_asks_for():
    checkout = (ROOT / "scripts" / "checkout.sh").read_text(encoding="utf-8")
    hook = (ROOT / ".claude" / "hooks" / "session-start.sh").read_text(encoding="utf-8")
    projects = re.search(r"for dir in (.+?); do\n\s+node ", checkout).group(1).split()
    installed = re.findall(r"^bun_install \S+ (\S+)$", hook, re.MULTILINE)

    assert sorted(installed) == sorted(projects)
    assert "uv sync --project packages/ifc-spatial-py --all-extras" in hook
    assert "publish --no-translate" in hook
    assert "cargo fetch --locked" in hook
