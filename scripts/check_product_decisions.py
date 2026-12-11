#!/usr/bin/env python3

from __future__ import annotations

import re
import subprocess
import sys
from pathlib import Path

LOG = Path("docs/product/decisions/README.md")

OPEN_FOR_OWNER_RE = re.compile(
    r"^#{1,6}\s+.*\bopen\b.*\bowner\b",
    re.IGNORECASE | re.MULTILINE,
)

RESOLVED_RE = re.compile(r"\bRESOLVED\b")


def tracked_docs() -> list[Path]:
    out = subprocess.run(["git", "ls-files", "docs/*.md", "*.md"], capture_output=True, text=True, check=True).stdout
    return sorted({Path(p) for p in out.splitlines() if p.endswith(".md")})


def open_sections(text: str) -> list[str]:
    found = []
    for match in OPEN_FOR_OWNER_RE.finditer(text):
        after = text[match.end() :].lstrip("\n").split("\n\n", 1)[0]
        if not RESOLVED_RE.search(after):
            found.append(match.group(0).lstrip("#").strip())
    return found


def logged_targets(log_text: str) -> set[str]:
    targets = set()
    for href in re.findall(r"\]\(([^)#]+)(?:#[^)]*)?\)", log_text):
        targets.add((LOG.parent / href).resolve().as_posix())
    return targets


def check(docs: list[Path], log_text: str) -> list[str]:
    logged = logged_targets(log_text)
    errors = []
    for doc in docs:
        if doc == LOG or not doc.exists():
            continue
        for heading in open_sections(doc.read_text(encoding="utf-8")):
            if doc.resolve().as_posix() not in logged:
                errors.append(
                    f"{doc}: '{heading}' asks the product owner, but {LOG} does not list it. "
                    f"Add its row under Open, or mark the section RESOLVED."
                )
    return errors


def main() -> int:
    if not LOG.exists():
        print(f"{LOG} is missing")
        return 1
    errors = check(tracked_docs(), LOG.read_text(encoding="utf-8"))
    for error in errors:
        print(error)
    return 1 if errors else 0


if __name__ == "__main__":
    sys.exit(main())
