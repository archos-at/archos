#!/usr/bin/env python3


from __future__ import annotations

import argparse
import json
import re
import sys
from collections import Counter
from pathlib import Path
from pathlib import PurePosixPath

from repo_files import keys_of
from repo_files import named_files
from repo_files import repo_files

BASELINE = Path("ci/brand_names_baseline.json")
SHARED = (BASELINE.as_posix(), "ci/checks/check_brand_names.py")
BRANDS = ("aiq", "archos", "piloti", "grid")
PROSE = {"Piloti", "Grid", "ARCHOS", "Archos"}
CONTENT_SUFFIXES = (
    ".py", ".ts", ".tsx", ".js", ".jsx", ".mjs", ".cjs", ".astro", ".css", ".html", ".hog",
    ".yaml", ".yml", ".json", ".toml", ".sh", ".sql", ".example",
)  # fmt: skip
CONTENT_NAMES = ("Dockerfile", "pre-commit")

EXCLUDED = re.compile(
    "|".join(
        (
            r"^docs/(adr|audits)/",  # decisions and audits: history, written once
            r"^releasenotes/",  # what shipped, under the name it shipped with
            r"(^|/)migrations/|^apps/workspace/migrations/",  # Alembic and Drizzle history, written once
            r"(^|/)i18n/dictionaries/",  # copy, where the name belongs
            r"^apps/website/src/data/changelog\.json$",  # generated from releasenotes/, excluded above
            r"^apps/cms/src/seed/blog-posts\.json$",  # generated from the website's posts, checked there
            r"^apps/workspace/bff/release-notes/release-notes\.generated\.json$",  # the same, the app's copy
            r"^packages/brand/signatures/",  # email signatures, generated from identity.json
            r"(^|/)public/",  # published assets: their URLs are public
            r"(^|/)(uv\.lock|bun\.lockb?|package-lock\.json|apm\.lock\.yaml)$",  # rendered from manifests
            r"\.mdx?$",  # prose, which follows the code it names
            r"^ci/[^/]*baseline[^/]*\.json$",  # ratchet baselines: they list paths, not names
            r"^\.github/filters\.yml$",  # CI path filters: they list paths, not names
            r"^ci/checks/check_brand_(names|prose)\.py$|^tests/test_check_brand_(names|prose)\.py$",  # these checks
            r"^tests/test_(repo_layout|test_imports)\.py$",
            r"^apps/agent-host/entrypoint\.py$|^tests/test_(entrypoint_roles|no_legacy_env_names)\.py$|^apps/workspace/scripts/legacy-env-names\.",
            r"^deploy/pulumi/src/names\.ts$",
            r"^packages/brand/identity\.json$|^apps/[^/]+/(.*/)?identity\.json$|^packages/agent/src/agent/common/identity\.json$",
            r"^deploy/postgres/rename-legacy-names\.sh$|^deploy/pulumi/src/data/postgres-rename\.ts$",
            r"^deploy/pulumi/index-postgres-rename\.spec\.ts$|^tests/test_postgres_rename_legacy_names\.py$",
            r"^scripts/rls-test-db(\.sh$|/)",
            r"^apps/workspace/bff/turns/headless-mode\.ts$",
            r"^apps/website/redirects\.mjs$",
            r"(^|/)(command_policy|tapir_schemas)\.json$",  # Archicad's own command names, its grid elements among them
            r"document-design/default/build/print\.css$",  # fonts as base64 data: URLs, which spell anything
        )
    )
)

URL = re.compile(r"\b(?:https?|git|ssh)://\S+|\bgit@[\w.-]+:\S+")
LEGACY_HEADER = re.compile(r"(?i)drop after release\s+\S+")
HOST = re.compile(r"\.(?:at|ai|app|com|de|dev|eu|io|net|org|tech)$")
PENDING_INFRA_NAMES = re.compile(r"(?<![A-Za-z0-9])(?:aiq-agent|aiq-api)(?![A-Za-z0-9])")
REPOSITORY = re.compile(
    r"\bgrid-check/grid-oib-agent\b|\bgrid-oib-agent\b|\bgrid-check\b|(?<![\w.-])archos-at(?:/archos(?![\w-]))?(?![\w-])",
    re.IGNORECASE,
)
EXTERNAL_NAMES = re.compile(
    r"(?<![\w-])grid-oib(?![\w-])|(?<![\w-])grid-documents(?![\w-])|(?<![\w-])grid-org(?![\w])(?:-[\w-]*)?"
    r"|(?<![\w-])piloti_(?:corpus|office)(?!\w)"
)
VENDOR_API = re.compile(
    r"(?<![\w])parseGrid(?:Axes|Lines)(?![\w])"  # @ifc-lite/geometry's IfcGrid readers
    r"|(?<![\w:])w:gridCol(?![\w])"  # a table's columns in a Word file
)
BRAND = re.compile("|".join(BRANDS), re.IGNORECASE)
TOKEN_CHARS = frozenset("abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789_.-")
WORD = re.compile(r"[A-Z]+(?![a-z])|[A-Z]?[a-z]+|\d+")
CSS_GRID = re.compile(r"^(inline-)?grid(-(cols|rows|flow|area|template|column|row|auto|gap|start|end|span)\b.*)?$")
CSS_GRID_PROPERTY = re.compile(r"^grid(Template|Column|Row|Area|Auto|Gap|Color)")


def _words(token: str) -> list[str]:
    return [word for part in re.split(r"[_.-]+", token) for word in WORD.findall(part)]


def _is_brand(word: str) -> bool:
    lowered = word.lower()
    if lowered in BRANDS:
        return True
    return word.isupper() and any(lowered.startswith(brand) for brand in BRANDS)


