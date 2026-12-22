from __future__ import annotations

import importlib.util
from pathlib import Path

import pytest

SCRIPT = Path(__file__).resolve().parents[1] / "scripts" / "check_doc_paths.py"


@pytest.fixture
def checker(tmp_path, monkeypatch):
    spec = importlib.util.spec_from_file_location("check_doc_paths", SCRIPT)
    module = importlib.util.module_from_spec(spec)
    assert spec.loader is not None
    spec.loader.exec_module(module)
    monkeypatch.setattr(module, "tracked_paths", lambda: {"lib/sample/one.txt", "lib/sample", "lib"})
    monkeypatch.chdir(tmp_path)
    return module


def _index(checker, tmp_path: Path, monkeypatch, row: str) -> list[str]:
    index = tmp_path / "where-is-what.md"
    index.write_text(f"| Thing | Where |\n|---|---|\n| x | {row} |\n", encoding="utf-8")
    monkeypatch.setattr(checker, "INDEX", index)
    errors: list[str] = []
    checker.check(errors)
    return errors


def test_a_tracked_directory_written_with_its_trailing_slash_passes(checker, tmp_path, monkeypatch):
    assert _index(checker, tmp_path, monkeypatch, "`lib/sample/`") == []


def test_a_tracked_directory_written_without_the_slash_passes(checker, tmp_path, monkeypatch):
    assert _index(checker, tmp_path, monkeypatch, "`lib/sample`") == []


def test_a_directory_git_does_not_know_still_fails(checker, tmp_path, monkeypatch):
    errors = _index(checker, tmp_path, monkeypatch, "`lib/missing/`")
    assert len(errors) == 1
    assert "does not exist" in errors[0]


def _scoped(checker, tmp_path: Path, monkeypatch, guide: str, doc: str, baseline: dict[str, int]) -> list[str]:
    monkeypatch.setattr(
        checker,
        "tracked_paths",
        lambda: {"pkg/AGENTS.md", "docs/architecture/a.md", "pkg/common/http.py", "pkg/common", "pkg"},
    )
    (tmp_path / "pkg").mkdir(exist_ok=True)
    (tmp_path / "pkg" / "AGENTS.md").write_text(guide, encoding="utf-8")
    (tmp_path / "docs" / "architecture").mkdir(parents=True, exist_ok=True)
    (tmp_path / "docs" / "architecture" / "a.md").write_text(doc, encoding="utf-8")
    monkeypatch.setattr(checker, "BASELINE", tmp_path / "baseline.json")
    checker.BASELINE.write_text(__import__("json").dumps(baseline), encoding="utf-8")
    errors: list[str] = []
    checker.check_scoped(errors)
    return errors


def test_a_guide_names_files_by_their_tail(checker, tmp_path, monkeypatch):
    assert _scoped(checker, tmp_path, monkeypatch, "Use `common/http.py` and `http.py`.", "", {}) == []


def test_a_renamed_file_in_a_guide_fails(checker, tmp_path, monkeypatch):
    errors = _scoped(checker, tmp_path, monkeypatch, "Use `lib/request-context.ts`.", "", {})

    assert len(errors) == 1 and "lib/request-context.ts" in errors[0]


def test_symbols_and_generated_paths_are_not_claims(checker, tmp_path, monkeypatch):
    guide = "`knowledge/inventory.get_turn_documents` `grid/require-tenant-cache-key` `node_modules/next/dist/docs/`"

    assert _scoped(checker, tmp_path, monkeypatch, guide, "", {}) == []


def test_a_doc_may_keep_its_baseline_but_not_gain_a_dead_path(checker, tmp_path, monkeypatch):
    doc = "`gone/old.py` was removed."

    assert _scoped(checker, tmp_path, monkeypatch, "", doc, {"docs/architecture/a.md": 1}) == []

    errors = _scoped(checker, tmp_path, monkeypatch, "", doc + " See `also/gone.ts`.", {"docs/architecture/a.md": 1})

    assert len(errors) == 1 and "baseline 1" in errors[0]


def _taskfiles(tmp_path: Path) -> None:
    (tmp_path / "tiers").mkdir()
    (tmp_path / "Taskfile.yml").write_text(
        "version: '3'\n"
        "includes:\n"
        "  workspace: {taskfile: tiers/web.yml, flatten: true}\n"
        "  pkg: {taskfile: tiers/pkg.yml}\n"
        "tasks:\n  verify:\n    aliases: [v]\n    cmds: [echo]\n",
        encoding="utf-8",
    )
    (tmp_path / "tiers" / "web.yml").write_text(
        "version: '3'\ntasks:\n  workspace:build:\n    cmds: [echo]\n", encoding="utf-8"
    )
    (tmp_path / "tiers" / "pkg.yml").write_text(
        "version: '3'\ntasks:\n  test:one:\n    cmds: [echo]\n", encoding="utf-8"
    )


def test_task_names_follow_flattened_and_namespaced_includes(checker, tmp_path):
    _taskfiles(tmp_path)
    assert checker.task_names() == {"verify", "v", "workspace:build", "pkg:test:one"}


def test_a_renamed_task_in_a_doc_fails_and_the_current_one_passes(checker, tmp_path):
    _taskfiles(tmp_path)
    declared = checker.task_names()
    doc = "Rerun `task fe:build`, then `task workspace:build -- --all`.\n\n```bash\ntask fe:provision:flags\n```\n"
    assert checker.dead_tasks(doc, declared) == ["fe:build", "fe:provision:flags"]


def test_prose_bare_names_and_wildcards_are_not_dead_tasks(checker, tmp_path):
    _taskfiles(tmp_path)
    declared = checker.task_names()
    doc = "A task is done when `workspace:touch-audit` (deleted) is gone; run `task pkg:test:*`.\n"
    assert checker.dead_tasks(doc, declared) == []


def test_a_file_the_build_writes_is_no_dead_path(checker, tmp_path):
    doc = tmp_path / "guide.md"
    doc.write_text("Rendered from `apps/website/src/data/changelog.json`, or `src/data/changelog.json`.\n")

    assert checker.dead_claims(doc, set()) == []


def test_a_doc_outside_architecture_may_not_gain_a_dead_path(checker, tmp_path, monkeypatch):
    monkeypatch.setattr(checker, "tracked_paths", lambda: {"docs/ux/a.md"})
    monkeypatch.setattr(checker, "BASELINE", tmp_path / "baseline.json")
    (tmp_path / "docs" / "ux").mkdir(parents=True)
    (tmp_path / "docs" / "ux" / "a.md").write_text("See `gone/old.py`.", encoding="utf-8")
    errors: list[str] = []

    checker.check_scoped(errors)

    assert len(errors) == 1 and "docs/ux/a.md" in errors[0]


def test_a_doc_may_not_gain_a_commit_sha(checker, tmp_path, monkeypatch):
    monkeypatch.setattr(checker, "tracked_paths", lambda: {"docs/ux/a.md"})
    monkeypatch.setattr(checker, "COMMITS_BASELINE", tmp_path / "commits.json")
    (tmp_path / "docs" / "ux").mkdir(parents=True)
    doc = tmp_path / "docs" / "ux" / "a.md"
    errors: list[str] = []

    doc.write_text("Fixed in #2131, `deadbeef`, `1234567` px.", encoding="utf-8")
    checker.check_commits(errors)
    assert errors == []

    doc.write_text("Fixed in `56ee3329`.", encoding="utf-8")
    checker.check_commits(errors)
    assert len(errors) == 1 and "#1234" in errors[0]
