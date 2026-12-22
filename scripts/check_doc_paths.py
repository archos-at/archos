#!/usr/bin/env python3


from __future__ import annotations

import argparse
import json
import re
import sys
from pathlib import Path

import yaml
from repo_files import repo_files

INDEX = Path("docs/architecture/where-is-what.md")

CODE_SPAN_RE = re.compile(r"`([^`\n]+)`")

SOURCE_SUFFIXES = (
    ".py",
    ".ts",
    ".tsx",
    ".mjs",
    ".md",
    ".json",
    ".sql",
    ".yml",
    ".yaml",
)

PATH_SHAPE_RE = re.compile(r"^[A-Za-z0-9._\-/\[\]]+$")

BASELINE = Path("ci/doc_paths_baseline.json")

COMMITS_BASELINE = Path("ci/doc_commits_baseline.json")

COMMIT_RE = re.compile(r"`(?=[0-9]*[a-f])(?=[a-f]*[0-9])([0-9a-f]{7,40})`")

GENERATED = ("node_modules/", ".claude/", ".agents/", ".venv/", "apm_modules/")

BUILT = ("apps/workspace/bff/release-notes/release-notes.generated.json", "apps/website/src/data/changelog.json")

TASKFILE = Path("Taskfile.yml")

TASK_SPAN_RE = re.compile(r"`task ([a-z0-9][\w.-]*(?::[\w.*-]+)+)[^`\n]*`")

TASK_LINE_RE = re.compile(r"^\s*task ([a-z0-9][\w.-]*(?::[\w.*-]+)+)", re.MULTILINE)

FENCE_RE = re.compile(r"^```[^\n]*\n(.*?)^```", re.MULTILINE | re.DOTALL)

DATED_RECORDS = ("docs/adr/", "docs/audit/", "docs/roadmap/", "releasenotes/")

DATED_NAME_RE = re.compile(r"\d{4}-\d{2}")


def tracked_paths() -> set[str]:
    files = set(repo_files(Path.cwd()))
    directories = {parent.as_posix() for f in files for parent in Path(f).parents if parent.as_posix() != "."}
    return files | directories


def is_path_claim(span: str) -> bool:
    if not PATH_SHAPE_RE.match(span):
        return False
    if span.startswith(("http://", "https://", "/", ".")):
        return False
    return "/" in span or span.endswith(SOURCE_SUFFIXES)


def path_claims(text: str) -> list[str]:
    seen: dict[str, None] = {}
    for span in CODE_SPAN_RE.findall(text):
        candidate = span.strip()
        if is_path_claim(candidate):
            seen.setdefault(candidate, None)
    return list(seen)


def check(errors: list[str]) -> list[str]:
    if not INDEX.exists():
        errors.append(f"{INDEX}: the concept index is missing.")
        return []

    tracked = tracked_paths()
    claims = path_claims(INDEX.read_text(encoding="utf-8"))
    for claim in claims:
        bare = claim.rstrip("/")
        beside_index = (INDEX.parent / bare).as_posix()
        if bare in tracked or beside_index in tracked or built(bare):
            continue
        if Path(claim).exists():
            errors.append(f"{INDEX}: `{claim}` exists but git does not track it, so the row is dead for other readers.")
            continue
        errors.append(f"{INDEX}: `{claim}` does not exist. Update the row, or delete it.")
    return claims


def built(claim: str) -> bool:
    return any(path == claim or path.endswith("/" + claim) for path in BUILT)


def path_suffixes(tracked: set[str]) -> set[str]:
    suffixes: set[str] = set()
    for path in tracked:
        parts = path.split("/")
        suffixes.update("/".join(parts[i:]) for i in range(len(parts)))
    return suffixes


def dead_claims(doc: Path, suffixes: set[str]) -> list[str]:
    dead = []
    for claim in path_claims(doc.read_text(encoding="utf-8")):
        if not claim.endswith((*SOURCE_SUFFIXES, "/")) or "*" in claim or claim.startswith(GENERATED):
            continue
        if built(claim):
            continue
        if claim.rstrip("/") not in suffixes:
            dead.append(claim)
    return dead


def scoped_docs(tracked: set[str]) -> tuple[list[Path], list[Path]]:
    guides = sorted(Path(p) for p in tracked if Path(p).name == "AGENTS.md" and Path(p).exists())
    docs = [doc for doc in living_docs(tracked) if doc.name != "AGENTS.md"]
    return guides, docs


