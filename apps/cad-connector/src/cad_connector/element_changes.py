import asyncio
import time
from collections.abc import Iterable, Mapping
from dataclasses import dataclass, field

from cad_connector.archicad_port import ArchicadPort, canonical, standing_back_until
from cad_connector.instances import Instance
from cad_connector.wire import CallFailed

REVISION_SECONDS = 3.0
IDLE_SHARE = 20
MOST_RESTLESS = 500


@dataclass(frozen=True)
class Changes:
    touched: frozenset[str]
    gone: frozenset[str]


@dataclass
class ElementChanges:
    """Archicad calls some elements changed at every look: of these restless ones only their own details tell."""

    state_id: dict | None = None
    next_at: float | None = None
    revision: int | None = None
    restless: Mapping[str, str] = field(default_factory=dict)

    async def look(self, instance: Instance, nobody_asks: asyncio.Event) -> bool:
        started = time.monotonic()
        written = instance.revision != self.revision
        if self.next_at is not None and started < self.next_at and not written:
            return False
        known = instance.revision_known
        with standing_back_until(nobody_asks) as turn:
            try:
                moved = await self._moved(instance)
            except CallFailed as error:
                if error.code != "archicad":
                    raise
                self.state_id, instance.revision_known, moved = None, False, known
            finally:
                self.revision = instance.revision if instance.archicad.unchanging.is_set() else None
                looked = time.monotonic() - started - turn.waited
                self.next_at = time.monotonic() + max(REVISION_SECONDS, IDLE_SHARE * looked)
        return moved

    async def _moved(self, instance: Instance) -> bool:
        archicad = instance.archicad
        if self.state_id is None:
            self.state_id = await _capture(archicad)
            self.restless = await _described(archicad, (await _changes_since(archicad, self.state_id)).touched)
            instance.revision_known = True
            instance.changes_unknown()
            return True
        if not await self._differs(archicad):
            return False
        if not archicad.unchanging.is_set():
            instance.changed()
            return True
        before, now = self.state_id, await _capture(archicad)
        found = await _changes_since(archicad, before)
        self.state_id = now
        await archicad.call("elements_release_element_state", {"stateId": before})
        described = await _described(archicad, (await _changes_since(archicad, now)).touched)
        touched = (found.touched - self.restless.keys()) | _different(self.restless, described)
        self.restless = described
        instance.changed(touched, found.gone)
        return True

    async def _differs(self, archicad: ArchicadPort) -> bool:
        found = await _changes_since(archicad, self.state_id)
        if found.gone or found.touched - self.restless.keys():
            return True
        return bool(_different(self.restless, await _described(archicad, self.restless)))


def _different(before: Mapping[str, str], now: Mapping[str, str]) -> set[str]:
    return {guid for guid in before.keys() | now.keys() if before.get(guid) != now.get(guid)}


async def _capture(archicad: ArchicadPort) -> dict:
    return (await archicad.call("elements_capture_element_state", {}))["stateId"]


async def _changes_since(archicad: ArchicadPort, state_id: dict | None) -> Changes:
    found = await archicad.call("elements_get_element_changes_since", {"stateId": state_id})
    return Changes(_guids(found, "newElements", "modifiedElements"), _guids(found, "deletedElements"))


def _guids(found: Mapping, *names: str) -> frozenset[str]:
    return frozenset(one["elementId"]["guid"].upper() for name in names for one in found[name])


async def _described(archicad: ArchicadPort, guids: Iterable[str]) -> dict[str, str]:
    ordered = sorted(guids)
    if not ordered:
        return {}
    asked, unread = ordered[:MOST_RESTLESS], ordered[MOST_RESTLESS:]
    elements = [{"elementId": {"guid": one}} for one in asked]
    answer = await archicad.everything("elements_get_details_of_elements", {"elements": elements}, "detailsOfElements")
    described = map(canonical, answer["detailsOfElements"])
    return dict(zip(asked, described, strict=True)) | dict.fromkeys(unread, "")
