from __future__ import annotations

import math
from collections.abc import Sequence
from typing import Any

from ifc_spatial.operators_bounds import _too_big_to_derive
from ifc_spatial.operators_bounds import bounds
from ifc_spatial.operators_constants import _DERIVED_BOUNDARY_CAVEAT
from ifc_spatial.operators_constants import _HORIZONTAL_SEPARATORS
from ifc_spatial.operators_constants import CONTACT
from ifc_spatial.operators_constants import DIMENSION_TOLERANCE
from ifc_spatial.operators_constants import FENESTRATION
from ifc_spatial.operators_constants import SEPARATOR_DEPTH_UNMEASURED
from ifc_spatial.operators_guards import _has
from ifc_spatial.operators_guards import _no_geometry
from ifc_spatial.operators_guards import _relation_missing
from ifc_spatial.operators_guards import _require
from ifc_spatial.operators_guards import _wrong_kind

from .envelope import Answer
from .envelope import ElementRef
from .envelope import MissingFact
from .envelope import computed
from .envelope import declared
from .envelope import undecidable
from .geometry import plan_footprint
from .model import CONTACT_BUDGET_SECONDS
from .model import SpatialModel

_MOST_NAMED = 5


def enclosed_by(model: SpatialModel, element_global_id: str) -> Answer[list[ElementRef]]:
    method = f"enclosedBy({element_global_id})"
    subject = _require(model, element_global_id, method)
    if model.kind_of(subject) == "space":
        _wrong_kind(
            subject,
            method,
            "enclosedBy",
            "ein Bauteil (Wand, Decke, Fenster)",
            "für einen Raum: bounds() liefert die begrenzenden Bauteile, adjacentSpaces() die Nachbarräume",
        )

    provides = _declared_rooms(subject)
    if provides:
        return declared(
            model.refs(provides),
            from_=[element_global_id, *[s.GlobalId for s in provides]],
            method=method,
        )

    spaces = _spaces_touching(model, subject, method)
    if isinstance(spaces, Answer):
        return spaces
    return computed(
        model.refs(spaces, via="geom.tree.select"),
        from_=[element_global_id, *[s.GlobalId for s in spaces]],
        method=method,
        caveat=_touching_caveat(model, subject),
    )


def _declared_rooms(subject: Any) -> list[Any]:
    rooms = [rel.RelatingSpace for rel in getattr(subject, "ProvidesBoundaries", None) or [] if rel.RelatingSpace]
    return list({room.GlobalId: room for room in rooms}.values())


def rooms_without_a_place(model: SpatialModel, element: Any) -> list[Any]:
    """The unplaced rooms that may touch the element: those of its storey, and those whose storey is not known."""
    if not model.unplaced_rooms:
        return []
    own = model.storey_of(element)
    storeys = [(room, model.storey_of(room)) for room in model.unplaced_rooms]
    return [room for room, storey in storeys if own is None or storey is None or storey.GlobalId == own.GlobalId]


def named(model: SpatialModel, rooms: Sequence[Any]) -> str:
    listed = ", ".join(f"„{model.label(room) or room.GlobalId}“" for room in rooms[:_MOST_NAMED])
    return listed if len(rooms) <= _MOST_NAMED else f"{listed} und {len(rooms) - _MOST_NAMED} weitere"


def _touching_caveat(model: SpatialModel, subject: Any) -> str:
    caveat = _DERIVED_BOUNDARY_CAVEAT.format(contact=CONTACT)
    unplaced = rooms_without_a_place(model, subject)
    if unplaced:
        caveat += (
            f" {len(unplaced)} Raum/Räume tragen keinen Körper und stehen deshalb hier nicht, auch wenn sie das "
            f"Bauteil berühren: {named(model, unplaced)}."
        )
    return caveat


def _spaces_touching(model: SpatialModel, subject: Any, method: str) -> Any:
    if not model.derivable_boundaries:
        return _too_big_to_derive(model, method, subject.GlobalId)
    if model.geometry(subject.GlobalId) is None:
        return _no_geometry(model, subject, method)
    contacts = model.space_contacts(CONTACT)
    if not model.contacts_complete:
        total = len(model.file.by_type("IfcSpace"))
        return undecidable(
            from_=[subject.GlobalId],
            method=method,
            provenance="computed",
            missing=MissingFact(
                what="IfcRelSpaceBoundary (die Ableitung aus der Geometrie ist für dieses Modell zu teuer)",
                remedy=(
                    f"Dieser Export enthält keine Raumgrenzen, und die Ableitung aus den Körpern wurde nach "
                    f"{model.contacts_covered} von {total} Räumen abgebrochen (Zeitbudget "
                    f"{int(CONTACT_BUDGET_SECONDS)} s). Eine unvollständige Liste wäre nicht von einer "
                    "vollständigen zu unterscheiden, deshalb wird keine ausgegeben. Abhilfe: Space Boundaries "
                    "(2nd level) mitexportieren — in Revit/ArchiCAD eine Exporteinstellung — oder die "
                    "Auswertung dieses Modells in einem Worker ohne Anfragezeitlimit fahren."
                ),
                elements=[subject.GlobalId],
            ),
        )
    return [model.file.by_guid(space_id) for space_id, touching in contacts.items() if subject.GlobalId in touching]


