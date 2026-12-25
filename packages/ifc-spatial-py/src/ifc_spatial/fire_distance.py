from __future__ import annotations

import math
from collections.abc import Sequence
from typing import Any

import numpy as np
import shapely

from ifc_spatial.fire_constants import BOUNDARY_TERMS
from ifc_spatial.fire_constants import NOT_OCCUPIED_TERMS

from . import operators as op
from .briefing import normalise
from .envelope import Answer
from .envelope import MissingFact
from .envelope import computed
from .envelope import undecidable
from .model import AIR_TYPES
from .model import SpatialModel

ARC_STEP = math.radians(1.0)


def distance_to_site_boundary(model: SpatialModel, global_id: str | None = None) -> Answer[dict[str, Any]]:
    method = "distanceToSiteBoundary(model)" if global_id is None else f"distanceToSiteBoundary({global_id})"
    subject = None if global_id is None else op._require(model, global_id, method)

    boundary = _site_boundary(model)
    if boundary is None:
        return undecidable(
            from_=[] if global_id is None else [global_id],
            method=method,
            provenance="computed",
            missing=MissingFact(
                what="Grundstücksgrenze — keine Geometrie am IfcSite und keine IfcAnnotation dafür",
                remedy=(
                    "Dieser Export enthält die Grundstücksgrenze nicht. Ein IfcSite ist zwar vorhanden, trägt "
                    "aber keine Repräsentation, und es gibt keine Annotation, die eine Grenze beschreibt. "
                    "Abhilfe im CAD: die Grundstücksgrenze aus dem Kataster- bzw. Vermessungsplan als "
                    "geschlossenen Linienzug am IfcSite mitexportieren (Repräsentation „FootPrint“) oder als "
                    "IfcAnnotation mit sprechendem Namen („Grundstücksgrenze“). Eine Georeferenzierung "
                    "(RefLatitude/RefLongitude, IfcMapConversion) genügt dafür NICHT — sie verortet das "
                    "Modell auf der Erde, sie zeichnet die Parzelle nicht. Ein Abstand aus der Hüllbox des "
                    "Geländes wird hier bewusst NICHT gebildet: er sähe wie eine Messung aus und wäre eine "
                    "Erfindung."
                ),
                elements=None if global_id is None else [global_id],
            ),
        )

    subjects: list[Any]
    if subject is not None:
        subjects = [subject]
    else:
        subjects = [
            element
            for element in model.file.by_type("IfcProduct")
            if element.is_a() not in AIR_TYPES
            and model.kind_of(element) == "element"
            and getattr(element, "GlobalId", None)
        ]
    if not subjects:
        return undecidable(
            from_=[],
            method=method,
            provenance="computed",
            missing=MissingFact(
                what="kein Bauteil mit Körpergeometrie",
                remedy=(
                    "Dieses Modell enthält kein physisches Bauteil, dessen Abstand zur Grenze gemessen werden "
                    "könnte. Das Modell mit Körpergeometrie exportieren."
                ),
            ),
        )

    outline = shapely.multilinestrings([shapely.linestrings(line) for line in boundary["lines"]])
    measured: list[dict[str, Any]] = []
    for element in subjects:
        geo = model.geometry(element.GlobalId)
        if geo is None:
            continue
        distance, on_element, on_boundary = _nearest_points(geo.triangles, outline)
        measured.append(
            {
                "globalId": element.GlobalId,
                "name": model.label(element),
                "ifcType": element.is_a(),
                "distance": round(distance, 4),
                "pointOnElement": [round(float(c), 4) for c in on_element],
                "pointOnBoundary": [round(float(c), 4) for c in on_boundary],
            }
        )

    if not measured:
        return op._no_geometry(model, subjects[0], method, [s.GlobalId for s in subjects])

    measured.sort(key=lambda entry: (entry["distance"], entry["globalId"]))
    nearest = measured[0]
    body = model.geometry(nearest["globalId"]).triangles
    outside = _reaches_outside(body, boundary["lines"]) if boundary["closed"] else None

    caveat = [
        "Waagrechter Abstand zwischen dem Bauteilkörper und dem Grenzlinienzug, in der Grundrissebene "
        "gemessen. Nichts aus dem Regelwerk angewandt: welchen Abstand die Bestimmung verlangt, ergibt sich "
        "aus ihr und aus dem Bebauungsplan, nicht aus diesem Modell.",
        f"Die Grenze stammt aus: {boundary['via']}. Ihre Richtigkeit ist eine Eigenschaft des Exports — "
        "maßgeblich ist der Vermessungs- bzw. Katasterplan.",
    ]
    if not boundary["closed"]:
        caveat.append(
            "Der Linienzug ist NICHT geschlossen (erster und letzter Punkt fallen nicht zusammen). Gemessen "
            "wurde ausschließlich auf die GEZEICHNETEN Strecken — der Zug wird nicht rechnerisch geschlossen, "
            "denn die Schlusslinie hat niemand gezeichnet und ein Abstand darauf wäre erfunden. Fehlt hier "
            "eine Seite des Grundstücks, ist der gemeldete Abstand zu GROSS, und das ist die gefährliche "
            "Richtung: die fehlende Seite kann die nächstgelegene sein. Ob innen oder außen liegt, wird für "
            "einen offenen Zug nicht bestimmt."
        )
    if outside:
        caveat.append(_outside_caveat(nearest["distance"]))
    listed = measured[:10]
    if global_id is None:
        caveat.append(
            f"Geprüft wurden {len(measured)} Bauteile; genannt ist das nächstgelegene "
            f"(„{nearest['name'] or nearest['globalId']}“). Räume und Öffnungen sind ausgenommen, sie sind "
            f"Luft. Unter „elemente“ stehen die {len(listed)} nächstgelegenen der {len(measured)} geprüften "
            "Bauteile, nach Abstand sortiert"
            + (
                "; das sind alle."
                if len(listed) == len(measured)
                else f" — die {len(measured) - len(listed)} entfernteren sind NICHT enthalten."
            )
        )

    return computed(
        {
            "distance": nearest["distance"],
            "nearest": nearest,
            "boundary": {
                "via": boundary["via"],
                "globalId": boundary["globalId"],
                "points": sum(len(line) for line in boundary["lines"]),
                "closed": boundary["closed"],
            },
            "outside": outside,
            "elements": listed,
        },
        unit="m",
        tolerance=op.DIMENSION_TOLERANCE,
        from_=[boundary["globalId"], nearest["globalId"]],
        method=method,
        caveat=" ".join(caveat),
    )


