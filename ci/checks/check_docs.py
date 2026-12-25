#!/usr/bin/env python3
"""Hold every Markdown page to the tree, and keep the docs to what the code cannot say."""

from __future__ import annotations

import re
import subprocess
import sys
from pathlib import Path
from pathlib import PurePosixPath

import yaml

DECISIONS = "docs/decisions.md"
PAGES = frozenset(
    {
        DECISIONS,
        "docs/README.md",
        "docs/database/schema.md",
        "docs/design/design-language.md",
        "docs/design/ux-scorecard.md",
        "docs/observability/debug-a-failed-rollout.md",
        "docs/user-guides/connect-your-agent.md",
    }
)
PAGE_DIRS = ("docs/compliance/", "docs/deployment/")
DATED = re.compile(r"\d{4}-\d{2}")
DATED_DIR = "docs/compliance/"

GUIDE = "AGENTS.md"
GUIDE_BYTES = 2_500
PAGE_BYTES = 20_000
OVER_BUDGET = frozenset(
    {
        DECISIONS,
        "VISION.md",
        "docs/compliance/dpa-subprocessor-annex.md",
        # Recovery procedures: cut to a budget once, they lost the paragraphs between the commands.
        "docs/deployment/kubernetes.md",
        "docs/deployment/qdrant-runbook.md",
        "evals/turn_census/north-star-answers.md",
    }
)

GENERATED = ("node_modules/", ".claude/", ".agents/", "apm_modules/", ".venv/")
NOT_OURS = ("releasenotes/", "apps/website/src/content/")
RUNTIME_TEXT = re.compile(r"(^|/)(prompts|door|fixtures|test-support)/|/document-design/|/tools/documents/")

RETIRED = re.compile(r"\b(\d{4})\b(?: → (\d{4}))?")
NAMES_PAGES_FREELY = (
    ":!releasenotes",
    ":!apps/workspace/migrations",
    ":!tests",
    ":!*/tests/*",
    ":!*.spec.*",
    ":!ci/*baseline*",
)

FENCE = re.compile(r"\s*(```|~~~)")
HEADING = re.compile(r"(#{1,6}) ")
LINK = re.compile(r"\[[^\]]*\]\(([^)#\s]+)(?:#[^)]*)?\)")
SPAN = re.compile(r"`([^`\n]+)`")
PATH_SHAPE = re.compile(r"^[A-Za-z0-9._\-/\[\]]+$")
NAMED_PAGE = re.compile(r"(?<![/\w.-])docs/[A-Za-z0-9_./-]+\.md\b")
PAGE_NAME = re.compile(r"(?<![\w./-])[a-z][\w-]*\.md\b")
SUFFIXES = (".py", ".ts", ".tsx", ".mjs", ".js", ".md", ".sql", ".yml", ".yaml", ".sh", "/")
WORKAROUNDS = re.compile(r"^#+ .*\bgotchas?\b", re.IGNORECASE | re.MULTILINE)
TASK = re.compile(r"\btask ([a-z0-9][\w.-]*(?::[\w.-]+)+)")
ADR = re.compile(r"\bADR-(\d{4})\b")
ROW = re.compile(r"^\| (\d{4}) \|", re.MULTILINE)
YAML_LOADER = getattr(yaml, "CSafeLoader", yaml.SafeLoader)


def tracked_files() -> set[str]:
    out = subprocess.run(["git", "ls-files", "-z"], capture_output=True, text=True, check=True).stdout
    return {path for path in out.split("\0") if path and Path(path).exists()}


def with_directories(files: set[str]) -> set[str]:
    paths = files | {"."}
    for file in files:
        parent = file.rpartition("/")[0]
        while parent and parent not in paths:
            paths.add(parent)
            parent = parent.rpartition("/")[0]
    return paths


def tails(paths: set[str]) -> set[str]:
    return {"/".join(parts[i:]) for path in paths for parts in [path.split("/")] for i in range(len(parts))}


