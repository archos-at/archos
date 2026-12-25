from collections.abc import Mapping
from dataclasses import dataclass, field

from cad_connector.wire import ElementRow

DRAWN_TYPES = ("Wall", "Column", "Door", "Window", "Zone", "Slab")
DRAWN_FIELDS = frozenset(
    {
        "begCoordinate",
        "endCoordinate",
        "arcAngle",
        "begThickness",
        "endThickness",
        "offsetFromOutside",
        "flipped",
        "structureType",
        "compositeId",
        "polygonOutline",
        "polygonArcs",
        "origin",
        "width",
        "depth",
        "axisRotationAngle",
        "circleBased",
        "ownerElementId",
        "centerOffset",
        "isManual",
        "boundaryMethod",
        "name",
        "numberStr",
        "zCoordinate",
        "height",
        "sillHeight",
        "thickness",
        "offsetFromTop",
    }
)


@dataclass
class StoryElements:
    """What a floor plan of one story needs, read piece by piece and kept until the model changes."""

    rows: tuple[ElementRow, ...]
    details: dict[str, dict] = field(default_factory=dict)

    def missing(self, kinds: tuple[str, ...]) -> list[str]:
        return [one.guid for kind in kinds for one in self.rows if one.type == kind and one.guid not in self.details]

    def keep(self, found: Mapping[str, dict]) -> None:
        for guid, detail in found.items():
            inner = detail.get("details")
            drawn = {name: value for name, value in inner.items() if name in DRAWN_FIELDS} if inner else {}
            self.details[guid] = {**detail, "details": drawn}
