"""Stands in for the official server's shape functions, which only its result_query tool calls and the connector does
not: they would bring Shapely, NumPy and GEOS, whose LGPL the packaged program would have to answer for."""

from collections.abc import Callable
from typing import Any, NoReturn


def _left_out(*_: Any) -> NoReturn:
    raise ValueError("Functions on shapes are left out of this program.")


class ShapeFunctions:
    def __getattr__(self, _name: str) -> Callable[..., NoReturn]:
        return _left_out


class Union:
    step = finalize = _left_out
