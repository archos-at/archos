#!/usr/bin/env python3

from __future__ import annotations

import re
import subprocess
import sys
from pathlib import Path

LOG = Path("docs/product/decisions/README.md")

HEADING_RE = re.compile(r"^ {0,3}(#{1,6})(?:[ \t]+(.*?))?[ \t]*#*[ \t]*$")
FENCE_RE = re.compile(r"^ {0,3}(`{3,}|~{3,})")
OPEN_FOR_OWNER_RE = re.compile(r"\bopen\b.*\bowner\b", re.IGNORECASE)
RESOLVED_RE = re.compile(r"\bRESOLVED\b")
LINK_RE = re.compile(r"\]\(([^)#]+)(?:#([^)]*))?\)")
CODE_SPAN_RE = re.compile(r"(`+)(.+?)\1")
INLINE_LINK_RE = re.compile(r"!?\[([^\]]*)\]\([^)]*\)")
HTML_TAG_RE = re.compile(r"<[^>]+>")
EMPHASIS_RE = re.compile(r"[*~]+|(?<![^\W_])_+|_+(?![^\W_])")


def tracked_docs() -> list[Path]:
    out = subprocess.run(["git", "ls-files", "docs/*.md", "*.md"], capture_output=True, text=True, check=True).stdout
    return sorted({Path(p) for p in out.splitlines() if p.endswith(".md")})


def prose_lines(text: str) -> list[str | None]:
    lines: list[str | None] = []
    fence = ""
    for line in text.splitlines():
        marker = FENCE_RE.match(line)
        if fence:
            lines.append(None)
            if marker and marker.group(1)[0] == fence[0] and len(marker.group(1)) >= len(fence):
                if not line.strip().lstrip(fence[0]):
                    fence = ""
        elif marker:
            fence = marker.group(1)
            lines.append(None)
        else:
            lines.append(line)
    return lines


def headings(text: str) -> list[tuple[int, str, str]]:
    lines = prose_lines(text)
    found = []
    for i, line in enumerate(lines):
        match = HEADING_RE.match(line) if line is not None else None
        if not match:
            continue
        body = []
        for following in lines[i + 1 :]:
            if following is None or HEADING_RE.match(following):
                break
            if following.strip():
                body.append(following)
            elif body:
                break
        found.append((len(match.group(1)), match.group(2) or "", "\n".join(body)))
    return found


def rendered(title: str) -> str:
    def outside_code(text: str) -> str:
        return EMPHASIS_RE.sub("", HTML_TAG_RE.sub("", INLINE_LINK_RE.sub(r"\1", text)))

    parts = CODE_SPAN_RE.split(title)
    return "".join(outside_code(part) if i % 3 == 0 else part for i, part in enumerate(parts) if i % 3 != 1)


def anchors(titles: list[str]) -> list[str]:
    seen: set[str] = set()
    unique = []
    for title in titles:
        base = re.sub(r"[^\w\- ]", "", rendered(title).strip().lower()).replace(" ", "-")
        slug, n = base, 0
        while slug in seen:
            n += 1
            slug = f"{base}-{n}"
        seen.add(slug)
        unique.append(slug)
    return unique


def open_sections(text: str) -> list[tuple[str, str]]:
    found = headings(text)
    return [
        (title, slug)
        for (_, title, body), slug in zip(found, anchors([title for _, title, _ in found]), strict=True)
        if OPEN_FOR_OWNER_RE.search(title) and not RESOLVED_RE.search(body)
    ]


def open_rows(log_text: str) -> set[tuple[str, str]]:
    rows = set()
    in_open = False
    for line in prose_lines(log_text):
        if line is None:
            continue
        match = HEADING_RE.match(line)
        if match:
            in_open = len(match.group(1)) == 2 and (match.group(2) or "").strip().lower() == "open"
            continue
        if in_open:
            for href, fragment in LINK_RE.findall(line):
                rows.add(((LOG.parent / href).resolve().as_posix(), fragment))
    return rows


def check(docs: list[Path], log_text: str) -> list[str]:
    rows = open_rows(log_text)
    errors = []
    for doc in docs:
        if doc == LOG or not doc.exists():
            continue
        for heading, slug in open_sections(doc.read_text(encoding="utf-8")):
            if (doc.resolve().as_posix(), slug) not in rows:
                errors.append(
                    f"{doc}: '{heading}' asks the product owner, but no row under Open in {LOG} "
                    f"links to #{slug}. Add its row, or mark the section RESOLVED."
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
