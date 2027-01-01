from collections.abc import Mapping
from typing import Any

from cad_connector.wire import CallFailed

CREATE_ZONES, UPDATE_ZONES = "CreateZones", "UpdateZones"
UNNAMED = "name the rooms to update in `zones`: without them Archicad would update what is selected, or every room."
OVERLAP = (
    "allowOverlap goes only with a room given by its outline: where Archicad finds the outline itself "
    "(geometry.referencePosition), it opens a window and waits. Give geometry.polygonCoordinates, or leave it out."
)


def finds_rooms(title: str, params: Mapping[str, Any]) -> bool:
    """Whether Archicad looks for the outline itself: it may then open a window and wait, also in a rehearsal."""
    return bool(_automatic(title, params))


def refuse_overlapping_rooms(said: str, title: str, params: Mapping[str, Any]) -> None:
    if any(one.get("allowOverlap") is True for one in _automatic(title, params)):
        raise CallFailed("invalid", f"{said}: {OVERLAP}")


def refuse_unnamed_rooms(said: str, title: str, params: Mapping[str, Any]) -> None:
    zones = params.get("zones")
    if title == UPDATE_ZONES and not (isinstance(zones, list) and zones):
        raise CallFailed("invalid", f"{said}: {UNNAMED}")


def _automatic(title: str, params: Mapping[str, Any]) -> list[Mapping[str, Any]]:
    rooms = params.get("zonesData", ()) if title == CREATE_ZONES else ()
    return [one for one in rooms if "polygonCoordinates" not in one["geometry"]]