def brand_words(token: str) -> list[str]:
    if token in PROSE or token == "grid" or HOST.search(token):
        return []
    if CSS_GRID.match(token) or CSS_GRID_PROPERTY.match(token):
        return []
    words = _words(token)
    hits = [index for index, word in enumerate(words) if _is_brand(word)]
    return [words[index] for index in hits if not (words[index].lower() == "grid" and index == len(words) - 1 > 0)]


def branded_tokens(text: str) -> list[str]:
    tokens: list[str] = []
    end = 0
    for match in BRAND.finditer(text):
        if match.start() < end:
            continue
        start, end = match.start(), match.end()
        while start > 0 and text[start - 1] in TOKEN_CHARS:
            start -= 1
        while end < len(text) and text[end] in TOKEN_CHARS:
            end += 1
        tokens.append(text[start:end].strip(".-"))
    return tokens


def _without_exempt_names(text: str) -> str:
    if "://" in text or "git@" in text:
        text = URL.sub(" ", text)
    lowered = text.lower()
    if "grid-" in lowered or "archos-at" in lowered:
        text = REPOSITORY.sub(" ", text)
    if "grid-" in text or "piloti_" in text:
        text = EXTERNAL_NAMES.sub(" ", text)
    if "parseGrid" in text or "w:gridCol" in text:
        text = VENDOR_API.sub(" ", text)
    if "aiq-a" in text:
        text = PENDING_INFRA_NAMES.sub(" ", text)
    return text


def count_text(text: str) -> int:
    if not BRAND.search(text):
        return 0
    return sum(len(brand_words(token)) for token in branded_tokens(_without_exempt_names(text)))


def is_content(path: str) -> bool:
    name = PurePosixPath(path).name
    return path.endswith(CONTENT_SUFFIXES) or name.startswith(CONTENT_NAMES) or name.startswith(".env")


def tracked_files(root: Path) -> list[str]:
    return [path for path in repo_files(root) if not EXCLUDED.search(path)]


def measure(root: Path, paths: list[str]) -> dict[str, int]:
    counts: Counter[str] = Counter()
    directories: set[str] = set()
    for path in paths:
        pure = PurePosixPath(path)
        directories.update(str(parent) for parent in pure.parents if str(parent) != ".")
        counts[path] += count_text(pure.name)
        if is_content(path):
            text = (root / path).read_text(encoding="utf-8", errors="replace")
            if not LEGACY_HEADER.search("\n".join(text.split("\n", 15)[:15])):
                counts[path] += count_text(text)
    for directory in directories:
        counts[f"{directory}/"] += count_text(PurePosixPath(directory).name)
    return {key: count for key, count in counts.items() if count}


def load_baseline(path: Path) -> dict[str, int]:
    return json.loads(path.read_text(encoding="utf-8")) if path.exists() else {}


def write_baseline(path: Path, counts: dict[str, int]) -> None:
    path.write_text(json.dumps(dict(sorted(counts.items())), indent=2) + "\n", encoding="utf-8")


def check(current: dict[str, int], baseline: dict[str, int]) -> list[str]:
    findings = []
    for key, count in sorted(current.items()):
        allowed = baseline.get(key, 0)
        if count > allowed:
            findings.append(f"{key}: {count} brand hit(s), baseline {allowed}. Name it for what it does.")
    for key, allowed in sorted(baseline.items()):
        count = current.get(key, 0)
        if count < allowed:
            findings.append(f"{key}: down from {allowed} to {count}, so lower its baseline entry (run --update).")
    return findings


def tightened(current: dict[str, int], baseline: dict[str, int]) -> dict[str, int]:
    return {key: min(allowed, current[key]) for key, allowed in baseline.items() if key in current}


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        description="Keep the product's name out of every new code and infrastructure identifier.",
        formatter_class=argparse.RawDescriptionHelpFormatter,
    )
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--update", action="store_true", help="Lower and remove baseline entries; never raise one.")
    mode.add_argument("--rebaseline", action="store_true", help="Record the tree as it is, new hits included.")
    parser.add_argument("paths", nargs="*", help="Judge only these files; the whole tree when none is named.")
    args = parser.parse_args(argv)

    root = Path.cwd()
    named = None if args.update or args.rebaseline else named_files(root, args.paths, SHARED)
    current = measure(root, tracked_files(root) if named is None else [p for p in named if not EXCLUDED.search(p)])
    baseline = load_baseline(root / BASELINE)
    if args.rebaseline:
        write_baseline(root / BASELINE, current)
        print(f"Brand-name baseline rewritten: {sum(current.values())} hit(s) in {len(current)} path(s).")
        return 0
    if args.update:
        baseline = tightened(current, baseline)
        write_baseline(root / BASELINE, baseline)

    keys = None if named is None else keys_of(named)
    findings = check(current, baseline if keys is None else {k: v for k, v in baseline.items() if k in keys})
    slack = [f for f in findings if "so lower its" in f or "remove its baseline entry" in f]
    findings = [f for f in findings if f not in slack]
    if findings:
        print(f"Brand-name check FAILED ({len(findings)} finding(s)):", file=sys.stderr)
        for finding in findings:
            print(f"  - {finding}", file=sys.stderr)
        print("Name it for what it does: no product, agent or former name (ADR-0149).", file=sys.stderr)
        return 1

    print(f"Brand-name check passed: {sum(baseline.values())} hit(s) in {len(baseline)} path(s) held at baseline.")
    if slack:
        print(
            f"  {len(slack)} baseline entr{'y' if len(slack) == 1 else 'ies'} can be lowered: `task baselines:tighten`."
        )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
