#!/usr/bin/env python3


from __future__ import annotations

import argparse
import json
import re
import sys
from collections import Counter
from datetime import date
from pathlib import Path
from pathlib import PurePosixPath

import yaml
from repo_files import named_files
from repo_files import repo_files

BASELINE = Path("ci/brand_prose_baseline.json")
MANIFEST = Path("ci/brand_history_manifest.txt")
CUTOVER_DATE = date(2026, 10, 29)
TRANSLATIONS = "releasenotes/translations/de.json"
SUMMARIES = "releasenotes/summaries.yaml"
SHARED = (BASELINE.as_posix(), MANIFEST.as_posix(), "ci/checks/check_brand_prose.py")

RETIRED = re.compile(
    "|".join(
        (
            r"(?i:\bpiloti\b)",
            r"\bAI-?Q\b",
            r"\bGRID\b",
            r"\bGrid(?=\s+(?i:OIB|platform|operates|agent|workspace)\b)",
            r"(?i:\bgrid-oib\b)",
        )
    )
)
CURRENT = re.compile(r"\b(?:ARCHOS|Archos)\b")
NEEDLES = ("piloti", "aiq", "ai-q", "grid", "archos")  # lowercase; every pattern above contains one

CURRENT_NAME_ALLOWED = re.compile(
    "|".join(
        (
            r"(^|/)identity\.json$",
            r"^apps/workspace/public/sw\.js$|^apps/workspace/app/icon\.svg$|^apps/(website|site)/public/favicon\.svg$",
            r"^(packages/document-design(/test/snapshots)?|apps/workspace/shared/document-design)/default/(design\.json|manifest\.json|build/office-theme\.xml)$",
            r"^packages/brand/",
            r"^apps/website/src/content/",
            r"^apps/cms/src/seed/blog-posts\.json$",  # generated from the posts above
            r"^releasenotes/",
            r"^(README|VISION|CONTEXT|CONTRIBUTING|AGENTS|CLAUDE)\.md$",
            r"^docs/user-guides/",
            r"^docs/(decisions|README)\.md$",
        )
    )
)

HISTORY_PATHS = re.compile(
    "|".join(
        (
            r"^docs/decisions\.md$",  # decisions keep the names they were taken under
            r"(^|/)migrations/",  # Alembic and Drizzle history, written once
            r"^scripts/rls-test-db(\.sh$|/)",  # replays the migrations under the names they had
            r"^ci/[^/]*baseline[^/]*\.json$|^ci/brand_history_manifest\.txt$",  # ratchet state
            r"^ci/checks/check_brand_(names|prose)\.py$|^tests/test_check_brand_(names|prose)\.py$",  # these checks
            r"^tests/\.test_durations$|^\.github/filters\.yml$",  # test timings and CI filters: paths, not prose
            r"^apps/website/redirects\.mjs$",  # old public addresses, kept in the spelling they were published under
            r"^apps/website/src/data/changelog\.json$",  # generated from releasenotes/, linted there
            r"^apps/workspace/bff/release-notes/release-notes\.generated\.json$",  # the same, the app's copy
            r"^packages/agent/tests/fixtures/model_facing_text\.json$",  # the agent's texts copied, linted at source
        )
    )
)
HISTORY_MARKER = re.compile(r"\A<!-- history: (\d{4}-\d{2}-\d{2}) -->")
LEGACY_HEADER = re.compile(r"(?i)drop after release\s+\S+")
LINE_MARKER = "<!-- brand-history -->"
BACKTICKED = re.compile(r"`[^`\n]*`")

LEGAL_CONTINUITY_FILES = frozenset(
    {
        "apps/workspace/bff/legal/content/de.ts",
        "apps/workspace/bff/legal/content/en.ts",
        "apps/website/src/i18n/pages/privacy.ts",
    }
)
LEGAL_CONTINUITY = re.compile(r"\((?:vormals|formerly) Piloti\)")
URL = re.compile(r"\b(?:https?|git|ssh)://\S+|\b[\w.+-]+@[\w-]+(?:\.[\w-]+)+")
# nosemgrep: python.lang.security.audit.regex-dos.regex_dos
OWN_NAMES = re.compile(r"(?i)\barchos-at(?:/archos)?\b|\b(?:[\w-]+\.)*archos\.tech\b")
# nosemgrep: python.lang.security.audit.regex-dos.regex_dos
OLD_HOSTS = re.compile(r"(?i)\b(?:[\w-]+\.)*piloti\.(?:at|test)\b")
EXTERNAL_NAMES = re.compile(r"(?<![\w-])grid-oib(?![\w-])")

