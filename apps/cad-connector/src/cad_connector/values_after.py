import logging
import re
from collections.abc import Iterable, Mapping, Sequence
from dataclasses import dataclass, field, replace
from itertools import batched
from typing import Any

from cad_connector.asked_elements import as_elements
from cad_connector.calculation_units import NO_UNITS, CalculationUnits, calculation_units
from cad_connector.command_reads import reviewed_schema
from cad_connector.element_details import read_details
from cad_connector.hosted_openings import hosted_openings
from cad_connector.instances import Instance
from cad_connector.property_catalogue import Property
from cad_connector.property_states import read_states
from cad_connector.step_schema import params_of
from cad_connector.wire import CallFailed

log = logging.getLogger(__name__)
PROPERTIES_OF = "properties_get_all_property_ids_of_elements"
LISTED_AT_ONCE = 500
SET_VALUES = "properties_set_property_values_of_elements"
SET_VALUES_TITLE = "SetPropertyValuesOfElements"
DRY_RUN = "dryRun"
MEASURED_SECONDS_PER_VALUE, MEASURED_BYTES_PER_VALUE = 0.14e-3, 180
SECONDS_FOR_VALUES, BYTES_FOR_VALUES = 2.0, 2_000_000
VALUES_AT_MOST = min(int(SECONDS_FOR_VALUES / MEASURED_SECONDS_PER_VALUE), BYTES_FOR_VALUES // MEASURED_BYTES_PER_VALUE)
UNANSWERED = ("archicad", "refused", "invalid")
SHOWN_NUMBER = re.compile(r"^\s*(-?\d+(?:[.,]\d+)?)\s*[^\d\s]{0,3}\s*$")
SCALES = (1, 100, 1000)


@dataclass(frozen=True)
class Shown:
    holds: str | None = None
    put: str | None = None


def shown_in(result: Mapping[str, Any]) -> Shown:
    would = result.get("wouldChange") or {}
    return Shown(_text(would.get("oldValue")), _text(would.get("newValue")))


def _text(value: Any) -> str | None:
    return None if value is None else str(value)


def change_between(before: Shown, after: Shown) -> tuple[str, str] | None:
    """Where an answer leaves out what the element holds, it holds what was put: its own value from before."""
    was = before.holds if before.holds is not None else after.put
    now = after.holds if after.holds is not None else before.put
    return None if was is None or now is None or was == now else (was, now)


@dataclass(frozen=True)
class Read:
    guid: str
    prop: Property
    sent: str
    before: Shown = Shown()

    @property
    def item(self) -> dict:
        return {
            "elementId": {"guid": self.guid},
            "propertyId": {"guid": self.prop.guid},
            "propertyValue": {"value": self.sent},
        }

    @property
    def agreed_before(self) -> str | None:
        held = self.before.holds if self.before.holds is not None else self.before.put
        return self.sent if self.sent and held in (None, self.sent) else None


@dataclass(frozen=True)
class Computed:
    read: Read
    before: str
    after: str

    def came_true(self, now: Shown | None) -> bool | None:
        return None if now is None else change_between(self.read.before, now) == (self.before, self.after)


@dataclass(frozen=True)
class ValuesAfter:
    """Measured on Archicad 30, Tapir 3 (2026-12-23): a property dry run last in a batch reads what the steps left."""

    reads: tuple[Read, ...] = ()
    details: Mapping[str, dict] = field(default_factory=dict)
    reached: int = 0
    read: int = 0
    units: CalculationUnits = NO_UNITS

    @property
    def command(self) -> dict:
        return {"command": SET_VALUES_TITLE, "parameters": self.parameters}

    @property
    def parameters(self) -> dict:
        return {DRY_RUN: True, "elementPropertyValues": [one.item for one in self.reads]}

    def without_refused(self, answer: Mapping[str, Any]) -> "ValuesAfter":
        results = answer.get("executionResults", ())
        if len(results) != len(self.reads):
            return replace(self, reads=())
        return replace(
            self, reads=tuple(one for one, result in zip(self.reads, results, strict=True) if result.get("success"))
        )

    def computed(self, answer: Mapping[str, Any] | None) -> list[Computed]:
        results = (answer or {}).get("executionResults", ())
        if len(results) != len(self.reads):
            return []
        found: dict[tuple[str, ...], Computed] = {}
        for one, after in zip(self.reads, map(shown_in, results), strict=True):
            if pair := change_between(one.before, after):
                found.setdefault((one.guid, one.prop.shown_name, *pair), Computed(one, *pair))
        return list(found.values())

    def reported(self, one: Computed) -> tuple[Any, Any, str | None]:
        return self.units.told_pair(one.read.prop, one.before, one.after)

    def told(self, answered: bool) -> dict[str, int] | None:
        read = self.read if answered or not self.reads else 0
        return None if read >= self.reached else {"elements": read, "of": self.reached}

    def identities(self, guids: Iterable[str]) -> dict[str, dict[str, str]]:
        wanted = set(guids)
        found: dict[str, dict[str, str]] = {}
        said: set[tuple[str, str, str]] = set()
        enums = (one for one in self.reads if one.prop.type == "singleEnum" and not one.prop.custom)
        for one in sorted(enums, key=lambda read: read.prop.key):
            value = one.agreed_before
            if one.guid in wanted and value is not None and (one.guid, one.prop.shown_name, value) not in said:
                said.add((one.guid, one.prop.shown_name, value))
                found.setdefault(one.guid, {})[one.prop.key] = value
        return found

    async def now(self, instance: Instance) -> dict[tuple[str, str], Shown]:
        if not self.reads:
            return {}
        try:
            answer = await instance.archicad.call(SET_VALUES, self.parameters)
        except CallFailed as error:
            if error.code not in UNANSWERED:
                raise
            return {}
        results = answer.get("executionResults", ())
        return {
            (one.guid, one.prop.key): shown_in(result)
            for one, result in zip(self.reads, results, strict=False)
            if result.get("success")
        }


NOTHING_READ = ValuesAfter()


async def values_to_read(instance: Instance, guids: Sequence[str], known: Mapping[str, dict]) -> ValuesAfter:
    """An item Archicad refuses alone is left out: one refusal inside the batch would undo the whole rehearsal."""
    unread = ValuesAfter(reached=len(guids))
    if not guids:
        return unread
    try:
        if DRY_RUN not in params_of(await reviewed_schema(instance, SET_VALUES)):
            return unread
        reads, read = await _reads(instance, guids)
        alone = await instance.archicad.call(SET_VALUES, ValuesAfter(reads).parameters) if reads else {}
    except CallFailed as error:
        if error.code not in UNANSWERED:
            raise
        log.info("The values of the change are not read in its rehearsal: %s", error.code)
        return unread
    results = alone.get("executionResults", ())
    answered = zip(reads, results, strict=False)
    kept = tuple(replace(one, before=shown_in(result)) for one, result in answered if result.get("success"))
    others = [guid for guid in dict.fromkeys(one.guid for one in kept) if guid not in known]
    units = await calculation_units(instance) if kept else NO_UNITS
    return ValuesAfter(kept, await read_details(instance, others), len(guids), read, units)


def elements_that_fit(sizes: Sequence[int], at_most: int = VALUES_AT_MOST) -> int:
    total = 0
    for count, size in enumerate(sizes):
        total += size
        if total > at_most:
            return count
    return len(sizes)


async def _reads(instance: Instance, guids: Sequence[str]) -> tuple[tuple[Read, ...], int]:
    editable = {one.guid: one for one in (await instance.catalogue()).by_key.values() if one.editable}
    own: list[list[tuple[str, Property]]] = []
    read = 0
    for some in batched(guids, LISTED_AT_ONCE):
        listed = await instance.archicad.call(PROPERTIES_OF, {"elements": as_elements(some)})
        for guid, ids in zip(some, map(_ids, listed.get("propertyIdsOfElements", ())), strict=False):
            own.append([(guid, editable[one]) for one in _guids(ids) if one in editable])
        read = elements_that_fit([len(one) for one in own])
        if read < len(own):
            break
    wanted = [one for some in own[:read] for one in some]
    states = await read_states(instance, wanted)
    held = ((guid, prop, states.get((guid, prop.key))) for guid, prop in wanted)
    return tuple(Read(guid, prop, prop.as_tapir_text(state.value)) for guid, prop, state in held if _holds(state)), read


def _guids(ids: Iterable[Mapping[str, Any]]) -> list[str]:
    return [item["propertyId"]["guid"].upper() for item in ids]


def _ids(found: Mapping[str, Any]) -> Sequence[Mapping[str, Any]]:
    return (found.get("propertyIdsOfElement") or {}).get("propertyIds", ())


def _holds(state: Any) -> bool:
    return state is not None and state.value is not None


async def reached_by(instance: Instance, asked: Sequence[str], hosts: Mapping[str, Any]) -> list[str]:
    hosted = await hosted_openings(instance, {guid: hosts[guid] for guid in asked if guid in hosts})
    return list(dict.fromkeys([*asked, *(one for some in hosted.values() for one in some)]))


def says_the_same(before: Any, after: Any, computed: Computed) -> bool:
    return _same(before, computed.before) and _same(after, computed.after)


def _same(told: Any, shown: str) -> bool:
    if isinstance(told, str) or told is None:
        return told == shown
    found = SHOWN_NUMBER.match(shown)
    if isinstance(told, bool) or not isinstance(told, int | float) or found is None:
        return str(told) == shown
    digits = found[1].replace(",", ".")
    half = 0.5 * 10 ** -len(digits.partition(".")[2]) + 1e-9
    return any(abs(told * scale - float(digits)) <= half for scale in SCALES)
