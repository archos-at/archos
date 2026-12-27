#!/usr/bin/env python3
"""expiring_boxes.py DAYS: fail on a .trivyignore.yaml entry that expires within them."""

from __future__ import annotations

import datetime
import re
import sys
from pathlib import Path

IGNORES = Path(__file__).resolve().parents[1] / ".trivyignore.yaml"
ENTRY = re.compile(r"^  - id: (\S+)((?:\n(?!  - id: ).*)*)", re.MULTILINE)
END = re.compile(r"^    expired_at: (\d{4}-\d{2}-\d{2})$", re.MULTILINE)


def expiring(text: str, today: datetime.date, days: int) -> list[tuple[str, str]]:
    last = (today + datetime.timedelta(days=days)).isoformat()
    return [(cve, end) for cve, entry in ENTRY.findall(text) for end in END.findall(entry) if end <= last]


def main(argv: list[str]) -> int:
    found = expiring(IGNORES.read_text(encoding="utf-8"), datetime.datetime.now(datetime.UTC).date(), int(argv[0]))
    for cve, end in found:
        print(f"::error file=.trivyignore.yaml::{cve} is accepted until {end}: bump the pin its statement names")
    return 1 if found else 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
