from __future__ import annotations

import ast
from collections.abc import Iterator
from pathlib import Path

from agent.common.estate_paths import AGENT_FILE_ROOTS
from agent.common.estate_paths import LEGACY_DRAFT_ROOT

ROOT = Path(__file__).resolve().parents[4]
HOME = ROOT / "packages" / "agent" / "src" / "agent" / "common" / "estate_paths.py"
ROOTS = frozenset({*AGENT_FILE_ROOTS.values(), LEGACY_DRAFT_ROOT})
SOURCES = ("packages/agent/src", "packages/knowledge-layer/src", "apps/agent-host/src")


def _literals(node: ast.expr | None) -> Iterator[ast.Constant]:
    if isinstance(node, ast.Constant) and isinstance(node.value, str):
        yield node
    elif isinstance(node, ast.Tuple | ast.List | ast.Set):
        for element in node.elts:
            yield from _literals(element)
    elif isinstance(node, ast.Dict):
        for value in node.values:
            yield from _literals(value)


def _copied_roots(source: str) -> list[tuple[int, str]]:
    return [
        (literal.lineno, literal.value)
        for node in ast.walk(ast.parse(source))
        if isinstance(node, ast.Assign | ast.AnnAssign)
        for literal in _literals(node.value)
        if literal.value in ROOTS
    ]


def test_an_agent_file_root_is_spelled_only_where_the_backend_routes_it():
    found = [
        f"{path.relative_to(ROOT)}:{line} {value}"
        for folder in SOURCES
        for path in sorted((ROOT / folder).rglob("*.py"))
        if path != HOME
        for line, value in _copied_roots(path.read_text(encoding="utf-8"))
    ]

    assert found == [], f"Read the root from AGENT_FILE_ROOTS in agent.common.estate_paths, never a copy: {found}"


def test_the_check_sees_a_copied_root():
    assert _copied_roots('DRAFT_ROOT = "/drafts/"\nROOTS = ("/skills/", "/x/")\nA: str = "/context/"\n') == [
        (1, "/drafts/"),
        (2, "/skills/"),
        (3, "/context/"),
    ]
    assert _copied_roots('DRAFT_ROOT = AGENT_FILE_ROOTS["drafts"]\npath = f"/drafts/{name}"\n') == []
