import logging
from collections.abc import AsyncIterator, Sequence
from contextlib import asynccontextmanager
from dataclasses import dataclass, field

from cad_connector.archicad_port import NoAnswer
from cad_connector.attribute_names import LAYER
from cad_connector.change_plan import PlannedStep
from cad_connector.instances import Instance
from cad_connector.wire import CallFailed, ChangeRow

log = logging.getLogger(__name__)
READ, WRITE = "attributes_get_layer_attributes", "attributes_modify_layers"
SETTINGS = ("isHidden", "isLocked", "isWireframe", "intersectionGroupNr")
OF_ATTRIBUTES = "attributes_"
Layers = dict[str, dict]


@dataclass
class KeptLayers:
    """What the layers of the project were set to before the change, and what of it could not be put back."""

    switched: bool = False
    left: list[ChangeRow] = field(default_factory=list)
    before: Layers | None = None

    async def put_back(self, instance: Instance) -> None:
        if self.before is None:
            return
        try:
            await _put_back(instance, self.before, self)
        except (CallFailed, NoAnswer) as error:
            log.warning("The layers could not be put back: %s", type(error).__name__)


@asynccontextmanager
async def layers_kept(instance: Instance, steps: Sequence[PlannedStep]) -> AsyncIterator[KeptLayers]:
    """Working on a layout can leave the layers as that layout shows them, which nobody asked for."""
    kept = KeptLayers()
    if all(one.rehearsed for one in steps) or any(one.command.startswith(OF_ATTRIBUTES) for one in steps):
        yield kept
        return
    kept.before = await _read(instance)
    try:
        yield kept
    finally:
        await kept.put_back(instance)


async def _read(instance: Instance) -> Layers:
    asked = [{"attributeId": {"guid": one.guid}} for one in (await instance.attributes(LAYER)).attributes]
    answer = await instance.archicad.call(READ, {"attributeIds": asked})
    found = (one["layerAttribute"] for one in answer["attributes"] if "layerAttribute" in one)
    return {one["attributeId"]["guid"]: one for one in found}


async def _put_back(instance: Instance, before: Layers, kept: KeptLayers) -> None:
    switched = _different(before, await _read(instance))
    if not switched:
        return
    kept.switched = True
    asked = [{"attributeId": {"guid": guid}, **{name: before[guid][name] for name in SETTINGS}} for guid in switched]
    try:
        await instance.archicad.call(WRITE, {"layers": asked})
    finally:
        left = _different(before, await _read(instance)).values()
        kept.left = [
            ChangeRow(guid=None, type=LAYER, element_id=one["name"], story=None, action="modify") for one in left
        ]


def _different(before: Layers, now: Layers) -> Layers:
    return {
        guid: one
        for guid, one in now.items()
        if guid in before and any(one[name] != before[guid][name] for name in SETTINGS)
    }
