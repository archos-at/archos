from __future__ import annotations

import fnmatch
import os
import subprocess
from collections.abc import Iterable
from collections.abc import Sequence
from pathlib import Path

LISTING = "ci/checks/repo_files.py"


def repo_files(root: Path, *patterns: str) -> list[str]:
    committing = "GIT_INDEX_FILE" in os.environ
    unstaged = () if committing else ("--others", "--exclude-standard")
    listed = subprocess.run(
        ["git", "ls-files", "-z", "--cached", *unstaged, "--", *patterns],
        cwd=root,
        capture_output=True,
        text=True,
        check=True,
    ).stdout
    return sorted({path for path in listed.split("\0") if path and (root / path).is_file()})


def keys_of(paths: Iterable[str]) -> set[str]:
    return {key for path in paths for key in (path, *(f"{parent}/" for parent in Path(path).parents[:-1]))}


def _under(path: str, pattern: str) -> bool:
    directory = pattern.rstrip("/")
    return fnmatch.fnmatchcase(path, pattern) or path == directory or path.startswith(directory + "/")


def named_files(root: Path, named: Sequence[str], shared: Iterable[str], *patterns: str) -> list[str] | None:
    if not named or not {LISTING, *shared}.isdisjoint(named):
        return None
    return sorted(
        {
            path
            for path in named
            if (root / path).is_file() and (not patterns or any(_under(path, pattern) for pattern in patterns))
        }
    )


def removed_lines(root: Path, *patterns: str) -> str | None:
    patch = subprocess.run(
        ["git", "diff-index", "-p", "-U0", "--no-renames", "HEAD", "--", *patterns],
        cwd=root,
        capture_output=True,
        encoding="utf-8",
        errors="ignore",
        check=False,
    )
    if patch.returncode != 0:
        return None
    return "\n".join(line for line in patch.stdout.split("\n") if line.startswith("-"))


def deleted_files(root: Path, *patterns: str) -> list[str]:
    listed = subprocess.run(
        ["git", "diff-index", "-z", "--name-only", "--no-renames", "--diff-filter=D", "HEAD", "--", *patterns],
        cwd=root,
        capture_output=True,
        text=True,
        check=False,
    ).stdout
    return sorted(path for path in listed.split("\0") if path)


def committed_text(root: Path, path: str) -> str:
    shown = subprocess.run(
        ["git", "show", f"HEAD:{path}"], cwd=root, capture_output=True, encoding="utf-8", errors="ignore", check=False
    )
    return shown.stdout if shown.returncode == 0 else ""