def _outside_caveat(distance: float) -> str:
    if distance <= op.COORDINATE_TOLERANCE:
        return (
            "Der Grenzlinienzug schneidet das nächstgelegene Bauteil: ein Teil davon liegt AUSSERHALB, der Abstand "
            "ist 0. Auch das ist zuerst ein Befund über den Export — Modell und Grenze können auf verschiedenen "
            "Bezugspunkten stehen — und erst danach eine Aussage über das Bauwerk."
        )
    return (
        "Der nächstgelegene Punkt des Bauwerks liegt AUSSERHALB des Grenzlinienzugs. Das ist zuerst ein "
        "Befund über den Export — Modell und Grenze stehen vermutlich auf verschiedenen Bezugspunkten — "
        "und erst danach eine Aussage über das Bauwerk. Der gemeldete Abstand ist in diesem Fall der "
        "Abstand nach außen."
    )


def _site_boundary(model: SpatialModel) -> dict[str, Any] | None:
    for site in model.file.by_type("IfcSite"):
        found = _drawn_lines(model, site)
        if found is not None:
            return {
                "globalId": site.GlobalId,
                "via": f"IfcSite „{model.label(site) or site.GlobalId}“, Repräsentation „{found[1]}“",
                "lines": found[0],
                "closed": all(_is_closed(line) for line in found[0]),
            }

    try:
        annotations = model.file.by_type("IfcAnnotation")
    except RuntimeError:
        annotations = []
    for annotation in annotations:
        label = " ".join(
            str(value)
            for value in (annotation.Name, getattr(annotation, "ObjectType", None), annotation.Description)
            if value
        )
        if _matching_term(label, BOUNDARY_TERMS) is None:
            continue
        found = _drawn_lines(model, annotation)
        if found is not None:
            return {
                "globalId": annotation.GlobalId,
                "via": f"IfcAnnotation „{model.label(annotation) or annotation.GlobalId}“",
                "lines": found[0],
                "closed": all(_is_closed(line) for line in found[0]),
            }
    return None


def _drawn_lines(model: SpatialModel, product: Any) -> tuple[list[np.ndarray], str] | None:
    import ifcopenshell.util.placement as placement_util

    representation = getattr(product, "Representation", None)
    if representation is None:
        return None
    try:
        matrix = placement_util.get_local_placement(product.ObjectPlacement)
    except Exception:
        matrix = np.eye(4)

    for shape in representation.Representations or []:
        pieces = [np.array(piece, dtype=float) for piece in _pieces_of_items(shape.Items or []) if len(piece) >= 2]
        if not pieces:
            continue
        world = [((matrix[:3, :3] @ piece.T).T + matrix[:3, 3])[:, :2] * model.unit_scale for piece in pieces]
        return _joined(world), shape.RepresentationIdentifier or shape.RepresentationType or "?"
    return None


