import math
import re
from collections.abc import Callable
from dataclasses import dataclass, field
from typing import TYPE_CHECKING, Any

from cad_simulator.attributes import LAYERS, NAME_OF, named_guid

MADE_NAME = "name of a made composite"

if TYPE_CHECKING:
    from cad_simulator.building import Element

UNDEFINED = object()
NOT_AVAILABLE = object()
NOT_EVALUATED = object()
WITHOUT_VALUE = (UNDEFINED, NOT_AVAILABLE, NOT_EVALUATED)
MEASURES = {"length": "Length", "area": "Area", "volume": "Volume", "angle": "Angle"}
SHOWN_DECIMALS, ANGLE_DECIMALS = 3, 2
CALCULATION_UNITS = {
    "length": {"unit": "Meter", "accuracy": "Off", "decimals": SHOWN_DECIMALS},
    "area": {"unit": "SquareMeter", "accuracy": "Off", "decimals": SHOWN_DECIMALS},
    "volume": {"unit": "CubicMeter", "accuracy": "Off", "decimals": SHOWN_DECIMALS},
    "angle": {"unit": "DecimalDegree", "decimals": ANGLE_DECIMALS, "accuracy": 0},
}
NUMBER_AT_THE_START = re.compile(r"\s*[+-]?\d+(?:\.\d+)?")
WHOLE_NUMBER = re.compile(r"[+-]?\d+")
LISTED_BOOLEANS = {"1": True, "0": False, "wahr": True, "falsch": False}
PLAIN_TYPES = {"integer": "Integer", "string": "String", "boolean": "Boolean"}
NUMERIC = {"number", "integer", *MEASURES}


@dataclass(frozen=True)
class Property:
    group: str
    name: str
    kind: str
    built_in: str | None = None
    applies_to: tuple[str, ...] = ()
    editable: bool = True
    options: tuple[str, ...] = ()
    default: Any = UNDEFINED
    derive: Callable[["Element"], Any] | None = field(default=None, compare=False)
    formula: Callable[["Element"], Any] | None = field(default=None, compare=False)

    @property
    def guid(self) -> str:
        return named_guid(f"property/{self.group}/{self.name}")

    @property
    def is_list(self) -> bool:
        return self.kind.endswith("List") or self.kind == "multiEnum"

    def read(self, element: "Element") -> Any:
        if self.applies_to and element.kind not in self.applies_to:
            return NOT_AVAILABLE
        if self.derive is not None:
            return self.derive(element)
        without_own = self.formula(element) if self.formula else self.default
        return element.values.get(self.guid, without_own)

    def is_default(self, element: "Element") -> bool:
        return self.derive is None and self.guid not in element.values


def _composite_name(element: "Element") -> Any:
    guid = element.details.get("compositeId", {}).get("guid", "").upper()
    return NAME_OF.get(guid) or element.values.get(MADE_NAME, NOT_EVALUATED)


def _layer_name(element: "Element") -> str:
    return LAYERS[element.layer]


def _above_project_zero(element: "Element") -> float:
    from cad_simulator.building import STORIES

    level = next(one.level for one in STORIES if one.index == element.story)
    return round(level + element.details["sillHeight"], 9)


POSITIONS = ("Außen", "Innen", "Nicht definiert")
RENOVATION_STATES = ("Nicht definiert", "Bestand", "Abbruch", "Neubau")
STRUCTURAL_FUNCTIONS = ("Tragendes Element", "Nicht tragendes Element", "Nicht definiert")
OPENINGS = ("Door", "Window")
ESCAPE_ROUTES = ("kein Fluchtweg", "erster Fluchtweg", "zweiter Fluchtweg")
FEATURES = ("Türschließer", "Panikbeschlag", "Obertürschließer", "Glasausschnitt")

