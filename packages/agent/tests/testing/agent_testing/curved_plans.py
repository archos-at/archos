"""Rooms with curved walls drawn as Béziers or as exploded short lines, at 1:100, with their true areas."""

from __future__ import annotations

import math
from collections.abc import Callable
from dataclasses import dataclass

from knowledge_layer_testing.sheet_fixtures import A3_LANDSCAPE
from knowledge_layer_testing.sheet_fixtures import SheetPage
from shapely.geometry import Polygon
from shapely.geometry import box

from agent.drawings.sheet_scale import Calibration

PER_METRE = 72 / 0.0254 / 100
ORIGIN = (200.0, 150.0)
WALL_PT = 0.5
DETAIL_PT = 0.18
CALIBRATION = Calibration((0.0, 0.0, *A3_LANDSCAPE), 1 / PER_METRE, 300.0, "curved plans")


@dataclass(frozen=True)
class CurvedPlan:
    name: str
    page: SheetPage
    probes: tuple[tuple[str, tuple[float, float], float], ...]  # (room, a point in it in metres, its true area)


def pt(x: float, y: float) -> tuple[float, float]:
    return ORIGIN[0] + x * PER_METRE, ORIGIN[1] + y * PER_METRE


def arc(page: SheetPage, centre: tuple[float, float], r: float, degrees: tuple[float, float]) -> None:
    (cx, cy), (a0, a1) = centre, degrees
    pieces = max(1, math.ceil(abs(a1 - a0) / 90 - 1e-9))
    step = (a1 - a0) / pieces
    for k in range(pieces):
        t0, t1 = math.radians(a0 + k * step), math.radians(a0 + (k + 1) * step)
        h = 4 / 3 * math.tan((t1 - t0) / 4) * r
        p0 = (cx + r * math.cos(t0), cy + r * math.sin(t0))
        p3 = (cx + r * math.cos(t1), cy + r * math.sin(t1))
        p1 = (p0[0] - h * math.sin(t0), p0[1] + h * math.cos(t0))
        p2 = (p3[0] + h * math.sin(t1), p3[1] - h * math.cos(t1))
        page.curve(pt(*p0), pt(*p1), pt(*p2), pt(*p3))


def lines_arc(
    page: SheetPage, centre: tuple[float, float], r: float, degrees: tuple[float, float], step: float
) -> None:
    (cx, cy), (a0, a1) = centre, degrees
    pieces = max(1, round(abs(a1 - a0) / step))
    angles = [math.radians(a0 + (a1 - a0) * k / pieces) for k in range(pieces + 1)]
    page.polyline([pt(cx + r * math.cos(a), cy + r * math.sin(a)) for a in angles])


def disc(centre: tuple[float, float], r: float, degrees: tuple[float, float] = (0, 360)) -> Polygon:
    (cx, cy), (a0, a1) = centre, degrees
    rim = [
        (
            cx + r * math.cos(math.radians(a0 + (a1 - a0) * k / 720)),
            cy + r * math.sin(math.radians(a0 + (a1 - a0) * k / 720)),
        )
        for k in range(721)
    ]
    return Polygon(rim if a1 - a0 >= 360 else [(cx, cy), *rim])


def round_room() -> CurvedPlan:
    page = SheetPage()
    page.style(width=WALL_PT)
    arc(page, (0, 0), 4.0, (0, 360))
    arc(page, (0, 0), 3.7, (0, 360))
    y = math.sqrt(3.7**2 - 0.06**2)
    for x in (-0.06, 0.06):
        page.line(*pt(x, -y), *pt(x, -0.45))
        page.line(*pt(x, 0.45), *pt(x, y))
    page.style(width=DETAIL_PT)
    page.line(*pt(0.06, -0.45), *pt(0.96, -0.45))
    arc(page, (0.06, -0.45), 0.9, (0, 90))
    inner = disc((0, 0), 3.7)
    left, right = inner.intersection(box(-9, -9, -0.06, 9)), inner.intersection(box(0.06, -9, 9, 9))
    return CurvedPlan("round room", page, (("left half", (-2, 1), left.area), ("right half", (2, 1.5), right.area)))


def curved_facade() -> CurvedPlan:
    page = SheetPage()
    page.style(width=WALL_PT)
    page.polyline([pt(-0.25, 0), pt(-0.25, -5.25), pt(10.25, -5.25), pt(10.25, 0)])
    page.polyline([pt(0, 0), pt(0, -5), pt(10, -5), pt(10, 0)])
    r = (5.0**2 + 1.5**2) / (2 * 1.5)
    cy = 1.5 - r
    half = math.degrees(math.asin(5 / r))
    arc(page, (5, cy), r, (90 - half, 90 + half))
    outer = math.degrees(math.asin(5.25 / (r + 0.25)))
    arc(page, (5, cy), r + 0.25, (90 - outer, 90 + outer))
    for x in (4.94, 5.06):
        page.line(*pt(x, -5), *pt(x, -3.1))
        page.line(*pt(x, -2.1), *pt(x, 1.5 - (r - math.sqrt(r * r - (x - 5) ** 2))))
    inner = disc((5, cy), r).intersection(box(0, -5, 10, 9)).union(box(0, -5, 10, 0))
    left, right = inner.intersection(box(0, -9, 4.94, 9)), inner.intersection(box(5.06, -9, 10, 9))
    return CurvedPlan("curved façade", page, (("left room", (2, -1), left.area), ("right room", (8, 0.5), right.area)))


