from __future__ import annotations

import json
import os
import re
import tomllib
from pathlib import Path

from repo_files import repo_files

SOURCE = "ci/checks/declared_dependencies.py"
MANIFEST_NAMES = frozenset({"pyproject.toml", "package.json", "Cargo.toml"})


def _manifests(repo_root: Path, pruned: frozenset[str]) -> list[Path]:
    """Every package's manifest, found rather than listed, so a new package is read from its first commit."""
    if (repo_root / ".git").exists():
        found = [repo_root / name for name in repo_files(repo_root, "apps", "packages")]
    else:
        found = [
            Path(directory) / name
            for top in ("apps", "packages")
            for directory, _, names in os.walk(repo_root / top)
            for name in names
        ]
    own = sorted(path for path in found if path.name in MANIFEST_NAMES and not pruned.intersection(path.parts))
    root = repo_root / "pyproject.toml"
    return [root, *own] if root.is_file() else own


def _crates(manifest: dict) -> list[str]:
    tables = [manifest, manifest.get("workspace", {}), *manifest.get("target", {}).values()]
    return [
        name
        for table in tables
        for name, spec in table.get("dependencies", {}).items()
        if not (isinstance(spec, dict) and "path" in spec)
    ]


def _dependencies(path: Path) -> list[str]:
    text = path.read_text(encoding="utf-8")
    if path.name == "package.json":
        return [f"js:{name}" for name in json.loads(text).get("dependencies", {})]
    if path.name == "Cargo.toml":
        return [f"rs:{name}" for name in _crates(tomllib.loads(text))]
    specs = tomllib.loads(text).get("project", {}).get("dependencies", [])
    return [f"py:{re.split(r'[<>=\[;~! ]', spec, maxsplit=1)[0].lower().replace('_', '-')}" for spec in specs]


def scan_packages(repo_root: Path, pruned: frozenset[str]) -> dict[str, set[str]]:
    found: dict[str, set[str]] = {}
    for path in _manifests(repo_root, pruned):
        for name in _dependencies(path):
            found.setdefault(name, set()).add(path.relative_to(repo_root).as_posix())
    return found
