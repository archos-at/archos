#!/usr/bin/env python3

from __future__ import annotations

import argparse
import re
import sys
from collections.abc import Iterator
from datetime import date
from datetime import timedelta
from pathlib import Path
from pathlib import PurePosixPath

from repo_files import named_files
from repo_files import repo_files

MARKER = "drop after release"
SHARED = ("ci/checks/check_legacy_expiry.py",)
OCCURRENCE = re.compile(MARKER + r"\W*")
COMMENT = re.compile(r"(?:^|\s)(?:#|//)")
YEAR_WEEK = re.compile(r"(\d{4})-W(\d{2})")
PLACEHOLDER = re.compile(r"N\b")
FIX = "delete this legacy name and everything that reads it, or move the marker to the release that will drop it."


def tracked_text(root: Path, named: list[str] | None = None) -> Iterator[tuple[str, list[str]]]:
    for path in repo_files(root) if named is None else named:
        if "node_modules" in PurePosixPath(path).parts:
            continue
        data = (root / path).read_bytes()
        if MARKER.encode() not in data or b"\0" in data:
            continue
        try:
            text = data.decode("utf-8")
        except UnicodeDecodeError:
            continue
        yield path, text.splitlines()


def week_of(text: str) -> tuple[int, int] | None:
    found = YEAR_WEEK.match(text)
    if found is None:
        return None
    year, week = int(found[1]), int(found[2])
    try:
        date.fromisocalendar(year, week, 1)
    except ValueError:
        return None
    return year, week


def expiry(week: tuple[int, int]) -> date:
    return date.fromisocalendar(*week, 1) + timedelta(weeks=1)


def scan(path: str, lines: list[str], today: date, within: int = 0) -> tuple[int, list[str]]:
    markers, findings = 0, []
    for line_no, line in enumerate(lines, start=1):
        for occurrence in OCCURRENCE.finditer(line):
            if line_no > 1 and not COMMENT.search(line[: occurrence.start()]):
                continue
            rest = line[occurrence.end() :]
            week = week_of(rest)
            if week is None:
                if not PLACEHOLDER.match(rest):
                    findings.append(
                        f"{path}:{line_no}: malformed legacy marker; the phrase must be followed by an ISO "
                        "year and week, YYYY-Www, that exists."
                    )
                continue
            markers += 1
            year, iso_week = week
            ends = expiry(week)
            if ends <= today:
                findings.append(f"{path}:{line_no}: release {year}-W{iso_week:02d} has shipped; {FIX}")
            elif (ends - today).days <= within:
                findings.append(
                    f"{path}:{line_no}: legacy marker {year}-W{iso_week:02d} expires on {ends}, "
                    f"in {(ends - today).days} day(s); {FIX}"
                )
    return markers, findings


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Fail when a legacy name has outlived the release its marker names.")
    parser.add_argument("--today", type=date.fromisoformat, help="Judge as of this YYYY-MM-DD instead of today.")
    parser.add_argument(
        "--within", type=int, default=0, metavar="DAYS", help="Also fail a marker that expires within DAYS days."
    )
    parser.add_argument("paths", nargs="*", help="Judge only these files; the whole tree when none is named.")
    args = parser.parse_args(argv)
    today = args.today or date.today()

    root = Path.cwd()
    markers, findings = 0, []
    for path, lines in tracked_text(root, named_files(root, args.paths, SHARED)):
        count, found = scan(path, lines, today, args.within)
        markers += count
        findings += found
    if findings:
        for finding in findings:
            print(finding, file=sys.stderr)
        return 1
    window = f"expires within {args.within} day(s)" if args.within else "is past its release"
    print(f"Legacy expiry check passed: {markers} marker(s), none {window}.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