def rounded_corner() -> CurvedPlan:
    page = SheetPage()
    page.style(width=WALL_PT)
    r = 2.0
    page.polyline([pt(6, 0), pt(0, 0), pt(0, 6), pt(6 - r, 6)])
    page.line(*pt(6, 6 - r), *pt(6, 0))
    page.polyline([pt(6.2, 0), pt(6.2, -0.2), pt(-0.2, -0.2), pt(-0.2, 6.2), pt(6 - r, 6.2)])
    page.line(*pt(6.2, 6 - r), *pt(6.2, 0))
    for radius in (r, r + 0.2):
        arc(page, (6 - r, 6 - r), radius, (0, 30))
        arc(page, (6 - r, 6 - r), radius, (60, 90))
    page.style(width=DETAIL_PT)
    arc(page, (6 - r, 6 - r), r + 0.1, (30, 60))
    arc(page, (0, 0), 0.9, (0, 90))
    page.line(*pt(0, 0.9), *pt(0, 0))
    arc(page, (6, 0), 0.8, (90, 180))
    room = box(0, 0, 6, 6).difference(box(6 - r, 6 - r, 6, 6)).union(disc((6 - r, 6 - r), r, (0, 90)))
    return CurvedPlan("rounded corner with a window", page, (("room", (3, 3), room.area),))


def apse() -> CurvedPlan:
    page = SheetPage()
    page.style(width=WALL_PT)
    page.polyline([pt(0, 3), pt(0, 0), pt(8, 0)])
    page.line(*pt(0, 3), *pt(8, 3))
    page.polyline([pt(-0.3, 3.3), pt(-0.3, -0.3), pt(8, -0.3)])
    page.line(*pt(-0.3, 3.3), *pt(8, 3.3))
    arc(page, (8, 1.5), 1.5, (-90, 90))
    arc(page, (8, 1.5), 1.8, (-90, 90))
    room = box(0, 0, 8, 3).union(disc((8, 1.5), 1.5, (-90, 90)))
    return CurvedPlan("hall with apse", page, (("hall", (3, 1.5), room.area), ("in the apse", (8.9, 1.5), room.area)))


def exploded_oval() -> CurvedPlan:
    page = SheetPage()
    page.style(width=WALL_PT)
    r, t, length = 2.5, 0.25, 4.0
    lines_arc(page, (0, 0), r, (90, 270), 4)
    lines_arc(page, (0, 0), r + t, (90, 270), 6)
    lines_arc(page, (length, 0), r, (-90, 90), 4)
    lines_arc(page, (length, 0), r + t, (-90, 90), 6)
    for y in (r, -r, r + t, -r - t):
        page.line(*pt(0, y), *pt(length, y))
    page.style(width=DETAIL_PT)
    lines_arc(page, (1.0, -r), 0.9, (0, 90), 5)
    page.line(*pt(1.0, -r), *pt(1.0, -r + 0.9))
    room = disc((0, 0), r).union(disc((length, 0), r)).union(box(0, -r, length, r))
    return CurvedPlan("exploded arcs", page, (("oval", (2, 0.5), room.area), ("near the curve", (-1.8, 0), room.area)))


def hatched_curve() -> CurvedPlan:
    page = SheetPage()
    page.style(width=WALL_PT)
    r = 5.0
    arc(page, (0, 0), r, (0, 90))
    arc(page, (0, 0), r + 0.5, (0, 90))
    page.polyline([pt(r + 0.5, 0), pt(0, 0), pt(0, r + 0.5)])
    page.polyline([pt(r + 0.5, -0.25), pt(-0.25, -0.25), pt(-0.25, r + 0.5)])
    page.style(width=0.13)
    for k in range(1, 30):
        a = math.radians(3 * k)
        page.line(*pt(r * math.cos(a), r * math.sin(a)), *pt((r + 0.5) * math.cos(a), (r + 0.5) * math.sin(a)))
    return CurvedPlan("hatched curved wall", page, (("quarter", (1.5, 1.5), disc((0, 0), r, (0, 90)).area),))


PLANS: tuple[Callable[[], CurvedPlan], ...] = (
    round_room,
    curved_facade,
    rounded_corner,
    apse,
    exploded_oval,
    hatched_curve,
)
