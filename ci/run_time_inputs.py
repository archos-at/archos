#!/usr/bin/env python3

from __future__ import annotations

import fnmatch
import functools
import re
import subprocess
from collections.abc import Iterable
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
INPUT_ROOTS = ("configs", "contracts")

PYTHON_RUNS = ("conftest.py", "tests/**", "apps/agent-host/**", "packages/**", "evals/**")
WORKSPACE_RUNS = ("apps/workspace/**", "packages/**")
TESTS = ("test_*.py", "*/test_*.py", "*.spec.*", "*.test.*")
NOT_CODE = ("*.md", "*.mdx", "*/Dockerfile", ".*", "*/.*", "releasenotes/**", "docs/**")
NEVER_IN_THE_APP = ("apps/workspace/eslint-rules/**",)
EXECUTABLE = (".py", ".sh")
LISTS_THE_TREE = re.compile(r"""["']git["'],\s*["'](?:grep|ls-files)["']|\bgit (?:grep|ls-files)\b|\brepo_files\b""")
LISTING_WORDS = ("ls-files", "grep", "repo_files")

NAMED = re.compile(
    r"""(?<![\w-])(?P<root>configs|contracts)"""
    r"""(?:(?:/|['"`]\)*\s*[,/]\s*['"`])(?P<entry>[\w.*-]+)|/|['"`])"""
    r"""|(?:(?<=/configs)|(?<=/contracts))(?![\w./'"`-])"""
)


def is_input(path: str) -> bool:
    return "/" in path and _root(path) in INPUT_ROOTS


def _matches(path: str, patterns: Iterable[str]) -> bool:
    return any(fnmatch.fnmatchcase(path, pattern) for pattern in patterns)


def _root(path: str) -> str:
    return path.partition("/")[0]


def _entry(path: str) -> str:
    return path.split("/")[1]


@functools.cache
def _named_entries(text: str) -> frozenset[tuple[str, str]]:
    found: set[tuple[str, str]] = set()
    for match in NAMED.finditer(text):
        roots = (match["root"],) if match["root"] else INPUT_ROOTS
        found |= {(root, (match["entry"] or "").rstrip(".")) for root in roots}
    return frozenset(found)


def _quotes(text: str, name: str) -> bool:
    return any(f"{lead}{name}{end}" in text for lead in ("/", '"', "'", "`") for end in ('"', "'", "`"))


def names(text: str, path: str) -> bool:
    return (_root(path), _entry(path)) in _named_entries(text) or _quotes(text, Path(path).name)


def may_read(text: str, path: str) -> bool:
    def reaches(named: str) -> bool:
        if "*" in named:
            return fnmatch.fnmatchcase(_entry(path), named)
        return not named or not (ROOT / _root(path) / named).exists()

    return names(text, path) or any(root == _root(path) and reaches(named) for root, named in _named_entries(text))


def is_test(path: str) -> bool:
    return _matches(path, TESTS)


def readers(path: str, code: dict[str, str]) -> set[str]:
    return {file for file, text in code.items() if file != path and may_read(text, path)}


def is_known(path: str, code: dict[str, str]) -> bool:
    return any(file != path and names(text, path) for file, text in code.items())


def run_time_readers(path: str, code: dict[str, str], runs: tuple[str, ...]) -> set[str]:
    seen, pending = {path}, [path]
    while pending:
        found = {file for file in readers(pending.pop(), code) if not is_test(file)}
        direct = {file for file in found if _matches(file, runs) and not _matches(file, NEVER_IN_THE_APP)}
        if direct:
            return direct
        through = {file for file in found if is_input(file)} - seen
        seen |= through
        pending += through
    return set()


def _is_tool(file: str) -> bool:
    return file.endswith(EXECUTABLE) and not is_test(file) and not is_input(file)


def tools(path: str, code: dict[str, str]) -> set[str]:
    return {file for file in readers(path, code) if _is_tool(file)}


def tree_listers(code: dict[str, str]) -> set[str]:
    return {file for file, text in code.items() if _is_tool(file) and LISTS_THE_TREE.search(text)}


def code_naming(changed: Iterable[str], root: Path = ROOT) -> dict[str, str]:
    inputs = [path for path in changed if is_input(path)]
    if not inputs:
        return {}
    words = [*INPUT_ROOTS, *LISTING_WORDS, *sorted({Path(path).name for path in inputs})]
    listed = subprocess.run(
        ["git", "grep", "-lzIF", "--untracked", *(part for word in words for part in ("-e", word))],
        cwd=root,
        check=True,
        capture_output=True,
        text=True,
    ).stdout.split("\0")
    kept = (path for path in listed if path and not _matches(path, NOT_CODE))
    return {path: (root / path).read_text(encoding="utf-8", errors="ignore") for path in kept}
