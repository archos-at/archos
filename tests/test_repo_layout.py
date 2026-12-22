from __future__ import annotations

import re
import subprocess
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]

TARGET = frozenset(
    {
        ".claude",
        ".devcontainer",
        ".github",
        "apps",
        "ci",
        "configs",
        "contracts",
        "data",
        "deploy",
        "docs",
        "evals",
        "packages",
        "releasenotes",
        "scripts",
        "skills",
        "taskfiles",
        "tests",
    }
)

LEGACY = {}

MOVED = {
    "plans/": "docs/plans, then deleted (#1250, #1252)",
    "docs/superpowers/": "docs/specs, then deleted (#1250, #1252)",
    "frontends/benchmarks/": "evals/ (row 2)",
    "tests/benchmarks/": "evals/ (row 2)",
    "frontends/web/": "apps/site (row 3)",
    "apps/site/": "apps/website, the riso kit to packages/brand/art/riso (corporate design plan, slice 5)",
    "shared/brand/": "packages/brand (row 3)",
    "shared/cards/": "contracts/cards (row 4)",
    "shared/wire/": "contracts/wire (row 4)",
    "sources/": "packages/<distribution> (row 6)",
    "sources/knowledge_layer/": "packages/knowledge-layer (row 6)",
    "sources/ris_adapter/": "packages/ris-adapter (row 6)",
    "sources/tavily_web_search/": "packages/tavily-web-search (row 6)",
    "src/aiq_agent/": "packages/agent/src/aiq_agent (row 8)",
    "tests/aiq_agent/": "packages/agent/tests (row 8)",
    "frontends/aiq_api/": "apps/agent-host (row 7)",
    "apps/backend/": "apps/agent-host (the API package is agent_host)",
    "frontends/ui/": "apps/workspace (row 9)",
    "deploy/entrypoint.py": "apps/agent-host/entrypoint.py (row 7)",
    "docs/adr/": "docs/decisions.md, one row per decision",
    "docs/architecture/": "deleted; the code and its tests say how it works",
    "docs/contributing/": "deleted; AGENTS.md and the checks in ci/checks hold it",
    "docs/audit/": "deleted; a measurement goes in the pull request that acts on it",
    "docs/technical-reference/": "deleted; the code and its tests say how it works",
    "scripts/turn_census/": "evals/turn_census",
    "scripts/check_": "ci/checks",
    "docs/operations/": "docs/deployment",
    "docs/ux/": "deleted; docs/design/design-language.md holds what is judged by eye",
    "deploy/start_web.py": "apps/agent-host/start_web.py (row 7)",
}

HISTORY = (
    ":!docs/decisions.md",
    ":!docs/compliance/compliance-audit-2026-07.md",
    ":!releasenotes/",
    ":!apps/workspace/migrations/",
    ":!.gitleaks.toml",
    ":!tests/.test_durations",
    ":(exclude,glob)apps/workspace/**/*.json",
)


def _at_path_start(path: str) -> str:
    return r"(^|[^[:alnum:]_./-])" + re.escape(path).replace("/", "/")


def _tracked_top_level() -> set[str]:
    listed = subprocess.run(["git", "ls-files", "-z"], cwd=ROOT, check=True, capture_output=True, text=True)
    return {path.split("/", 1)[0] for path in listed.stdout.split("\0") if "/" in path}


def test_every_top_level_directory_is_a_target_or_waiting_for_its_move():
    unknown = sorted(_tracked_top_level() - TARGET - set(LEGACY))

    assert unknown == [], (
        f"new top-level directories {unknown}: add each to TARGET in tests/test_repo_layout.py "
        "if its name says its job (ADR-0145, naming rules), or put it under one that does"
    )


def test_a_legacy_name_leaves_the_list_with_its_move():
    gone = sorted(set(LEGACY) - _tracked_top_level())

    assert gone == [], f"{gone} no longer exist: remove them from LEGACY in tests/test_repo_layout.py"


def test_the_target_and_the_legacy_names_do_not_overlap():
    assert TARGET.isdisjoint(LEGACY)


def test_a_finished_move_leaves_nothing_behind():
    for old, went in MOVED.items():
        tracked = subprocess.run(["git", "ls-files", old], cwd=ROOT, check=True, capture_output=True, text=True)
        assert tracked.stdout == "", f"{old} is tracked again; its contents moved to {went}"


def _names_a_live_directory(file: str, old: str) -> bool:
    return any((ROOT / parent / old).is_dir() for parent in Path(file).parents if parent != Path("."))


def _git_grep(mode: str, patterns: list[str], within: list[str]) -> list[str]:
    expressions = [argument for pattern in patterns for argument in ("-e", pattern)]
    found = subprocess.run(
        ["git", "grep", "-l", mode, *expressions, "--", *within, *HISTORY, ":!tests/test_repo_layout.py"],
        cwd=ROOT,
        check=False,
        capture_output=True,
        text=True,
    )
    return found.stdout.split()


def test_nothing_but_history_names_a_moved_path():
    moved = [path for path in MOVED if path.count("/") > 1]
    candidates = _git_grep("-F", moved, ["."])
    named = {}
    for old in moved if candidates else ():
        found = _git_grep("-E", [_at_path_start(old)], candidates)
        if files := [file for file in found if not _names_a_live_directory(file, old)]:
            named[old] = files

    assert named == {}, f"these still name a moved path; point them at where it went: {named}"


def test_a_moved_path_is_matched_only_where_a_path_starts():
    pattern = re.compile(_at_path_start("tests/benchmarks/").replace("[:alnum:]", "a-zA-Z0-9"))

    assert pattern.search("see tests/benchmarks/test_x.py")
    assert pattern.search("`tests/benchmarks/`")
    assert not pattern.search("sources/knowledge_layer/tests/benchmarks/")
    assert not pattern.search("frontends/ui/tests/benchmarks/")


def test_an_app_relative_name_of_a_live_directory_is_not_a_moved_path():
    assert _names_a_live_directory("apps/workspace/bff/brand.ts", "shared/brand/")
    assert not _names_a_live_directory("docs/design/design-language.md", "shared/brand/")