BINARY_SUFFIXES = (
    ".png", ".jpg", ".jpeg", ".gif", ".webp", ".avif", ".ico", ".icns", ".woff", ".woff2", ".ttf", ".otf",
    ".pdf", ".mp4", ".webm", ".mov", ".mp3", ".zip", ".gz", ".tgz", ".lockb", ".ifc", ".docx", ".xlsx", ".pptx",
)  # fmt: skip
LOCKFILES = re.compile(r"(^|/)(uv\.lock|bun\.lockb?|package-lock\.json|apm\.lock\.yaml)$")


def name_lines(text: str) -> str:
    lower = text.lower()
    starts: set[int] = set()
    for needle in NEEDLES:
        at = lower.find(needle)
        while at != -1:
            starts.add(lower.rfind("\n", 0, at) + 1)
            at = lower.find(needle, at + len(needle))
    return "\n".join(text[start : (text.find("\n", start) + 1 or len(text) + 1) - 1] for start in sorted(starts))


def scrub(text: str) -> str:
    if LINE_MARKER not in text:
        return text
    return "\n".join(BACKTICKED.sub(" ", line) if LINE_MARKER in line else line for line in text.split("\n"))


def count_retired(text: str) -> int:
    return len(RETIRED.findall(EXTERNAL_NAMES.sub(" ", OLD_HOSTS.sub(" ", scrub(text)))))


def count_current(text: str) -> int:
    return len(CURRENT.findall(OWN_NAMES.sub(" ", URL.sub(" ", scrub(text)))))


def load_manifest(root: Path) -> set[str]:
    path = root / MANIFEST
    if not path.exists():
        return set()
    lines = (line.split("#", 1)[0].strip() for line in path.read_text(encoding="utf-8").splitlines())
    return {line for line in lines if line}


def is_history(path: str, text: str, manifest: set[str]) -> bool:
    if HISTORY_PATHS.search(path) or path in manifest:
        return True
    marker = HISTORY_MARKER.match(text) if path.startswith("docs/") else None
    if marker and date.fromisoformat(marker.group(1)) <= CUTOVER_DATE:
        return True
    return bool(LEGACY_HEADER.search("\n".join(text.split("\n", 15)[:15])))


def _frozen_english(root: Path, manifest: set[str]) -> set[str]:
    summaries = yaml.safe_load((root / SUMMARIES).read_text(encoding="utf-8")) if (root / SUMMARIES).is_file() else {}
    texts = {" ".join(str(text).split()) for week, text in (summaries or {}).items() if _frozen_week(str(week))}
    for note in manifest:
        if not (root / note).is_file():
            continue
        data = yaml.safe_load((root / note).read_text(encoding="utf-8")) or {}
        for value in data.values() if isinstance(data, dict) else ():
            for item in value if isinstance(value, list) else [value]:
                if isinstance(item, str):
                    texts.add(" ".join(item.split()))
    return texts


def live_translations(text: str, frozen: set[str]) -> str:
    entries = json.loads(text)
    live = [entry for entry in entries if " ".join(str(entry.get("en", "")).split()) not in frozen]
    return json.dumps(live, ensure_ascii=False)


def _frozen_week(key: str) -> bool:
    match = re.fullmatch(r"(\d{4})-W(\d{2})", key)
    return bool(match) and date.fromisocalendar(int(match.group(1)), int(match.group(2)), 1) <= CUTOVER_DATE


def live_summaries(text: str) -> str:
    kept: list[str] = []
    dropping = False
    for line in text.split("\n"):
        key = re.match(r"^([\w.-]+):", line)
        if key:
            dropping = _frozen_week(key.group(1))
        elif line and not line[0].isspace():
            dropping = False
        if not dropping:
            kept.append(line)
    return "\n".join(kept)


def is_text(path: str) -> bool:
    return not (path.lower().endswith(BINARY_SUFFIXES) or LOCKFILES.search(path))


def tracked_files(root: Path) -> list[str]:
    return [path for path in repo_files(root) if is_text(path)]


def reached(root: Path, named: list[str]) -> list[str]:
    manifest = load_manifest(root)
    frozen_text_changed = any(path == SUMMARIES or path in manifest for path in named)
    judged = [*named, TRANSLATIONS] if frozen_text_changed and (root / TRANSLATIONS).is_file() else named
    return [path for path in dict.fromkeys(judged) if is_text(path)]


def measure(root: Path, paths: list[str]) -> dict[str, int]:
    manifest = load_manifest(root)
    frozen: set[str] | None = None
    counts: Counter[str] = Counter()
    for path in paths:
        text = (root / path).read_text(encoding="utf-8", errors="replace")
        if "\0" in text or is_history(path, text, manifest):
            continue
        if path == TRANSLATIONS:
            frozen = _frozen_english(root, manifest) if frozen is None else frozen
            text = live_translations(text, frozen)
        elif path == SUMMARIES:
            text = live_summaries(text)
        if path in LEGAL_CONTINUITY_FILES:
            text = LEGAL_CONTINUITY.sub(" ", text)
        text = name_lines(text)
        counts[path] = count_retired(text)
        if not CURRENT_NAME_ALLOWED.search(path):
            counts[path] += count_current(text)
    return {key: count for key, count in counts.items() if count}