def _pieces_of_items(items: Sequence[Any]) -> list[list[tuple[float, float, float]]]:
    out: list[list[tuple[float, float, float]]] = []
    for item in items:
        if item.is_a("IfcPolyline"):
            out.append([_xyz(point) for point in item.Points])
        elif item.is_a("IfcIndexedPolyCurve"):
            out.append(_indexed_line(item))
        elif item.is_a("IfcGeometricSet") or item.is_a("IfcGeometricCurveSet"):
            out.extend(_pieces_of_items(item.Elements or []))
        elif item.is_a("IfcCompositeCurve"):
            for segment in item.Segments or []:
                out.extend(_pieces_of_items([segment.ParentCurve]))
    return out


def _indexed_line(curve: Any) -> list[tuple[float, float, float]]:
    points = [_xyz_tuple(entry) for entry in getattr(curve.Points, "CoordList", None) or []]
    if not curve.Segments:
        return points
    line: list[tuple[float, float, float]] = []
    for segment in curve.Segments:
        corners = [points[index - 1] for index in segment.wrappedValue]
        line.extend(_arc(*corners) if segment.is_a("IfcArcIndex") else corners)
    return line


def _arc(
    start: tuple[float, float, float], middle: tuple[float, float, float], end: tuple[float, float, float]
) -> list[tuple[float, float, float]]:
    ax, ay = middle[0] - start[0], middle[1] - start[1]
    bx, by = end[0] - start[0], end[1] - start[1]
    turn = 2.0 * (ax * by - ay * bx)
    if abs(turn) < 1e-12:
        return [start, middle, end]
    a_squared, b_squared = ax * ax + ay * ay, bx * bx + by * by
    cx, cy = (by * a_squared - ay * b_squared) / turn, (ax * b_squared - bx * a_squared) / turn
    first = math.atan2(-cy, -cx)
    swept = (math.atan2(by - cy, bx - cx) - first) % math.tau
    if turn < 0:
        swept -= math.tau
    radius = math.hypot(cx, cy)
    steps = max(2, math.ceil(abs(swept) / ARC_STEP))
    angles = [first + swept * step / steps for step in range(1, steps)]
    centre = start[0] + cx, start[1] + cy
    drawn = [(centre[0] + radius * math.cos(a), centre[1] + radius * math.sin(a), start[2]) for a in angles]
    return [start, *drawn, end]


def _joined(pieces: list[np.ndarray]) -> list[np.ndarray]:
    """The pieces that continue each other as one line, whichever way each of them was drawn."""
    lines: list[np.ndarray] = []
    left = list(pieces)
    while left:
        line = left.pop(0)
        while not _is_closed(line):
            ways = ((index, way) for index, piece in enumerate(left) for way in (piece, piece[::-1]))
            following = next(((i, way) for i, way in ways if not _is_closed(way) and _meet(line[-1], way[0])), None)
            if following is None:
                break
            del left[following[0]]
            line = np.vstack([line, following[1][1:]])
        lines.append(line)
    return lines


def _xyz(point: Any) -> tuple[float, float, float]:
    return _xyz_tuple(point.Coordinates)


def _xyz_tuple(coordinates: Sequence[float]) -> tuple[float, float, float]:
    values = [float(c) for c in coordinates]
    while len(values) < 3:
        values.append(0.0)
    return values[0], values[1], values[2]


def _meet(one: np.ndarray, other: np.ndarray) -> bool:
    return float(np.linalg.norm(one - other)) < op.COORDINATE_TOLERANCE


def _is_closed(line: np.ndarray) -> bool:
    return len(line) >= 3 and _meet(line[0], line[-1])


def _nearest_points(triangles: np.ndarray, outline: Any) -> tuple[float, np.ndarray, np.ndarray]:
    plan = shapely.polygons(triangles[:, :, :2])
    distances = shapely.distance(plan, outline)
    index = int(np.argmin(distances))
    on_element, on_boundary = shapely.get_coordinates(shapely.shortest_line(plan[index], outline))
    return float(distances[index]), on_element, on_boundary


def _reaches_outside(triangles: np.ndarray, rings: Sequence[np.ndarray]) -> bool:
    plot = shapely.union_all([shapely.make_valid(shapely.Polygon(ring)) for ring in rings])
    edges = shapely.linestrings(triangles[:, [0, 1, 2, 0], :2])
    return not bool(shapely.covers(shapely.buffer(plot, op.COORDINATE_TOLERANCE), edges).all())


def _matching_term(name: str | None, terms: Sequence[str] = NOT_OCCUPIED_TERMS) -> str | None:
    if not name:
        return None
    normalised = normalise(str(name))
    for term in terms:
        if term in normalised:
            return term
    return None


def _metres(value: float | None) -> str:
    if value is None:
        return "—"
    return f"{value:.3f} m".replace(".", ",")
