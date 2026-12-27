from __future__ import annotations

from dataclasses import dataclass

import numpy as np


@dataclass(frozen=True)
class _Tread:
    z: float
    centre: np.ndarray
    span: tuple[float, float, float, float]


@dataclass(frozen=True)
class _Flight:
    treads: list[_Tread]
    risers: list[float]
    base_riser_used: bool
    goings: list[float]
    clear_width: float
    total_going: float
    total_rise: float
    across: np.ndarray
    nosings: np.ndarray
    landing_below: bool = False
    landing_above: bool = False


@dataclass(frozen=True)
class _Body:
    flights: list[_Flight]
    landings: int
    refusals: list[str]


@dataclass(frozen=True)
class _Running:
    normal: np.ndarray
    rise: float
    run: float
    width: float
    uphill: np.ndarray | None
    corners: np.ndarray


@dataclass(frozen=True)
class _Rake:
    corners: np.ndarray
    normal: np.ndarray
    length: float
