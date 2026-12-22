from __future__ import annotations

from collections.abc import Iterable
from typing import Any

from shapely.geometry import Polygon
from shapely.geometry import box
from shapely.geometry.base import BaseGeometry
from shapely.ops import nearest_points
from shapely.ops import unary_union

from .parcels import Parcel
from .site import Footprint
from .site import Site
from .site_ops import fraction
from .site_ops import inset
from .site_ops import named_shape
from .site_ops import shared_edges

MAX_DRAWN = 400

_LEAST_MARGIN_M = 8.0
_MARGIN_SHARE = 0.3
_SIMPLIFIED_M = 0.02

Point = list[float]


class _Sheet:
    """The site in metres from the drawing's top left corner, north up."""

    def __init__(self, site: Site, shown: BaseGeometry, margin: float) -> None:
        self._unit = site.metres_per_unit or 1.0
        west, south, east, north = shown.bounds
        reach = margin / self._unit
        self.window = box(west - reach, south - reach, east + reach, north + reach)
        self._west, self._north = west - reach, north + reach

    @property
    def size(self) -> tuple[float, float]:
        west, south, east, north = self.window.bounds
        return round((east - west) * self._unit, 2), round((north - south) * self._unit, 2)

    def point(self, x: float, y: float) -> Point:
        return [round((x - self._west) * self._unit, 2), round((self._north - y) * self._unit, 2)]

    def rings(self, shape: BaseGeometry) -> list[list[Point]]:
        drawn = shape.intersection(self.window).simplify(_SIMPLIFIED_M / self._unit)
        polygons = [piece for piece in getattr(drawn, "geoms", [drawn]) if isinstance(piece, Polygon)]
        rings = [ring for polygon in polygons for ring in (polygon.exterior, *polygon.interiors)]
        return [[self.point(*at[:2]) for at in ring.coords[:-1]] for ring in rings if not ring.is_empty]

    def seat(self, shape: BaseGeometry, clear_of: BaseGeometry) -> Point:
        shown = shape.intersection(self.window)
        free = shown.difference(clear_of)
        seat = (shown if free.is_empty else free).representative_point()
        return self.point(seat.x, seat.y)


def plan_of(site: Site, operation: str, parcel: str = "", between: Iterable[str] = (), **given: Any) -> dict | None:
    """What a view draws of one answer; None where the drawing has no metres or shows too much for one picture."""
    if site.metres_per_unit is None:
        return None
    subject = site.parcel(parcel) if operation in {"parcel", "setbacks", "buildable"} else None
    pair = [named_shape(site, name) for name in between] if operation == "distance" else []
    shapes = [found.polygon for found in site.parcels if found.polygon is not None]
    everything = [*shapes, *(footprint.polygon for footprint in site.footprints)]
    centre = [subject.polygon] if subject and subject.polygon else [shape for shape in pair if shape]
    if not everything or (operation in {"parcel", "setbacks", "buildable", "distance"} and not centre):
        return None
    shown = unary_union(centre or everything)
    extent = max(shown.bounds[2] - shown.bounds[0], shown.bounds[3] - shown.bounds[1]) * site.metres_per_unit
    sheet = _Sheet(site, shown, max(extent * _MARGIN_SHARE, _LEAST_MARGIN_M) if centre else _LEAST_MARGIN_M)
    parcels = [found for found in site.parcels if found.polygon is not None and found.polygon.intersects(sheet.window)]
    buildings = [footprint for footprint in site.footprints if footprint.polygon.intersects(sheet.window)]
    if len(parcels) + len(buildings) > MAX_DRAWN:
        return None
    built = unary_union([footprint.polygon for footprint in buildings])
    width, height = sheet.size
    return {
        "width": width,
        "height": height,
        "basis": _basis(site, [subject] if subject else parcels),
        "parcels": [_parcel(site, sheet, found, built) for found in parcels],
        "buildings": [_building(site, sheet, footprint) for footprint in buildings],
        "subject": _subject(site, sheet, subject) if subject else None,
        "buildable": _buildable(site, sheet, subject, given) if subject and operation == "buildable" else None,
        "distance": _gap(site, sheet, pair[0], pair[1]) if len(centre) == 2 and pair else None,
    }


def _basis(site: Site, parcels: list[Parcel]) -> str:
    if not site.is_cadastre:
        return "drawn"
    return "surveyed" if all(parcel.boundary_cadastre for parcel in parcels) else "graphic"


def _parcel(site: Site, sheet: _Sheet, parcel: Parcel, built: BaseGeometry) -> dict:
    return {
        "number": site.label(parcel),
        "areaM2": round(parcel.area_m2 or 0.0, 1),
        "rings": sheet.rings(parcel.polygon),
        "seat": sheet.seat(parcel.polygon, built),
    }


def _building(site: Site, sheet: _Sheet, footprint: Footprint) -> dict:
    return {
        "number": footprint.number,
        "areaM2": round(site.square_metres(footprint.polygon.area), 1),
        "rings": sheet.rings(footprint.polygon),
    }


def _gap(site: Site, sheet: _Sheet, first: BaseGeometry, second: BaseGeometry) -> dict:
    here, there = nearest_points(first, second)
    return {
        "metres": round(site.metres(first.distance(second)), 2),
        "from": sheet.point(here.x, here.y),
        "to": sheet.point(there.x, there.y),
    }


def _built(site: Site, parcel: Parcel) -> float:
    return sum(footprint.polygon.intersection(parcel.polygon).area for footprint in site.on_parcel(parcel))


def _subject(site: Site, sheet: _Sheet, parcel: Parcel) -> dict:
    edges = shared_edges(site, parcel)
    return {
        "number": site.label(parcel),
        "areaM2": round(parcel.polygon.area, 1),
        "builtM2": round(_built(site, parcel), 1),
        "edges": [{"neighbour": neighbour, "metres": round(edge.length, 2)} for neighbour, edge in edges],
        "setbacks": [
            {"building": footprint.number, "neighbour": neighbour, **_gap(site, sheet, footprint.polygon, edge)}
            for footprint in site.on_parcel(parcel)
            for neighbour, edge in edges
        ],
    }


def _buildable(site: Site, sheet: _Sheet, parcel: Parcel, given: dict[str, Any]) -> dict:
    everywhere, by_neighbour = given.get("setback_m"), given.get("setbacks") or {}
    coverage, density = fraction(given.get("coverage_limit")), given.get("density_limit")
    remaining = inset(site, parcel, everywhere or 0.0, by_neighbour)
    kept = everywhere is not None or bool(by_neighbour)
    return {
        "areaM2": round(remaining.area, 1) if kept else None,
        "rings": sheet.rings(remaining) if kept else [],
        "footprintLimitM2": None if coverage is None else round(coverage * parcel.polygon.area, 1),
        "floorLimitM2": None if density is None else round(density * parcel.polygon.area, 1),
    }
