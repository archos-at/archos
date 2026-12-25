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
    outer = nominal or opening_value
    if thickness is not None and operation in SWINGING and outer is not None and outer > 2 * thickness:
        width = outer - 2 * thickness
        return computed(
            {"width": width, "source": "door lining", "liningThickness": thickness, **facts},
            unit="m",
            tolerance=DIMENSION_TOLERANCE,
            from_=[door_global_id],
            method=method,
            caveat=_lining_caveat(outer, thickness, operation),
        )

    return _unknown(door_global_id, method, operation, thickness, [opening_value, nominal])


def _lining_caveat(outer: float, thickness: float, operation: str) -> str:
    caveat = (
        f"Durchgangslichte aus der Türzarge: {outer:.3f} m − 2 × {thickness:.3f} m "
        "(IfcDoorLiningProperties.LiningThickness), Öffnungsart " + operation + ". Gerechnet ist das lichte Maß "
        "zwischen den Zargen; ein geöffnetes Türblatt und Beschläge können davon noch etwas wegnehmen."
    )
    if operation.startswith("DOUBLE_DOOR"):
        caveat += " Zweiflügelig: das Maß gilt nur mit beiden Flügeln offen, nicht für den Gehflügel allein."
    return caveat


def _unknown(
    door_global_id: str,
    method: str,
    operation: str | None,
    thickness: float | None,
    bounds: list[float | None],
) -> Answer[dict[str, Any]]:
    if operation in (None, "NOTDEFINED", "USERDEFINED"):
        reason = "die Öffnungsart der Tür (OperationType) ist nicht angegeben"
    elif operation not in SWINGING:
        reason = f"bei der Öffnungsart {operation} folgt die Durchgangsbreite nicht aus der Zarge"
    elif thickness is None:
        reason = "die Datei enthält keine Zargenstärke (IfcDoorLiningProperties.LiningThickness)"
    else:
        reason = "weder Öffnung noch OverallWidth ergeben eine Breite, von der die Zarge abzuziehen wäre"

    known = [bound for bound in bounds if bound is not None and bound > 0]
    at_most = min(known) if known else None
    bound_text = (
        f"höchstens {at_most:.3f} m (Obergrenze aus Rohbaulichte bzw. OverallWidth)"
        if at_most is not None
        else "keine Obergrenze bestimmbar"
    )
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
    answer.unit = "m"
    return answer


def operation_type(door: Any) -> str | None:
    own = getattr(door, "OperationType", None)
    if own:
        return str(own)
    kind = ue.get_type(door)
    typed = getattr(kind, "OperationType", None) if kind is not None else None
    return str(typed) if typed else None


def lining_thickness(model: SpatialModel, door: Any) -> float | None:
    kind = ue.get_type(door)
    sets = [rel.RelatingPropertyDefinition for rel in door.IsDefinedBy if rel.is_a("IfcRelDefinesByProperties")]
    sets += list(getattr(kind, "HasPropertySets", None) or [])
    for definition in sets:
        if definition.is_a("IfcDoorLiningProperties") and definition.LiningThickness:
            return float(definition.LiningThickness) * model.unit_scale
    return None


__all__ = ["SWINGING", "lining_thickness", "operation_type", "passage_width"]
