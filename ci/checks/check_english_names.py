#!/usr/bin/env python3

from __future__ import annotations

import argparse
import functools
import io
import json
import keyword
import re
import sys
import tokenize
from pathlib import Path

from repo_files import named_files
from repo_files import repo_files

STEMS = Path("ci/german_stems.json")
BASELINE = Path("ci/english_names_baseline_py.json")
SHARED = (STEMS.as_posix(), BASELINE.as_posix(), "ci/checks/check_english_names.py")
WORDS = re.compile(r"[A-Z]?[a-z]+|[A-Z]+(?![a-z])|\d+")
SPELLED_LIKE_A_NAME = re.compile(r"[^\W\d]\w*")


@functools.cache
def german(root: Path) -> re.Pattern[str]:
    return re.compile("|".join(json.loads((root / STEMS).read_text(encoding="utf-8"))["stems"]))


def german_words(identifier: str, stems: re.Pattern[str]) -> list[str]:
    words = [word.lower() for part in identifier.split("_") for word in WORDS.findall(part)]
    return [word for word in words if stems.search(word)]


@functools.lru_cache(maxsize=2**17)
def _is_german(name: str, stems: re.Pattern[str]) -> bool:
    return bool(german_words(name, stems))


def german_identifiers(source: str, stems: re.Pattern[str]) -> int:
    if not any(_is_german(word, stems) for word in set(SPELLED_LIKE_A_NAME.findall(source))):
        return 0
    try:
        tokens = list(tokenize.generate_tokens(io.StringIO(source).readline))
    except (tokenize.TokenError, SyntaxError):
        return 0
    names = [token.string for token in tokens if token.type == tokenize.NAME and not keyword.iskeyword(token.string)]
    return sum(_is_german(name, stems) for name in names)


def count(root: Path, paths: list[str]) -> dict[str, int]:
    stems = german(root)
    _is_german.cache_clear()
    counted = {
        path: german_identifiers((root / path).read_text(encoding="utf-8", errors="replace"), stems) for path in paths
    }
    return {path: found for path, found in counted.items() if found}


def compare(current: dict[str, int], baseline: dict[str, int]) -> list[str]:
    grown = [
        f"{path}: {found} German identifier(s), {baseline.get(path, 0)} allowed. Name them in English; the German word "
        "is copy."
        for path, found in sorted(current.items())
        if found > baseline.get(path, 0)
    ]
    shrunk = [
        f"{path}: down from {allowed} to {current.get(path, 0)}, so lower its entry (run --update)."
        for path, allowed in sorted(baseline.items())
        if current.get(path, 0) < allowed
    ]
    return grown + shrunk


def check(root: Path, named: list[str] | None = None) -> list[str]:
    baseline = json.loads((root / BASELINE).read_text(encoding="utf-8"))
    if named is None:
        return compare(count(root, repo_files(root, "*.py")), baseline)
    judged = {path: allowed for path, allowed in baseline.items() if path in named or not (root / path).is_file()}
    return compare(count(root, named), judged)


def update(root: Path) -> None:
    baseline = json.loads((root / BASELINE).read_text(encoding="utf-8"))
    current = count(root, repo_files(root, "*.py"))
    lowered = {path: min(allowed, current.get(path, 0)) for path, allowed in sorted(baseline.items())}
    kept = {path: allowed for path, allowed in lowered.items() if allowed}
    (root / BASELINE).write_text(json.dumps(kept, indent=2) + "\n", encoding="utf-8")


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="No Python file gains a German identifier.")
    parser.add_argument("--update", action="store_true", help="Lower and remove baseline entries; never raise one.")
    parser.add_argument("paths", nargs="*", help="Judge only these files; the whole tree when none is named.")
    args = parser.parse_args(argv)
    root = Path.cwd()
    if args.update:
        update(root)
    findings = check(root, None if args.update else named_files(root, args.paths, SHARED, "*.py"))
    for finding in findings:
        print(f"English names: {finding}", file=sys.stderr)
    return 1 if findings else 0


if __name__ == "__main__":
    sys.exit(main())
