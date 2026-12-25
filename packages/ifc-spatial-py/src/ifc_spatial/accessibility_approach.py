from __future__ import annotations

import math
from typing import Any

from ifc_spatial.accessibility_constants import _NOT_A_VERDICT
from ifc_spatial.accessibility_constants import INSCRIBED_STEPS
from ifc_spatial.accessibility_constants import MIN_OBSTACLE_AREA
from ifc_spatial.accessibility_constants import OUTSIDE_PROBE
from ifc_spatial.accessibility_floor import _frame_of
from ifc_spatial.accessibility_floor import _free_floor
from ifc_spatial.accessibility_floor import _no_plane
from ifc_spatial.accessibility_floor import _spaces_by_side
from ifc_spatial.accessibility_records import _Frame
from ifc_spatial.accessibility_records import _FreeFloor

from .clearance import opening_width
from .envelope import Answer
from .envelope import MissingFact
from .envelope import computed
from .envelope import undecidable
from .geometry import plan_silhouette
from .model import SpatialModel
from .operators import DIMENSION_TOLERANCE
from .operators import FENESTRATION
from .operators import _geometry_or_answer
from .operators import _require
from .operators import _wrong_kind


def clear_approach(model: SpatialModel, door_global_id: str) -> Answer[dict[str, Any]]:
    method = f"clearApproach({door_global_id})"
    subject = _require(model, door_global_id, method)
    if subject.is_a() not in FENESTRATION:
        _wrong_kind(
            subject,
            method,
            "clearApproach",
            "eine Tür, ein Fenster oder eine Öffnung",
            "für die Bewegungsfläche eines ganzen Raums: turningCircle(); "
            "für das lichte Maß: passageWidth bzw. openingWidth",
        )

    geo, missing = _geometry_or_answer(model, subject, method)
    if geo is None:
        return missing  # type: ignore[return-value]
    frame = _frame_of(model, subject)
    if frame is None:
        return _no_plane(model, subject, method)

    aperture, width, width_of = _strip_width(model, subject)
    if width is None:
        return undecidable(
            from_=[door_global_id],
            method=method,
            provenance="computed",
            missing=aperture.missing
            or MissingFact(
                what=f"die lichte Breite von {door_global_id}",
                remedy="Ohne lichte Breite ist die Breite des zu prüfenden Streifens unbestimmt.",
            ),
        )
    spaces = _spaces_by_side(model, subject, frame)
    sides: list[dict[str, Any]] = []
    for sign in (1.0, -1.0):
        sides.append(_approach_on(model, subject, frame, sign, spaces.get(sign), width))

    caveat = (
        f"{_NOT_A_VERDICT} Gemessen ist die Tiefe eines {width:.3f} m breiten Streifens — {width_of} — "
        "senkrecht vor der Öffnung, bis er zum ersten Mal aus der freien Bodenfläche herausragt. "
        "Der Hauptwert zählt nur FESTE Bauteile; „withFurnishing“ wiederholt ihn mit der losen Möblierung."
    )
    caveat += (
        " Nicht berücksichtigt ist der Schwenkbereich des Türblatts: es zählt in der Lage, in der es "
        "modelliert ist, und das ist in den meisten Exporten die geschlossene. Die seitliche Lage des "
        "Streifens ist die der Öffnung — ob daneben genug Platz zum Anfahren des Drückers ist, ist eine "
        "andere Frage als diese."
    )
    if any(s["space"] is None for s in sides):
        caveat += (
            " Auf mindestens einer Seite liegt kein IfcSpace: dort ist keine freie Bodenfläche definiert und "
            "die Tiefe bleibt offen (null, nicht 0). Abhilfe: den angrenzenden Raum als IfcSpace exportieren."
        )

    return computed(
        {"width": round(width, 4), "widthIsUpperBound": not aperture.decidable, "sides": sides},
        unit="m",
        tolerance=DIMENSION_TOLERANCE,
        from_=[door_global_id, *[s["space"] for s in sides if s["space"]]],
        method=method,
        caveat=caveat,
    )


