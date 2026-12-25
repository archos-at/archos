from __future__ import annotations

from typing import Any

import ifcopenshell.util.element as ue

from .clearance import opening_width
from .envelope import Answer
from .envelope import MissingFact
from .envelope import computed
from .envelope import declared
from .envelope import undecidable
from .model import SpatialModel
from .operators import DIMENSION_TOLERANCE
from .operators import _require
from .operators import _wrong_kind

SWINGING = frozenset(
    {
        "SINGLE_SWING_LEFT",
        "SINGLE_SWING_RIGHT",
        "DOUBLE_DOOR_SINGLE_SWING",
        "DOUBLE_DOOR_SINGLE_SWING_OPPOSITE_LEFT",
        "DOUBLE_DOOR_SINGLE_SWING_OPPOSITE_RIGHT",
        "DOUBLE_SWING_LEFT",
        "DOUBLE_SWING_RIGHT",
        "DOUBLE_DOOR_DOUBLE_SWING",
    }
)


def passage_width(model: SpatialModel, door_global_id: str) -> Answer[dict[str, Any]]:
    method = f"passageWidth({door_global_id})"
    door = _require(model, door_global_id, method)
    if not door.is_a("IfcDoor"):
        _wrong_kind(door, method, "passageWidth", "eine Tür (IfcDoor)", "für Fenster und Öffnungen: openingWidth")

    operation = operation_type(door)
    opening = opening_width(model, door_global_id)
    opening_value = float(opening.value["width"]) if opening.decidable and opening.value else None
    nominal = float(door.OverallWidth) * model.unit_scale if door.OverallWidth else None
    facts = {"openingWidth": opening_value, "operationType": operation}

    published = model.declared_quantity(door, ["ClearWidth"])
    if published is not None and published.value > 0:
        return declared(
            {"width": published.value, "source": published.path, **facts},
            unit="m",
            from_=[door_global_id],
            method=method,
            caveat="Die lichte Durchgangsbreite ist in der Datei veröffentlicht; sie wurde nicht nachgemessen.",
        )

    thickness = lining_thickness(model, door)
    double = operation is not None and operation.startswith("DOUBLE_DOOR")
    share = leaf_share(door, both=double)
    inner = None
    if thickness is not None and operation in SWINGING and nominal is not None and nominal > 2 * thickness:
        inner = nominal - 2 * thickness

    bounds = [opening_value, nominal, None if share is None or nominal is None else share * nominal]
    if inner is None or share is None:
        return _unknown(door_global_id, method, operation, _why_not(operation, thickness, nominal, share), bounds)

    width = round(inner * share, 4)
    if double:
        reason = f"nur mit beiden Flügeln offen sind es {width:.3f} m, der Gehflügel ist nicht angegeben"
        return _unknown(door_global_id, method, operation, reason, [*bounds, width], both_leaves=width)
    return computed(
        {"width": width, "source": "door lining", "liningThickness": thickness, "leafShare": share, **facts},
        unit="m",
        tolerance=DIMENSION_TOLERANCE,
        from_=[door_global_id],
        method=method,
        caveat=_lining_caveat(nominal, thickness, share, operation),
    )


def _lining_caveat(nominal: float, thickness: float, share: float, operation: str) -> str:
    caveat = (
        f"Durchgangslichte aus der Türzarge: {nominal:.3f} m − 2 × {thickness:.3f} m "
        "(IfcDoorLiningProperties.LiningThickness), Öffnungsart " + operation + ". Gerechnet ist das lichte Maß "
        "zwischen den Zargen; ein geöffnetes Türblatt und Beschläge können davon noch etwas wegnehmen."
    )
    if share < 1:
        caveat += f" Davon der Anteil des Gehflügels: {share:g} (IfcDoorPanelProperties.PanelWidth)."
    return caveat


def _why_not(operation: str | None, thickness: float | None, nominal: float | None, share: float | None) -> str:
    if operation in (None, "NOTDEFINED", "USERDEFINED"):
        return "die Öffnungsart der Tür (OperationType) ist nicht angegeben"
    if operation not in SWINGING:
        return f"bei der Öffnungsart {operation} folgt die Durchgangsbreite nicht aus der Zarge"
    if thickness is None:
        return "die Datei enthält keine Zargenstärke (IfcDoorLiningProperties.LiningThickness)"
    if nominal is None:
        return "die Tür hat kein OverallWidth, von dem die Zarge abzuziehen wäre"
    if share is None:
        return "die Tür hat einen festen Teil, und der Anteil des Gehflügels (PanelWidth) ist nicht ablesbar"
    return "die Zarge ist breiter als die Tür"


def _unknown(
    door_global_id: str,
    method: str,
    operation: str | None,
    reason: str,
    bounds: list[float | None],
    *,
    both_leaves: float | None = None,
) -> Answer[dict[str, Any]]:
    known = [bound for bound in bounds if bound is not None and bound > 0]
    at_most = round(min(known), 4) if known else None
    bound_text = f"höchstens {at_most:.3f} m" if at_most is not None else "keine Obergrenze bestimmbar"
    answer = undecidable(
        from_=[door_global_id],
        method=method,
        provenance="computed",
        missing=MissingFact(
            what=f"die lichte Durchgangsbreite; {bound_text}: {reason}",
            remedy=(
                "Liegt die Obergrenze unter der geforderten Breite, ist diese verfehlt; sonst ist die Prüfung "
                "unentscheidbar und nicht bestanden. ClearWidth oder Zargenmaße mit OperationType exportieren."
            ),
            elements=[door_global_id],
        ),
    )
    answer.value = {"atMost": at_most, "operationType": operation}
    if both_leaves is not None:
        answer.value["bothLeaves"] = both_leaves
    answer.unit = "m"
    return answer


def leaf_share(door: Any, *, both: bool) -> float | None:
    """The part of the clear width the opening leaves take; None when a fixed part leaves it unstated."""
    panels = _definitions(door, "IfcDoorPanelProperties")
    if not panels:
        return 1.0
    moving = [panel for panel in panels if panel.PanelOperation != "FIXEDPANEL"]
    ratios = [float(panel.PanelWidth) for panel in moving if panel.PanelWidth and panel.PanelWidth > 0]
    fixed = len(moving) < len(panels)
    if len(moving) == (2 if both else 1) and len(ratios) == len(moving):
        share = min(sum(ratios), 1.0)
        return None if fixed and share >= 1 else share
    if fixed or (not both and len(moving) != 1):
        return None
    return 1.0


def _definitions(door: Any, ifc_class: str) -> list[Any]:
    """The door's own definitions of a class, else its type's."""
    own = [rel.RelatingPropertyDefinition for rel in door.IsDefinedBy if rel.is_a("IfcRelDefinesByProperties")]
    typed = list(getattr(ue.get_type(door), "HasPropertySets", None) or [])
    return [d for d in own if d.is_a(ifc_class)] or [d for d in typed if d.is_a(ifc_class)]


def operation_type(door: Any) -> str | None:
    own = getattr(door, "OperationType", None)
    if own:
        return str(own)
    kind = ue.get_type(door)
    typed = getattr(kind, "OperationType", None) if kind is not None else None
    return str(typed) if typed else None


def lining_thickness(model: SpatialModel, door: Any) -> float | None:
    for definition in _definitions(door, "IfcDoorLiningProperties"):
        if definition.LiningThickness:
            return float(definition.LiningThickness) * model.unit_scale
    return None


__all__ = ["SWINGING", "leaf_share", "lining_thickness", "operation_type", "passage_width"]