def check_scoped(errors: list[str], update: bool = False) -> None:
    tracked = tracked_paths()
    suffixes = path_suffixes(tracked)
    guides, docs = scoped_docs(tracked)
    for guide in guides:
        errors.extend(
            f"{guide}: `{claim}` names no tracked file. Fix the path or drop it."
            for claim in dead_claims(guide, suffixes)
        )
    counts = {d.as_posix(): n for d in docs if (n := len(dead_claims(d, suffixes)))}
    if update:
        BASELINE.write_text(json.dumps(counts, indent=2, sort_keys=True) + "\n", encoding="utf-8")
        return
    baseline = json.loads(BASELINE.read_text(encoding="utf-8")) if BASELINE.exists() else {}
    for doc, n in sorted(counts.items()):
        if n > baseline.get(doc, 0):
            dead = ", ".join(f"`{c}`" for c in dead_claims(Path(doc), suffixes))
            errors.append(f"{doc}: {n} dead path(s), baseline {baseline.get(doc, 0)}: {dead}. Fix the new one.")


def check_commits(errors: list[str], update: bool = False) -> None:
    cited = {doc.as_posix(): COMMIT_RE.findall(doc.read_text(encoding="utf-8")) for doc in living_docs(tracked_paths())}
    counts = {doc: len(commits) for doc, commits in cited.items() if commits}
    if update:
        COMMITS_BASELINE.write_text(json.dumps(counts, indent=2, sort_keys=True) + "\n", encoding="utf-8")
        return
    baseline = json.loads(COMMITS_BASELINE.read_text(encoding="utf-8")) if COMMITS_BASELINE.exists() else {}
    for doc, n in sorted(counts.items()):
        if n > baseline.get(doc, 0):
            commits = ", ".join(f"`{c}`" for c in cited[doc])
            errors.append(
                f"{doc}: {n} commit sha(s), baseline {baseline.get(doc, 0)}: {commits}. A squash merge drops a "
                "branch's commits, so name the pull request (#1234) or what the change did."
            )


def _declared(taskfile: Path, prefix: str) -> set[str]:
    data = yaml.safe_load(taskfile.read_text(encoding="utf-8")) or {}
    names: set[str] = set()
    for name, body in (data.get("tasks") or {}).items():
        aliases = body.get("aliases", []) if isinstance(body, dict) else []
        names.update(prefix + alias for alias in [name, *aliases])
    for key, include in (data.get("includes") or {}).items():
        spec = include if isinstance(include, dict) else {"taskfile": include}
        nested = prefix if spec.get("flatten") else f"{prefix}{key}:"
        names |= _declared(taskfile.parent / spec["taskfile"], nested)
    return names


def task_names() -> set[str]:
    return _declared(TASKFILE, "")


def task_claims(text: str) -> set[str]:
    fenced = "\n".join(FENCE_RE.findall(text))
    return set(TASK_SPAN_RE.findall(text)) | set(TASK_LINE_RE.findall(fenced))


def dead_tasks(text: str, declared: set[str]) -> list[str]:
    def exists(claim: str) -> bool:
        if claim.endswith("*"):
            return any(name.startswith(claim.rstrip("*")) for name in declared)
        return claim in declared

    return sorted(claim for claim in task_claims(text) if not exists(claim))


def living_docs(tracked: set[str]) -> list[Path]:
    return sorted(
        Path(p)
        for p in tracked
        if p.endswith(".md")
        and not p.startswith((*DATED_RECORDS, *GENERATED))
        and not DATED_NAME_RE.search(Path(p).name)
        and Path(p).exists()
    )


def check_tasks(errors: list[str]) -> None:
    declared = task_names()
    for doc in living_docs(tracked_paths()):
        errors.extend(
            f"{doc}: `task {claim}` is no task in {TASKFILE} or its includes. "
            "Name the task it became (`task --list-all`), or drop the command."
            for claim in dead_tasks(doc.read_text(encoding="utf-8"), declared)
        )


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        description="Keep the paths written in agent guides and docs pointing at files that exist."
    )
    parser.add_argument("--list", action="store_true", help="List the path claims found and exit 0.")
    parser.add_argument("--update", action="store_true", help=f"Rewrite {BASELINE} to the current counts.")
    args = parser.parse_args(argv)

    if args.update:
        check_scoped([], update=True)
        check_commits([], update=True)
        print(f"Wrote {BASELINE} and {COMMITS_BASELINE}.")
        return 0

    if args.list:
        for claim in path_claims(INDEX.read_text(encoding="utf-8")):
            print(claim)
        return 0

    errors: list[str] = []
    claims = check(errors)
    check_scoped(errors)
    check_commits(errors)
    check_tasks(errors)

    if errors:
        print(f"Doc-path check FAILED ({len(errors)} error(s)):", file=sys.stderr)
        for e in errors:
            print(f"  - {e}", file=sys.stderr)
        return 1

    print(f"Doc-path check passed: {len(claims)} path(s) in {INDEX} resolve; the docs hold their baseline.")
    print("Every `task` the docs name exists.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