def _strip_width(model: SpatialModel, subject: Any) -> tuple[Answer[dict[str, Any]], float | None, str]:
    from .door_passage import passage_width

    is_door = subject.is_a("IfcDoor")
    aperture = passage_width(model, subject.GlobalId) if is_door else opening_width(model, subject.GlobalId)
    found = aperture.value or {}
    width = found.get("width") if aperture.decidable else found.get("atMost")
    if not is_door:
        width_of = "die Rohbaulichte"
    elif aperture.decidable:
        width_of = "die lichte Durchgangsbreite"
    else:
        width_of = "die Obergrenze der lichten Durchgangsbreite"
    return aperture, None if width is None else float(width), width_of


def _approach_on(
    model: SpatialModel, element: Any, frame: _Frame, sign: float, space: Any | None, width: float
) -> dict[str, Any]:
    entry: dict[str, Any] = {
        "direction": [round(float(frame.normal[0] * sign), 4), round(float(frame.normal[1] * sign), 4)],
        "space": None,
        "spaceName": None,
        "depth": None,
        "limitedBy": [],
        "boundedByRoom": None,
        "withFurnishing": None,
        "because": "kein IfcSpace auf dieser Seite",
    }
    if space is None:
        return entry

    free = _free_floor(model, space, skip={element.GlobalId})
    if isinstance(free, Answer) or free is None:
        entry["because"] = "freie Bodenfläche dieses Raums nicht bestimmbar"
        return entry

    entry["space"] = space.GlobalId
    entry["spaceName"] = model.label(space)
    entry["because"] = None

    base = frame.outer_face(sign)
    reach = _reach_of(free.footprint) + OUTSIDE_PROBE
    fixed_depth = _strip_depth(frame, sign, base, width, free.fixed, reach)
    loose_depth = _strip_depth(frame, sign, base, width, free.furnished, reach)

    entry["depth"] = round(fixed_depth, 4)
    beyond = _strip(frame, sign, base, width, fixed_depth + 0.01)
    entry["boundedByRoom"] = bool(beyond.difference(free.footprint).area > MIN_OBSTACLE_AREA)
    entry["limitedBy"] = _limiting(model, frame, sign, base, width, fixed_depth, free, loose=False)
    entry["withFurnishing"] = {
        "depth": round(loose_depth, 4),
        "limitedBy": _limiting(model, frame, sign, base, width, loose_depth, free, loose=True),
    }
    return entry


def _reach_of(polygon: Any) -> float:
    min_x, min_y, max_x, max_y = polygon.bounds
    return float(math.hypot(max_x - min_x, max_y - min_y))


def _strip(frame: _Frame, sign: float, base: float, width: float, depth: float) -> Any:
    import shapely

    half = width / 2.0
    a = frame.point(frame.u_centre - half, base)
    b = frame.point(frame.u_centre + half, base)
    c = frame.point(frame.u_centre + half, base + sign * depth)
    d = frame.point(frame.u_centre - half, base + sign * depth)
    return shapely.Polygon([tuple(a), tuple(b), tuple(c), tuple(d)])


def _strip_depth(frame: _Frame, sign: float, base: float, width: float, free: Any, reach: float) -> float:
    if free is None or free.is_empty:
        return 0.0
    low, high = 0.0, reach
    for _ in range(INSCRIBED_STEPS):
        mid = (low + high) / 2.0
        try:
            outside = _strip(frame, sign, base, width, mid).difference(free).area
        except Exception:
            outside = 1.0
        if outside <= MIN_OBSTACLE_AREA:
            low = mid
        else:
            high = mid
    return low


def _limiting(
    model: SpatialModel,
    frame: _Frame,
    sign: float,
    base: float,
    width: float,
    depth: float,
    free: _FreeFloor,
    *,
    loose: bool,
) -> list[dict[str, Any]]:
    probe = _strip(frame, sign, base, width, depth + 0.10)
    found = []
    for obstacle in free.obstacles:
        if not loose and obstacle["counts"] == "furnished":
            continue
        geo = model.geometry(obstacle["globalId"])
        if geo is None:
            continue
        silhouette = plan_silhouette(geo.triangles)
        if silhouette is None:
            continue
        try:
            overlap = float(silhouette.intersection(probe).area)
        except Exception:
            continue
        if overlap <= MIN_OBSTACLE_AREA:
            continue
        found.append({**obstacle, "overlap": round(overlap, 4)})
    found.sort(key=lambda o: (-o["overlap"], o["globalId"]))
    return found