def check_page_belongs(files: set[str]) -> list[str]:
    errors = []
    for path in sorted(f for f in files if f.startswith("docs/")):
        if path not in PAGES and not path.startswith(PAGE_DIRS):
            errors.append(
                f"{path}: a new page. Say it in a name, a type, a test or a check; if none can hold it, add the "
                "page to PAGES in ci/checks/check_docs.py and say in the pull request why."
            )
        elif DATED.search(PurePosixPath(path).name) and not path.startswith(DATED_DIR):
            errors.append(f"{path}: a dated record. Put it in the pull request that acts on it.")
    return errors


def check_budget(path: str, size: int) -> list[str]:
    limit = GUIDE_BYTES if path == GUIDE else PAGE_BYTES
    if path in OVER_BUDGET or size <= limit:
        return []
    return [
        f"{path}: {size} bytes, over {limit}. Delete what the code, a test or a check already says, then what no "
        "reader would get wrong without it."
    ]


def check_whole(path: str, text: str) -> list[str]:
    errors, before, fenced = [], None, False
    for number, line in enumerate([*text.splitlines(), "# end"], 1):
        if FENCE.match(line):
            fenced = not fenced
            before = (number, 0, "")
            continue
        if fenced or not line.strip():
            continue
        level = len(HEADING.match(line)[1]) if HEADING.match(line) else 0
        if before and level:
            if before[1] >= level:
                errors.append(f"{path}:{before[0]}: a heading with nothing under it. Write the section or delete it.")
            elif before[2].rstrip().endswith(":"):
                errors.append(f"{path}:{before[0]}: announces something that does not follow. Restore or reword it.")
        before = (number, level, line)
    return errors


def check_one_guide(files: set[str]) -> list[str]:
    return [
        f"{path}: a guide beside the root one. Agents with folder guides scored lower than with {GUIDE} alone: "
        "make the rule a test, a type or a lint, or say it at the code it is about."
        for path in sorted(files)
        if PurePosixPath(path).name == GUIDE and path != GUIDE
    ]


def check_guide_loads(path: str, files: set[str]) -> list[str]:
    bridge = PurePosixPath(path).with_name("CLAUDE.md").as_posix()
    if bridge in files and "@AGENTS.md" in Path(bridge).read_text(encoding="utf-8").splitlines():
        return []
    return [f"{path}: Claude Code reads only CLAUDE.md. Commit {bridge} with the line '@AGENTS.md'."]


def check_workarounds(path: str, text: str) -> list[str]:
    if not WORKAROUNDS.search(text):
        return []
    return [f"{path}: a list of gotchas. Fix each cause, or make it a check that names the fix; then drop the heading."]


def check_links(path: str, text: str, paths: set[str]) -> list[str]:
    errors = []
    for target in LINK.findall(text):
        if target.startswith(("http://", "https://", "mailto:")) or "<" in target:
            continue
        parts: list[str] = []
        for part in (PurePosixPath(path).parent / target).parts:
            if part == ".." and parts:
                parts.pop()
            elif part != ".":
                parts.append(part)
        if "/".join(parts) not in paths:
            errors.append(f"{path}: dead link ({target}).")
    return errors


def check_paths(path: str, text: str, known: set[str]) -> list[str]:
    errors = []
    for span in dict.fromkeys(SPAN.findall(text)):
        is_path = PATH_SHAPE.match(span) and "/" in span.rstrip("/") and span.endswith(SUFFIXES)
        if not is_path or span.startswith(("/", ".", *GENERATED)):
            continue
        if span.rstrip("/") not in known:
            errors.append(f"{path}: `{span}` names nothing in the tree. Fix it or drop it.")
    for page in dict.fromkeys(PAGE_NAME.findall(LINK.sub("", text))):
        if page not in known:
            errors.append(f"{path}: {page} is no page here. Say what it said, or drop the pointer.")
    return errors


