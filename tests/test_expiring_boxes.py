from __future__ import annotations

import datetime
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "ci"))

import expiring_boxes  # noqa: E402

TODAY = datetime.date(2026, 12, 14)
BOXES = """vulnerabilities:
  - id: CVE-1
    expired_at: 2026-12-22
    statement: |
      expired_at is read from the entry, never from its prose
  - id: CVE-2
    paths:
      - usr/lib
    expired_at: 2026-12-20
  - id: CVE-3
    expired_at: 2026-12-23
"""


def test_a_box_that_expires_before_the_next_weekly_run_is_named():
    assert expiring_boxes.expiring(BOXES, TODAY, 8) == [("CVE-1", "2026-12-22"), ("CVE-2", "2026-12-20")]


def test_every_box_in_the_repository_is_read():
    text = expiring_boxes.IGNORES.read_text(encoding="utf-8")
    assert len(expiring_boxes.expiring(text, datetime.date(9000, 1, 1), 0)) == text.count("\n  - id: ") > 0
