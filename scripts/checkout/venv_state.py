from __future__ import annotations

import json
import tomllib
from importlib import metadata
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]


def workspace_members(root: Path = ROOT) -> list[Path]:
    project = tomllib.loads((root / "pyproject.toml").read_text(encoding="utf-8"))
    return [root / member for member in project["tool"]["uv"]["workspace"]["members"]]


def declared_entry_points(project: dict) -> set[tuple[str, str, str]]:
    groups = project.get("entry-points", {})
    return {(group, name, value) for group, points in groups.items() for name, value in points.items()}


def distribution_problem(member: Path, distribution: metadata.Distribution, project: dict) -> str | None:
    name = project["name"]
    origin = json.loads(distribution.read_text("direct_url.json") or "{}").get("url", "")
    if origin and origin != member.as_uri():
        return f"{name} is installed from {origin}, not from {member}"
    installed = {(point.group, point.name, point.value) for point in distribution.entry_points}
    changed = sorted(name for _, name, _ in declared_entry_points(project) ^ installed)
    if changed:
        return f"{name} was installed before its entry points changed ({', '.join(changed)})"
    return None


def problems(root: Path = ROOT) -> list[str]:
    found = []
    for member in workspace_members(root):
        project = tomllib.loads((member / "pyproject.toml").read_text(encoding="utf-8"))["project"]
        for distribution in metadata.distributions(name=project["name"]):
            if problem := distribution_problem(member, distribution, project):
                found.append(problem)
    return found


def explain(found: list[str]) -> str:
    return "This venv does not match this checkout. Fix: task setup\n  " + "\n  ".join(found)


def require_current(root: Path = ROOT) -> None:
    if found := problems(root):
        raise SystemExit(explain(found))


if __name__ == "__main__":
    require_current()
