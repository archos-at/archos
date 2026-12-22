from __future__ import annotations

import os
import subprocess
from pathlib import Path


def repo_files(root: Path, *patterns: str) -> list[str]:
    committing = "GIT_INDEX_FILE" in os.environ
    unstaged = () if committing else ("--others", "--exclude-standard")
    listed = subprocess.run(
        ["git", "ls-files", "-z", "--cached", *unstaged, "--", *patterns],
        cwd=root,
        capture_output=True,
        text=True,
        check=True,
    ).stdout
    return sorted({path for path in listed.split("\0") if path and (root / path).is_file()})