def task_names(taskfile: Path = Path("Taskfile.yml"), prefix: str = "") -> set[str]:
    data = yaml.load(taskfile.read_text(encoding="utf-8"), Loader=YAML_LOADER) or {}
    names: set[str] = set()
    for name, body in (data.get("tasks") or {}).items():
        aliases = body.get("aliases", []) if isinstance(body, dict) else []
        names.update(prefix + alias for alias in [name, *aliases])
    for key, include in (data.get("includes") or {}).items():
        spec = include if isinstance(include, dict) else {"taskfile": include}
        nested = prefix if spec.get("flatten") else f"{prefix}{key}:"
        names |= task_names(taskfile.parent / spec["taskfile"], nested)
    return names


def check_tasks(path: str, text: str, tasks: set[str]) -> list[str]:
    return [
        f"{path}: `task {name}` does not exist (`task --list-all`)."
        for name in sorted(set(TASK.findall(text)) - tasks)
        if not any(task.startswith(name + ":") for task in tasks)
    ]


def decision_numbers(text: str) -> tuple[set[str], dict[str, str], list[str]]:
    table, _, retired = text.partition("## No longer in force")
    rows = ROW.findall(table)
    errors = [f"{DECISIONS}: {n} is out of order or doubled." for before, n in zip(rows, rows[1:]) if n <= before]
    return set(rows), dict(RETIRED.findall(retired)), errors


def check_cited_decisions(known: set[str], retired: dict[str, str]) -> list[str]:
    cited = subprocess.run(
        [
            "git",
            "grep",
            "-oIE",
            r"ADR-[0-9]{4}\b",
            "--",
            ".",
            ":!releasenotes",
            ":!apps/workspace/migrations",
            ":!tests",
        ],
        capture_output=True,
        text=True,
        check=False,
    ).stdout
    first: dict[str, str] = {}
    for line in cited.splitlines():
        file, _, number = line.rpartition(":ADR-")
        if number not in known and file != DECISIONS:
            first.setdefault(number, file)
    return [
        f"{file}: ADR-{number} is no longer in force; cite ADR-{retired[number]}."
        if retired.get(number)
        else f"{file}: ADR-{number} has no row in force in {DECISIONS}."
        for number, file in sorted(first.items())
    ]


def check_named_pages(files: set[str]) -> list[str]:
    lines = subprocess.run(
        ["git", "grep", "-nIF", "docs/", "--", ".", *NAMES_PAGES_FREELY],
        capture_output=True,
        encoding="utf-8",
        errors="replace",
        check=False,
    ).stdout
    errors = []
    known = tails(files)
    for line in filter(None, lines.split("\n")):
        file, number, text = line.split(":", 2)
        for page in NAMED_PAGE.findall(text):
            if page not in known and not DATED.search(file):
                errors.append(f"{file}:{number}: {page} does not exist. Say it here, or drop the pointer.")
    return errors


def pages(files: set[str]) -> list[str]:
    return sorted(f for f in files if f.endswith(".md") and not f.startswith(NOT_OURS) and not RUNTIME_TEXT.search(f))


def main() -> int:
    files = tracked_files()
    paths = with_directories(files)
    known = tails(paths)
    tasks = task_names()
    numbers, retired, errors = decision_numbers(Path(DECISIONS).read_text(encoding="utf-8"))
    errors += check_page_belongs(files) + check_one_guide(files) + check_guide_loads(GUIDE, files)
    errors += check_cited_decisions(numbers, retired) + check_named_pages(files)
    for path in pages(files):
        text = Path(path).read_text(encoding="utf-8")
        errors += check_budget(path, len(text.encode())) + check_links(path, text, paths)
        errors += check_whole(path, text) + check_workarounds(path, text)
        if path != DECISIONS and not DATED.search(path):
            errors += check_paths(path, text, known) + check_tasks(path, text, tasks)
    if errors:
        print(
            "\n".join([f"Docs check FAILED ({len(errors)}):", *(f"  - {error}" for error in errors)]), file=sys.stderr
        )
        return 1
    print(f"Docs check passed: {len(pages(files))} pages.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
