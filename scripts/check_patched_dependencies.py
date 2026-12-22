#!/usr/bin/env python3

import json
import re
import sys
from pathlib import Path

from repo_files import repo_files


def resolved_version(lock_text: str, name: str) -> str | None:
    match = re.search(rf'^    "{re.escape(name)}": \["{re.escape(name)}@([^"]+)"', lock_text, re.MULTILINE)
    return match.group(1) if match else None


def stale_patches(manifest: dict, lock_text: str) -> list[tuple[str, str, str | None]]:
    stale = []
    for key, patch in manifest.get("patchedDependencies", {}).items():
        name, _, version = key.rpartition("@")
        installed = resolved_version(lock_text, name)
        if installed != version:
            stale.append((key, patch, installed))
    return stale


def main() -> int:
    failures = 0
    for name in repo_files(Path.cwd(), "*package.json"):
        manifest_path = Path(name)
        lock_path = manifest_path.with_name("bun.lock")
        if not lock_path.is_file():
            continue
        manifest = json.loads(manifest_path.read_text())
        for key, patch, installed in stale_patches(manifest, lock_path.read_text()):
            failures += 1
            print(
                f"{manifest_path}: patchedDependencies keys {key} ({patch}), but {lock_path} resolves "
                f"{installed or 'no such package'}. bun skips the patch without a word: move it to the installed "
                "version (re-key it and check it still applies) or pin the version it was written for."
            )
    return 1 if failures else 0


if __name__ == "__main__":
    sys.exit(main())
