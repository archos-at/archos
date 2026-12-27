#!/usr/bin/env python3

from __future__ import annotations

import functools
import re
import subprocess
from collections.abc import Iterable
from pathlib import Path

import python_imports
from run_time_inputs import LISTS_THE_TREE
from run_time_inputs import is_test
from run_time_inputs import matches

ROOT = Path(__file__).resolve().parents[1]

RUNNERS = ("*.sh", "*.mjs", "*.cjs", "*.js", "*.json", "*.yml", "*.yaml", "*.toml", "*Dockerfile", "*git-hooks/*")
NEVER_RUN = (
    "*baseline*.json",
    "releasenotes/*",
    "docs/*",
    "apps/*/tests/*",
    "configs/*",
    "contracts/*",
    "*/fixtures/*",
)
READ_AS_TEXT = (".yml", ".yaml", ".toml", "Dockerfile")
EVERY_TEST = ("conftest.py", "*/conftest.py", "tests/fixtures/*.py", "tests/__init__.py")
PRODUCT = ("apps/agent-host/src/*", "packages/*/src/*")

WALKS = re.compile(r"\b(?:rglob|glob|iglob|iterdir|listdir|scandir|walk)\(")
WALKS_THE_ROOT = re.compile(r"\bos\.walk\(|\b_?(?:REPO_?)?ROOT\.rglob\(|\bREPO\.rglob\(")
COMMENT = re.compile(r"#[^\n]*")
IMPORT = re.compile(
    r"""(?:^|["';]|\\n)[ \t]*((?:from[ \t]+[\w.]+[ \t]+import|import)[ \t]+(?:\([^)]*\)|(?:[^\n\\"';]|\\\n)+))""",
    re.MULTILINE,
)
JOINED = r"""(?:/|['"]\)*\s*/\s*['"])"""


def _is_python_test(file: str) -> bool:
    return is_test(file) and file.endswith(".py")


def _spellings(path: str) -> list[str]:
    parts = path.removesuffix(".py").removesuffix("/__init__").split("/")
    return [".".join(parts[index:]) for index in range(len(parts))]


@functools.cache
def _roots() -> list[str]:
    return python_imports.import_roots(ROOT)


@functools.cache
def _imported(file: str, text: str) -> frozenset[str]:
    module = python_imports.module_name(file, _roots()) or ""
    found: set[str] = set()
    for statement in IMPORT.findall(COMMENT.sub("", text)):
        found |= python_imports.imports(statement, module, file.endswith("__init__.py"))[0]
    return frozenset(found)


def _imports(file: str, text: str, target: str) -> bool:
    return file.endswith(".py") and target.endswith(".py") and not _imported(file, text).isdisjoint(_spellings(target))


def _quoted(word: str, text: str, marks: str) -> bool:
    return any(f"{lead}{word}{end}" in text for lead in marks for end in marks)


def _names_the_file(text: str, path: Path, shared: bool) -> bool:
    if path.name not in text:
        return False
    for found in re.finditer(rf"(?P<directory>(?<![\w.$-])[\w-]+/)?(?<![\w.-]){re.escape(path.name)}(?![\w-])", text):
        if not shared or found["directory"] in (None, f"{path.parent.name}/"):
            return True
    return False


def names_its_parts(text: str, target: str) -> bool:
    path = Path(target)
    return _quoted(path.stem, text, "\"'") and _quoted(path.parent.name, text, "\"'/")


def _names(text: str, target: str, shared: bool) -> bool:
    path = Path(target)
    if _names_the_file(text, path, shared):
        return True
    if path.suffix != ".py":
        return False
    return names_its_parts(text, target) or any("." in dotted and dotted in text for dotted in _spellings(target))


def _users(target: str, code: dict[str, str]) -> list[str]:
    path = Path(target)
    shared = sum(f"/{file}".endswith(f"/{path.name}") for file in code) > 1
    mark = _spellings(target)[-1]
    return sorted(
        file
        for file, text in code.items()
        if file != target
        and mark in text
        and (_imports(file, text, target) or (not is_test(target) and _names(text, target, shared)))
    )


def _chain(file: str, reached_from: dict[str, str]) -> str:
    chain = [file]
    while chain[-1] in reached_from:
        chain.append(reached_from[chain[-1]])
    return ", through ".join(chain[:-1])


def tests_reaching(script: str, code: dict[str, str], deciding: tuple[str, ...]) -> tuple[set[str], str]:
    if script not in code:
        return set(), f"{script} is gone, so what ran it is unknown"
    reached_from: dict[str, str] = {}
    pending = [script]
    while pending:
        target = pending.pop(0)
        for file in _users(target, code):
            if file == script or file in reached_from:
                continue
            reached_from[file] = target
            if matches(file, EVERY_TEST):
                return set(), f"{script} is loaded with a whole directory of tests by {_chain(file, reached_from)}"
            if matches(file, PRODUCT):
                return set(), f"{script} is named in what the product runs, {_chain(file, reached_from)}"
            if file in deciding and _imports(file, code[file], target):
                return set(), f"{script} decides which tests run, in {_chain(file, reached_from)}"
            if not file.endswith(READ_AS_TEXT):
                pending.append(file)
    if not reached_from:
        return set(), f"{script} is named by no code, so what runs it is unknown"
    return {file for file in reached_from if _is_python_test(file)}, ""


def _walks_over(text: str, script: str) -> bool:
    if WALKS_THE_ROOT.search(text):
        return True
    parts = Path(script).parent.parts
    for depth in range(1, len(parts) + 1):
        directory = JOINED.join(map(re.escape, parts[:depth]))
        if re.search(rf"""['"/]{directory}(?:/?['"](?!\)*\s*/\s*['"])|/[^'"\s]*\*)""", text):
            return True
    return False


def tests_walking_over(scripts: Iterable[str], code: dict[str, str]) -> set[str]:
    walkers = {file: text for file, text in code.items() if _is_python_test(file) and WALKS.search(text)}
    return {file for file, text in walkers.items() for script in scripts if _walks_over(text, script)}


def tests_listing_the_tree(code: dict[str, str]) -> set[str]:
    tools = (file for file in code if file.endswith((".py", ".sh")) and not is_test(file))
    listers = [file for file in tools if LISTS_THE_TREE.search(code[file])]
    return {file for tool in listers for file in _users(tool, code) if _is_python_test(file)}


def tests_of(scripts: Iterable[str], code: dict[str, str], deciding: tuple[str, ...]) -> tuple[set[str], str]:
    scripts = sorted(scripts)
    if not scripts:
        return set(), ""
    found: set[str] = set()
    for script in scripts:
        reaching, unconnected = tests_reaching(script, code, deciding)
        if unconnected:
            return set(), unconnected
        found |= reaching
    return found | tests_walking_over(scripts, code) | tests_listing_the_tree(code), ""


def runners(root: Path = ROOT) -> dict[str, str]:
    listed = subprocess.run(
        ["git", "grep", "-lzIE", "--untracked", "-e", r"\.(py|sh)\b", "--", *RUNNERS],
        cwd=root,
        check=True,
        capture_output=True,
        text=True,
    ).stdout.split("\0")
    kept = (path for path in listed if path and not matches(path, NEVER_RUN))
    texts = {path: (root / path).read_text(encoding="utf-8", errors="ignore") for path in kept}
    return python_imports.tracked_python(root) | texts