def opens_to(model: SpatialModel, global_id: str) -> Answer[list[ElementRef]]:
    method = f"opensTo({global_id})"
    subject = _require(model, global_id, method)
    if model.kind_of(subject) not in ("element", "opening"):
        _wrong_kind(
            subject,
            method,
            "opensTo",
            "ein Fenster oder eine Tür",
            "für einen Raum: adjacentSpaces() liefert die Nachbarräume",
        )

    provides = _declared_rooms(subject)
    if provides:
        return declared(model.refs(provides), from_=[global_id, *[s.GlobalId for s in provides]], method=method)

    if not model.file.by_type("IfcSpace"):
        return undecidable(
            from_=[global_id],
            method=method,
            provenance="computed",
            missing=MissingFact(
                what="IfcSpace",
                remedy=(
                    "Dieser Export enthält keine Räume. Räume im CAD als IfcSpace exportieren — ohne sie "
                    "ist keine Zuordnung Fenster→Raum ableitbar."
                ),
            ),
        )

    spaces = _spaces_touching(model, subject, method)
    if isinstance(spaces, Answer):
        return spaces
    return computed(
        model.refs(spaces, via="geom.tree.select"),
        from_=[global_id, *[s.GlobalId for s in spaces]],
        method=method,
        caveat=_touching_caveat(model, subject),
    )


def contains(model: SpatialModel, container_global_id: str) -> Answer[list[ElementRef]]:
    method = f"contains({container_global_id})"
    subject = _require(model, container_global_id, method)
    if model.kind_of(subject) not in ("project", "site", "building", "storey", "space"):
        _wrong_kind(
            subject,
            method,
            "contains",
            "einen räumlichen Container (Geschoss, Raum, Gebäude)",
            "für ein Bauteil: containerOf() liefert seinen Container, hosts() seine Öffnungen",
        )
    if not _has(model, "IfcRelContainedInSpatialStructure"):
        return undecidable(
            from_=[container_global_id], method=method, missing=_relation_missing(model, ["containsElement"])
        )

    elements = [e for rel in (getattr(subject, "ContainsElements", []) or []) for e in rel.RelatedElements]
    aggregated = [e for rel in (getattr(subject, "IsDecomposedBy", []) or []) for e in rel.RelatedObjects]
    caveat = None
    if aggregated:
        caveat = (
            f"Zusätzlich hängen {len(aggregated)} Objekt(e) über IfcRelAggregates an diesem Container "
            "(Räume, Baugruppen). Die stehen nicht in dieser Liste — contains() zeigt nur die räumliche "
            "Zuordnung IfcRelContainedInSpatialStructure."
        )
    return declared(
        model.refs(elements),
        from_=[container_global_id, *[e.GlobalId for e in elements]],
        method=method,
        caveat=caveat,
    )


def container_of(model: SpatialModel, global_id: str) -> Answer[ElementRef | None]:
    method = f"containerOf({global_id})"
    subject = _require(model, global_id, method)
    if not _has(model, "IfcRelContainedInSpatialStructure"):
        return undecidable(from_=[global_id], method=method, missing=_relation_missing(model, ["containsElement"]))

    containers = [rel.RelatingStructure for rel in (getattr(subject, "ContainedInStructure", []) or [])]
    if not containers:
        return declared(None, from_=[global_id], method=method)

    caveat = None
    if len(containers) > 1:
        caveat = (
            f"Dieses Bauteil ist {len(containers)} räumlichen Containern zugeordnet, IFC erlaubt genau einen. "
            "Gemeldet ist der erste — ein Befund über den Export."
        )
    return declared(
        model.ref(containers[0]),
        from_=[global_id, containers[0].GlobalId],
        method=method,
        caveat=caveat,
    )


