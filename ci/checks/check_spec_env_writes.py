#!/usr/bin/env python3


from __future__ import annotations

import argparse
import re
import sys
from pathlib import Path

from check_spec_source_reads import in_scope
from check_spec_source_reads import scan
from check_spec_source_reads import tracked
from repo_files import named_files

SHARED = ("ci/checks/check_spec_env_writes.py", "ci/checks/check_spec_source_reads.py")
ENV = r"process\s*\.\s*env"
WRITE = re.compile(
    rf"\bdelete\s+{ENV}\b"
    rf"|\b{ENV}\s*(?:\.\s*[A-Za-z_$][\w$]*|\[[^\]]*\])\s*(?:[-+*/|&?]{{0,2}}=)(?!=)"
    rf"|\b{ENV}\s*=(?!=)"
    rf"|\bObject\s*\.\s*assign\s*\(\s*{ENV}\b"
)


def writes(source: str) -> list[int]:
    if "process" not in source:
        return []
    code, _ = scan(source)
    return sorted({code.count("\n", 0, match.start()) + 1 for match in WRITE.finditer(code)})


def check(root: Path, named: list[str] | None = None) -> list[str]:
    problems = []
    for path in tracked(root) if named is None else filter(in_scope, named):
        lines = writes((root / path).read_text(encoding="utf-8", errors="replace"))
        if lines:
            problems.append(
                f"{path}:{','.join(map(str, lines))}: writes process.env directly, which leaks into every later "
                "spec file of the worker. Use vi.stubEnv(name, value), or vi.stubEnv(name, undefined) to unset; "
                "vi.unstubAllEnvs() in config/test-runner/setup.ts restores it after each file."
            )
    return problems


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="No spec writes process.env; vi.stubEnv does.")
    parser.add_argument("paths", nargs="*", help="Judge only these files; the whole tree when none is named.")
    root = Path.cwd()
    problems = check(root, named_files(root, parser.parse_args(argv).paths, SHARED))
    if problems:
        print(f"Spec env-write check FAILED ({len(problems)}):", file=sys.stderr)
        for problem in problems:
            print(f"  - {problem}", file=sys.stderr)
        return 1
    print("Spec env-write check passed: no spec writes process.env directly.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
