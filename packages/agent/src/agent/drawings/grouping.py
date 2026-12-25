from __future__ import annotations

from collections import defaultdict
from collections.abc import Iterable


def _root(parent: list[int], node: int) -> int:
    while parent[node] != node:
        parent[node] = parent[parent[node]]
        node = parent[node]
    return node


def joined(count: int, pairs: Iterable[tuple[int, int]]) -> list[list[int]]:
    """The members of 0..count-1 that the pairs connect, each group in order and the groups by their lowest member."""
    parent = list(range(count))
    for first, second in pairs:
        parent[_root(parent, first)] = _root(parent, second)
    groups: dict[int, list[int]] = defaultdict(list)
    for node in range(count):
        groups[_root(parent, node)].append(node)
    return list(groups.values())
