from __future__ import annotations

from collections.abc import Sequence
from typing import Any

from ifctester import ids as ifctester_ids
from ifctester.facet import Attribute
from ifctester.facet import Entity
from ifctester.facet import Facet
from ifctester.facet import PartOf
from ifctester.facet import Property
from ifctester.facet import Restriction

from .briefing import DECISIVE_PROPERTIES
from .ids_export_classes import _intersect
from .ids_export_targets import _CONVENTION_NOTE
from .ids_export_targets import _DOORS
from .ids_export_targets import _WINDOWS
from .ids_export_targets import NO_THRESHOLD_NOTE
from .ids_export_targets import PROPERTY_TARGETS
from .ids_export_targets import WHY_NO_ELEMENTS
from .ids_export_targets import WHY_NO_FACET
from .ids_export_targets import WHY_NO_GEOMETRY
from .ids_export_targets import WHY_NO_SPACE_BOUNDARY
from .ids_export_targets import WHY_NO_TRUE_NORTH
from .ids_export_targets import WHY_NOT_ABOUT_THE_MODEL
from .ids_export_targets import PropertyTarget

IFC_VERSIONS: tuple[str, ...] = ("IFC2X3", "IFC4", "IFC4X3_ADD2")


class IdsExportError(Exception): ...


def _specification(
    *,
    name: str,
    description: str,
    instructions: str,
    applicability: Sequence[Facet],
    requirements: Sequence[Facet] = (),
    required: bool = False,
) -> Any:
    spec = ifctester_ids.Specification(
        name=name,
        minOccurs=1 if required else 0,
        maxOccurs="unbounded",
        ifcVersion=list(IFC_VERSIONS),
        description=description,
        instructions=instructions,
    )
    spec.applicability = list(applicability)
    spec.requirements = list(requirements)
    return spec


def _property_specification(target: PropertyTarget, present: Sequence[str]) -> Any:
    footing = _CONVENTION_NOTE.get(target.property) if not target.standard else None
    description = (
        f"{target.concept} ist in diesem Export nirgends befüllt. Eine Abfrage darauf liefert leer — das "
        "liest sich wie „nein“, ist aber „unbekannt“."
    )
    if footing:
        description = f"{description} {footing}"
    return _specification(
        name=f"{target.concept} vorhanden ({target.pset}.{target.property})",
        description=description,
        instructions=(
            f"{target.concept} im CAD pflegen und im Property-Set {target.pset} mitexportieren. {NO_THRESHOLD_NOTE}"
        ),
        applicability=[_entity_facet(_intersect(target.classes, present))],
        requirements=[Property(propertySet=target.pset, baseName=target.property, cardinality="required")],
    )


def _blind_spot_specification(what: str, remedy: str, present: Sequence[str]) -> tuple[list[Any] | None, str | None]:
    if "keine IfcSpace-Elemente" in what:
        return [
            _specification(
                name="Räume als IfcSpace exportiert",
                description=(
                    "Dieser Export enthält keine IfcSpace. Ohne Räume ist keine Raumfläche, keine Raumtiefe "
                    "und nichts je Aufenthaltsraum ableitbar."
                ),
                instructions=f"{remedy}. {NO_THRESHOLD_NOTE}",
                applicability=[Entity(name="IFCSPACE")],
                required=True,
            )
        ], None

    if "IfcRelSpaceBoundary" in what:
        return None, WHY_NO_SPACE_BOUNDARY

    if "IfcRelFillsElement" in what or "ohne auflösbare Wandzuordnung" in what:
        return [_openings_hosted_specification(remedy, present)], None

    if "keine Nordrichtung" in what:
        return None, WHY_NO_TRUE_NORTH

    if "keine Georeferenzierung" in what:
        return [_georeference_specification(remedy)], None

    if "Geometrie-Pass" in what or "Stichprobe" in what:
        return None, WHY_NOT_ABOUT_THE_MODEL

    if "ohne Volumenkörper" in what:
        return None, WHY_NO_GEOMETRY

    return None, WHY_NO_FACET


def _openings_hosted_specification(remedy: str, present: Sequence[str]) -> Any:
    classes = _intersect((*_WINDOWS, *_DOORS), present) or [*_WINDOWS, *_DOORS]
    return _specification(
        name="Fenster und Türen einer Öffnung zugeordnet",
        description=(
            "Ohne IfcRelVoidsElement + IfcRelFillsElement lässt sich zu keinem Fenster und keiner Tür sagen, "
            "in welchem Bauteil sie sitzt. Jede Frage nach der Wand hinter einem Fenster bleibt dann offen."
        ),
        instructions=f"{remedy}. {NO_THRESHOLD_NOTE}",
        applicability=[_entity_facet(classes)],
        requirements=[
            PartOf(
                name=Restriction(options={"pattern": ["IFC.*"]}),
                relation="IFCRELVOIDSELEMENT IFCRELFILLSELEMENT",
                cardinality="required",
            )
        ],
    )


def _georeference_specification(remedy: str) -> Any:
    return _specification(
        name="Georeferenzierung am IfcSite",
        description=(
            "Ohne Georeferenzierung sind Sonnenstand und Besonnung nicht berechenbar. IDS erreicht davon nur "
            "den Weg über IfcSite.RefLatitude/RefLongitude — ein IfcMapConversion kann IDS 1.0 nicht "
            "verlangen, dieser Nachweis ist also der kleinere von beiden."
        ),
        instructions=f"{remedy}. {NO_THRESHOLD_NOTE}",
        applicability=[Entity(name="IFCSITE")],
        requirements=[
            Attribute(name="RefLatitude", cardinality="required"),
            Attribute(name="RefLongitude", cardinality="required"),
        ],
        required=True,
    )


def _entity_facet(classes: Sequence[str]) -> Entity:
    names = sorted(dict.fromkeys(c.upper() for c in classes))
    if not names:
        raise IdsExportError("Eine IDS-Anwendbarkeit ohne IFC-Klasse gibt es nicht.")
    if len(names) == 1:
        return Entity(name=names[0])
    return Entity(name=Restriction(options={"enumeration": names}))


def _append(specifications: list[Any], built: Sequence[Any]) -> None:
    names = {spec.name for spec in specifications}
    for spec in built:
        if spec.name in names:
            continue
        names.add(spec.name)
        specifications.append(spec)


def _why_no_property_target(property_name: str, present: Sequence[str]) -> str:
    targets = [t for t in PROPERTY_TARGETS if t.property == property_name]
    if not targets:
        concept = next((c for c, p in DECISIVE_PROPERTIES if p == property_name), property_name)
        return (
            f"Für {concept} ({property_name}) ist in diesem Modul kein Property-Set und keine Bauteilklasse "
            "hinterlegt — ohne beides gibt es keine IDS-Spezifikation."
        )
    wanted = sorted({name for target in targets for name in target.classes})
    return f"{WHY_NO_ELEMENTS} Verlangt würde es an: {', '.join(wanted)}."
