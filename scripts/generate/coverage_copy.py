#!/usr/bin/env python3
"""The website's country lines, rewritten from the coverage the country packs state."""

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "ci" / "checks"))
import check_coverage_copy  # noqa: E402

if __name__ == "__main__":
    raise SystemExit(check_coverage_copy.main(["--write"]))