PROPERTIES = (
    Property("Allgemein", "Element-ID", "string", built_in="General_ElementID", derive=lambda one: one.element_id),
    Property(
        "Allgemein",
        "Breite",
        "length",
        built_in="General_Width",
        applies_to=OPENINGS,
        editable=False,
        derive=lambda one: one.details["width"],
    ),
    Property(
        "Allgemein",
        "Höhe",
        "length",
        built_in="General_Height",
        applies_to=("Door", "Window", "Wall", "Zone"),
        editable=False,
        derive=lambda one: one.details["height"],
    ),
    Property(
        "Allgemein",
        "Dicke",
        "length",
        built_in="General_Thickness",
        applies_to=("Wall", "Slab"),
        editable=False,
        derive=lambda one: one.thickness,
    ),
    Property(
        "Allgemein",
        "Fläche",
        "area",
        built_in="General_Area",
        applies_to=("Zone", "Slab"),
        editable=False,
        derive=lambda one: one.area,
    ),
    Property(
        "Allgemein",
        "Nettovolumen",
        "volume",
        built_in="General_NetVolume",
        applies_to=("Wall", "Slab"),
        editable=False,
        derive=lambda one: one.volume,
    ),
    Property(
        "Zone",
        "Raumname",
        "string",
        built_in="Zone_ZoneName",
        applies_to=("Zone",),
        derive=lambda one: one.details["name"],
    ),
    Property(
        "Zone",
        "Raumnummer",
        "string",
        built_in="Zone_ZoneNumber",
        applies_to=("Zone",),
        derive=lambda one: one.details["numberStr"],
    ),
    Property(
        "Konstruktion",
        "Mehrschichtiger Aufbau",
        "string",
        built_in="Construction_CompositeName",
        applies_to=("Wall", "Slab"),
        editable=False,
        derive=_composite_name,
    ),
    Property("Darstellung", "Ebene", "string", built_in="ModelView_LayerName", editable=False, derive=_layer_name),
    Property(
        "Kategorie",
        "Position",
        "singleEnum",
        built_in="Category_Position",
        applies_to=("Wall", "Slab", "Door", "Window"),
        options=POSITIONS,
        default="Nicht definiert",
    ),
    Property(
        "Kategorie",
        "Tragfunktion",
        "singleEnum",
        built_in="Category_StructuralFunction",
        applies_to=("Wall", "Slab"),
        options=STRUCTURAL_FUNCTIONS,
        default="Nicht definiert",
    ),
    Property(
        "Fenster/Tür",
        "Brüstungshöhe",
        "length",
        built_in="WindowDoor_SillHeightFromAnchor",
        applies_to=OPENINGS,
        derive=lambda one: one.details["sillHeight"],
    ),
    Property(
        "Öffnungen",
        "Sturzhöhe",
        "length",
        applies_to=OPENINGS,
        formula=lambda one: round(one.details["sillHeight"] + one.details["height"], 9),
    ),
    Property(
        "Allgemeine Parameter",
        "Höhenangabe zum Projekt-Nullpunkt",
        "length",
        built_in="General_ElevationToProjectZero",
        applies_to=OPENINGS,
        derive=_above_project_zero,
    ),
    Property(
        "Positionierung",
        "Höhenangabe zum Projekt-Nullpunkt",
        "length",
        built_in="Positioning_ElevationToProjectZero",
        applies_to=OPENINGS,
        derive=_above_project_zero,
    ),
    Property(
        "Kategorie",
        "Umbaustatus",
        "singleEnum",
        built_in="Category_RenovationStatus",
        options=RENOVATION_STATES,
        default="Neubau",
    ),
    Property("Brandschutz", "Feuerwiderstand", "string", applies_to=("Door", "Window", "Wall", "Slab")),
    Property("Brandschutz", "Rauchdicht", "boolean", applies_to=OPENINGS, default=False),
    Property("Brandschutz", "Fluchtweg", "singleEnum", applies_to=("Door", "Zone"), options=ESCAPE_ROUTES),
    Property("Brandschutz", "Brandabschnitt berechnet", "string", editable=False, default="BA 1"),
    Property("Schallschutz", "Schalldämmmaß", "number", applies_to=("Door", "Window", "Wall")),
    Property("Türen", "Öffnungswinkel", "angle", applies_to=("Door",), default=math.pi / 2),
    Property("Türen", "Türnummer", "string", applies_to=("Door",), formula=lambda one: f"{one.story}.{one.element_id}"),
    Property("Türen", "Ausstattung", "multiEnum", applies_to=("Door",), options=FEATURES, default=()),
    Property("Kosten", "Stückzahl", "integer", default=1),
    Property("Kosten", "Abschnitte", "integerList", applies_to=("Door",), default=()),
    Property("Kosten", "Anteile", "numberList", applies_to=("Door",), default=()),
    Property("Kosten", "Freigaben", "booleanList", applies_to=("Door",), default=()),
    Property("Material", "Schichten", "stringList", applies_to=("Wall", "Slab"), default=()),
)