def _separates_horizontally_only(model: SpatialModel, global_id: str) -> bool:
    try:
        element = model.file.by_guid(global_id)
    except RuntimeError, KeyError:
        return False
    return any(element.is_a(name) for name in _HORIZONTAL_SEPARATORS)


def _gap_between(model: SpatialModel, first: Any, second: Any) -> float | None:
    """Metres between two rooms in plan, infinite when they share no height, None when one of them has no body."""
    a, b = model.geometry(first.GlobalId), model.geometry(second.GlobalId)
    if a is None or b is None:
        return None
    if min(float(a.box[1][2]), float(b.box[1][2])) - max(float(a.box[0][2]), float(b.box[0][2])) <= DIMENSION_TOLERANCE:
        return math.inf
    outlines = plan_footprint(a.triangles), plan_footprint(b.triangles)
    return None if None in outlines else float(outlines[0].distance(outlines[1]))


def _depth(model: SpatialModel, global_id: str) -> float:
    """How far apart two rooms can lie on either side of the element: the thickness of a wall, whatever its course."""
    geo = None if model.file.by_guid(global_id).is_a() in FENESTRATION else model.geometry(global_id)
    outline = None if geo is None else plan_footprint(geo.triangles)
    if outline is None:
        return SEPARATOR_DEPTH_UNMEASURED
    half = outline.length / 2.0
    return (half - math.sqrt(max(half * half - 4.0 * outline.area, 0.0))) / 2.0


def _adjacency_caveat(
    model: SpatialModel, declared_inputs: bool, stacked: list[Any], alongside: list[Any], unread: list[Any]
) -> str:
    caveat = (
        "Nachbarschaft heißt gemeinsames TRENNENDES Bauteil, NICHT begehbare Verbindung — dafür "
        "egressPath. Rein waagrecht getrennte Räume (gemeinsame Geschoßdecke) sind ausgenommen; "
        "übereinanderliegende Räume liefert above/below."
    )
    if declared_inputs:
        caveat = (
            "Die Raumbegrenzungen sind deklariert (IfcRelSpaceBoundary); die Nachbarschaft daraus ist "
            "gefolgert, nicht deklariert. " + caveat
        )
    else:
        caveat = _DERIVED_BOUNDARY_CAVEAT.format(contact=CONTACT) + " " + caveat
    if stacked:
        caveat += f" {len(stacked)} Raum/Räume liegen nur über oder unter diesem."
    if alongside:
        caveat += (
            f" {len(alongside)} Raum/Räume teilen mit diesem nur ein durchlaufendes Bauteil, etwa eine Fassade, und "
            "liegen nicht daneben; sie sind nicht aufgeführt."
        )
    if unread:
        caveat += (
            f" Bei {len(unread)} Raum/Räumen ließ sich nicht bestimmen, was sie begrenzt; sie fehlen hier, auch wenn "
            f"sie angrenzen: {named(model, unread)}."
        )
    return caveat


def adjacent_spaces(model: SpatialModel, space_global_id: str) -> Answer[list[ElementRef]]:
    method = f"adjacentSpaces({space_global_id})"
    subject = _require(model, space_global_id, method)
    if model.kind_of(subject) != "space":
        _wrong_kind(
            subject,
            method,
            "adjacentSpaces",
            "einen Raum (IfcSpace)",
            "für ein Bauteil: enclosedBy() liefert die Räume, die es begrenzt",
        )

    own = bounds(model, space_global_id)
    if not own.decidable or own.value is None:
        return own
    own_ids = {ref.global_id for ref in own.value}

    neighbours: list[Any] = []
    stacked: list[Any] = []
    alongside: list[Any] = []
    unread: list[Any] = []
    for other in model.file.by_type("IfcSpace"):
        if other.GlobalId == space_global_id:
            continue
        other_bounds = bounds(model, other.GlobalId)
        if not other_bounds.decidable or other_bounds.value is None:
            unread.append(other)
            continue
        shared = own_ids & {ref.global_id for ref in other_bounds.value}
        if not shared:
            continue
        upright = [gid for gid in shared if not _separates_horizontally_only(model, gid)]
        gap = _gap_between(model, subject, other)
        if not upright or gap == math.inf:
            stacked.append(other)
        elif gap is None or gap <= max(_depth(model, gid) for gid in upright) + 2 * CONTACT:
            neighbours.append(other)
        else:
            alongside.append(other)

    refs = model.refs(neighbours, via="shared separating element")
    return computed(
        refs,
        from_=[space_global_id, *[s.GlobalId for s in neighbours]],
        method=method,
        caveat=_adjacency_caveat(model, own.provenance == "declared", stacked, alongside, unread),
    )