def stale_manifest(root: Path) -> list[str]:
    return sorted(path for path in load_manifest(root) if not (root / path).is_file())


def load_baseline(path: Path) -> dict[str, int]:
    return json.loads(path.read_text(encoding="utf-8")) if path.exists() else {}


def write_baseline(path: Path, counts: dict[str, int]) -> None:
    path.write_text(json.dumps(dict(sorted(counts.items())), indent=2) + "\n", encoding="utf-8")


def check(current: dict[str, int], baseline: dict[str, int]) -> list[str]:
    findings = []
    for key, count in sorted(current.items()):
        allowed = baseline.get(key, 0)
        if count > allowed:
            findings.append(
                f"{key}: {count} hit(s), baseline {allowed}. Write {{productName}} or the role noun, not a name."
            )
    for key, allowed in sorted(baseline.items()):
        count = current.get(key, 0)
        if count < allowed:
            findings.append(f"{key}: down from {allowed} to {count}, so lower its baseline entry (run --update).")
    return findings


def tightened(current: dict[str, int], baseline: dict[str, int]) -> dict[str, int]:
    return {key: min(allowed, current[key]) for key, allowed in baseline.items() if key in current}


def summary(counts: dict[str, int], depth: int = 2) -> list[tuple[str, int, int]]:
    hits: Counter[str] = Counter()
    files: Counter[str] = Counter()
    for path, count in counts.items():
        parts = PurePosixPath(path).parts
        key = "/".join(parts[:depth]) + ("/" if len(parts) > depth else "")
        hits[key] += count
        files[key] += 1
    return [(key, hits[key], files[key]) for key, _ in hits.most_common()]


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        description="Keep the retired product names out of everything people and agents read, "
        "and the current one out of code.",
        formatter_class=argparse.RawDescriptionHelpFormatter,
    )
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--update", action="store_true", help="Lower and remove baseline entries; never raise one.")
    mode.add_argument(
        "--rebaseline", action="store_true", help="Re-key the baseline to the tree; never raise its total."
    )
    mode.add_argument("--summary", action="store_true", help="Print the hits by directory and exit.")
    parser.add_argument("paths", nargs="*", help="Judge only these files; the whole tree when none is named.")
    args = parser.parse_args(argv)

    root = Path.cwd()
    whole = args.update or args.rebaseline or args.summary
    named = None if whole else named_files(root, args.paths, SHARED)
    paths = tracked_files(root) if named is None else reached(root, named)
    current = measure(root, paths)
    if args.summary:
        for key, hits, files in summary(current):
            print(f"{hits:6d} hits {files:5d} files  {key}")
        print(f"{sum(current.values()):6d} hits {len(current):5d} files  (all)")
        return 0
    baseline = load_baseline(root / BASELINE)
    if args.rebaseline:
        if baseline and sum(current.values()) > sum(baseline.values()):
            print(
                f"Refusing to rebaseline: the tree has {sum(current.values())} hit(s), the baseline "
                f"{sum(baseline.values())}. A move re-keys hits; it never adds one. Remove the new ones first.",
                file=sys.stderr,
            )
            return 1
        write_baseline(root / BASELINE, current)
        print(f"Brand-prose baseline rewritten: {sum(current.values())} hit(s) in {len(current)} file(s).")
        return 0
    if args.update:
        baseline = tightened(current, baseline)
        write_baseline(root / BASELINE, baseline)

    keys = set(paths)
    judged = baseline if named is None else {key: count for key, count in baseline.items() if key in keys}
    findings = check(current, judged)
    slack = [f for f in findings if "so lower its" in f or "remove its baseline entry" in f]
    findings = [f for f in findings if f not in slack]
    findings += [f"{MANIFEST}: {path} is listed but does not exist." for path in stale_manifest(root)]
    if findings:
        print(f"Brand-prose check FAILED ({len(findings)} finding(s)):", file=sys.stderr)
        for finding in findings:
            print(f"  - {finding}", file=sys.stderr)
        print("Say what it does; the name is copy, read from packages/brand/identity.json (ADR-0149).", file=sys.stderr)
        return 1

    print(f"Brand-prose check passed: {sum(baseline.values())} hit(s) in {len(baseline)} file(s) held at baseline.")
    if slack:
        print(
            f"  {len(slack)} baseline entr{'y' if len(slack) == 1 else 'ies'} can be lowered: `task baselines:tighten`."
        )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