def display_text(prop: Property, value: Any) -> str:
    if value is NOT_AVAILABLE or value is NOT_EVALUATED:
        return ""
    if value is UNDEFINED:
        return "<Undefined>"
    if isinstance(value, tuple):
        return "; ".join(map(str, value))
    if prop.kind == "angle":
        return f"{math.degrees(value):.{ANGLE_DECIMALS}f}°"
    if prop.kind in MEASURES:
        return f"{value:.{SHOWN_DECIMALS}f}"
    return str(value)


def typed_value(prop: Property, value: Any) -> dict:
    if value is NOT_AVAILABLE:
        return {"type": prop.kind, "status": "notAvailable"}
    if value is UNDEFINED:
        return {"type": prop.kind, "status": "userUndefined"}
    if prop.kind == "singleEnum":
        return {"type": prop.kind, "status": "normal", "value": _option(value)}
    if prop.kind == "multiEnum":
        return {"type": prop.kind, "status": "normal", "value": [{"enumValueId": _option(one)} for one in value]}
    return {"type": prop.kind, "status": "normal", "value": list(value) if isinstance(value, tuple) else value}


def _option(text: str) -> dict:
    return {"type": "displayValue", "displayValue": text}


def parse_text(prop: Property, text: str) -> Any:
    if prop.kind == "boolean":
        return _choice(text.lower(), {"true": True, "false": False})
    if prop.kind == "singleEnum":
        return _choice(text, {one: one for one in prop.options})
    if prop.kind == "multiEnum":
        return tuple(_choice(one.strip(), {name: name for name in prop.options}) for one in text.split(";") if one)
    if prop.is_list:
        return tuple(_listed_item(prop, one.strip()) for one in text.split(";")) if text else ()
    if prop.kind == "integer":
        return int(text)
    if prop.kind == "angle":
        return math.radians(_number_at_the_start(text))
    if prop.kind in NUMERIC:
        return _number_at_the_start(text)
    return text


def _number_at_the_start(text: str) -> float:
    """Tapir 3.1.0, PropertyCommands.cpp: Archicad stops without an error at the first character it does not expect."""
    found = NUMBER_AT_THE_START.match(text)
    if found is None:
        raise ValueError(f"'{text}' does not start with a number")
    return float(found[0])


def _listed_item(prop: Property, text: str) -> Any:
    """Tapir 3.1.0, PropertyCommands.cpp: SetNumericListPropertyValueFromString, and Archicad's words for a boolean."""
    if prop.kind == "booleanList":
        return _choice(text.lower(), LISTED_BOOLEANS)
    if prop.kind == "integerList" and not WHOLE_NUMBER.fullmatch(text):
        raise ValueError(f"'{text}' is not a whole number")
    return {"integerList": int, "numberList": float}.get(prop.kind, str)(text)


def _choice(text: str, choices: dict) -> Any:
    if text not in choices:
        raise ValueError(f"'{text}' is not one of the possible values")
    return choices[text]


def describe(prop: Property) -> dict:
    details = {
        "propertyId": {"guid": prop.guid},
        "propertyType": "StaticBuiltIn" if prop.built_in else "Custom",
        "propertyGroupName": prop.group,
        "propertyName": prop.name,
        "propertyCollectionType": _collection_type(prop),
        "propertyValueType": _value_type(prop),
        "propertyMeasureType": MEASURES.get(prop.kind.removesuffix("List"), "Default"),
        "propertyIsEditable": prop.editable,
        "isExpressionBased": prop.formula is not None or prop.name.endswith("berechnet"),
    }
    if prop.options:
        details["possibleEnumValues"] = [
            {"enumValue": {"enumValueId": _option(one), "displayValue": one}} for one in prop.options
        ]
    return details


def _collection_type(prop: Property) -> str:
    if prop.kind in ("singleEnum", "multiEnum"):
        return "SingleChoiceEnumeration" if prop.kind == "singleEnum" else "MultipleChoiceEnumeration"
    return "List" if prop.is_list else "Single"


def _value_type(prop: Property) -> str:
    if prop.options:
        return "String"
    return PLAIN_TYPES.get(prop.kind.removesuffix("List"), "Real")
