from __future__ import annotations

import numpy as np

from agent.drawings import sheet_moves


def _door(grid: np.ndarray, row: int, column: int) -> None:
    grid[row : row + 6, column] = True
    grid[row, column : column + 6] = True


def test_two_equal_pieces_taken_away_and_one_drawn_again_is_one_move_from_the_nearer():
    removed = np.zeros((40, 80), dtype=bool)
    added = np.zeros_like(removed)
    _door(removed, 10, 10)
    _door(removed, 10, 50)
    _door(added, 10, 18)
    sheet = (0.0, 0.0, 80 * sheet_moves.PT_PER_MM, 40 * sheet_moves.PT_PER_MM)

    moves = sheet_moves.measured(removed, added, [sheet], tolerance=0, cell_mm=1.0)

    assert [move.shift_mm for move in moves] == [(8.0, 0.0)]
