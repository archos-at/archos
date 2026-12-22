from __future__ import annotations

import ast
from pathlib import Path

ROOT = Path(__file__).resolve().parents[4]


def _shelf_identity_checks(source: str) -> list[int]:
    if "is Shelf." not in source and "is not Shelf." not in source:
        return []
    return [
        node.lineno
        for node in ast.walk(ast.parse(source))
        if isinstance(node, ast.Compare)
        for operator, right in zip(node.ops, node.comparators, strict=True)
        if isinstance(operator, ast.Is | ast.IsNot) and ast.unparse(right).startswith("Shelf.")
    ]


def test_a_shelf_is_compared_by_value():
    found = [
        f"{path.relative_to(ROOT)}:{line}"
        for folder in ("packages", "apps/agent-host")
        for path in sorted((ROOT / folder).rglob("*.py"))
        if ".venv" not in path.parts and "node_modules" not in path.parts
        for line in _shelf_identity_checks(path.read_text(encoding="utf-8"))
    ]

    assert found == [], f"A stamped document's shelf is a string, so `is Shelf.X` is never true: use == ({found})"


def test_the_check_sees_an_identity_comparison():
    assert _shelf_identity_checks("a = doc.shelf is Shelf.BASE\nb = doc.shelf is not Shelf.BASE\n") == [1, 2]
