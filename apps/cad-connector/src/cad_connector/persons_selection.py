import logging
from collections.abc import AsyncIterator, Collection, Sequence
from contextlib import asynccontextmanager
from dataclasses import dataclass

from cad_connector.asked_elements import as_elements
from cad_connector.instances import Instance
from cad_connector.wire import CallFailed

log = logging.getLogger(__name__)


@dataclass(frozen=True)
class KeptSelection:
    instance: Instance
    before: Sequence[str]

    async def put_back(self) -> None:
        await select_again(self.instance, self.before)


@asynccontextmanager
async def same_selection(instance: Instance) -> AsyncIterator[KeptSelection]:
    """Archicad selects what its undo gives back, and the person never chose that."""
    kept = KeptSelection(instance, await selected(instance))
    try:
        yield kept
    finally:
        await kept.put_back()


async def selected(instance: Instance) -> list[str]:
    answer = await instance.archicad.everything("elements_get_selected_elements", None, "elements")
    return [one["elementId"]["guid"].upper() for one in answer["elements"]]


async def select_again(instance: Instance, before: Sequence[str], but_only_over: Collection[str] | None = None) -> None:
    try:
        now = await selected(instance)
        if set(now) == set(before) or (but_only_over is not None and not set(now) <= set(but_only_over)):
            return
        await instance.archicad.call("elements_deselect_all")
        if before:
            await instance.archicad.call(
                "elements_change_selection_of_elements", {"addElementsToSelection": as_elements(before)}
            )
    except CallFailed as error:
        log.info("The selection was not put back: %s", error.code)
