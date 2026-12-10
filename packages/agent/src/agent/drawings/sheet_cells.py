from __future__ import annotations

import numpy as np


def grown(cells: np.ndarray, radius: int) -> np.ndarray:
    out = cells.copy()
    for _ in range(radius):
        step = out.copy()
        step[1:, :] |= out[:-1, :]
        step[:-1, :] |= out[1:, :]
        step[:, 1:] |= out[:, :-1]
        step[:, :-1] |= out[:, 1:]
        out = step
    return out


def shifted(cells: np.ndarray, rows: int, columns: int) -> np.ndarray:
    out = np.zeros_like(cells)
    height, width = cells.shape
    out[max(0, rows) : height + min(0, rows), max(0, columns) : width + min(0, columns)] = cells[
        max(0, -rows) : height - max(0, rows), max(0, -columns) : width - max(0, columns)
    ]
    return out


def _neighbours(marked: np.ndarray, row: int, column: int) -> list[tuple[int, int]]:
    rows, columns = marked.shape
    around = [(row + dr, column + dc) for dr in (-1, 0, 1) for dc in (-1, 0, 1)]
    return [(r, c) for r, c in around if 0 <= r < rows and 0 <= c < columns and marked[r, c]]


def _component(marked: np.ndarray, seen: np.ndarray, start: tuple[int, int]) -> list[tuple[int, int]]:
    stack, members = [start], []
    seen[start] = True
    while stack:
        here = stack.pop()
        members.append(here)
        fresh = [place for place in _neighbours(marked, *here) if not seen[place]]
        for place in fresh:
            seen[place] = True
        stack.extend(fresh)
    return members


def components(marked: np.ndarray) -> list[list[tuple[int, int]]]:
    seen = np.zeros_like(marked, dtype=bool)
    starts = [(int(r), int(c)) for r, c in zip(*np.nonzero(marked), strict=True)]
    return [_component(marked, seen, start) for start in starts if not seen[start]]
