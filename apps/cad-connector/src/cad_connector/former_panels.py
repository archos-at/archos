from collections.abc import Awaitable, Callable, Iterable, Mapping
from dataclasses import dataclass, field
from typing import Any

from cad_connector.asked_elements import FLOOR_PLAN, as_elements
from cad_connector.wire import ElementRow

DETAILS_COMMAND = "elements_get_details_of_elements"
PANEL = "CurtainWallPanel"
LISTED_PANELS = {
    "databases": FLOOR_PLAN,
    "columns": [{"field": "ElementType"}],
    "filter": {"types": [PANEL]},
    "limit": 1000,
}
NO_ELEMENT = "00000000-0000-0000-0000-000000000000"
Everything = Callable[[str, dict, str], Awaitable[dict]]


@dataclass
class FormerPanels:
    """A panel a curtain wall gave up still has a type, but Archicad crashes when its details are read."""

    everything: Everything
    no_panels: set[str] = field(default_factory=set)

    def seen(self, listed: Iterable[ElementRow]) -> None:
        self.no_panels |= {one.guid for one in listed if one.type != PANEL}

    async def left_out(self, command: str, params: dict | None) -> dict | None:
        """The same request, with no element where a former panel was: its place in the answer stays."""
        guids = _asked_details(command, params)
        former = await self._former(set(guids) - self.no_panels) if guids else set()
        if not former:
            return params
        return {**(params or {}), "elements": as_elements(NO_ELEMENT if one in former else one for one in guids)}

    async def _former(self, guids: set[str]) -> set[str]:
        if not guids:
            return set()
        ordered = sorted(guids)
        asked = {"elements": as_elements(ordered), "fields": ["type"]}
        found = (await self.everything(DETAILS_COMMAND, asked, "detailsOfElements"))["detailsOfElements"]
        types = {guid: one["type"] for guid, one in zip(ordered, found, strict=True) if "type" in one}
        self.no_panels |= {guid for guid, kind in types.items() if kind != PANEL}
        panels = types.keys() - self.no_panels
        return panels - await self._listed() if panels else set()

    async def _listed(self) -> set[str]:
        listed: set[str] = set()
        offset: int | None = 0
        while offset is not None:
            page = await self.everything("elements_get_element_table", {**LISTED_PANELS, "offset": offset}, "rows")
            listed |= {row[0].upper() for row in page["rows"]}
            offset = page.get("nextOffset")
        return listed


def _asked_details(command: str, params: Mapping[str, Any] | None) -> list[str]:
    if command != DETAILS_COMMAND or not params:
        return []
    if "details" not in (params.get("fields") or ["details"]) and not params.get("additionalFields"):
        return []
    try:
        return [one["elementId"]["guid"].upper() for one in params["elements"]]
    except (KeyError, TypeError, AttributeError):
        return []
