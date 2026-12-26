import logging
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from cad_connector.instances import Instance
from cad_connector.wire import CallFailed

log = logging.getLogger(__name__)
READ, WRITE, SUSPENDED = "grouping_get_suspend_groups_mode", "grouping_set_suspend_groups_mode", "suspendGroups"


@asynccontextmanager
async def groups_aside(instance: Instance) -> AsyncIterator[None]:
    """Moving one element of a group moves the whole group: only what the person was shown may move."""
    together = not (await instance.archicad.call(READ))[SUSPENDED]
    if together:
        await instance.archicad.call(WRITE, {SUSPENDED: True})
    try:
        yield
    finally:
        if together:
            await _let_them_be(instance)


async def _let_them_be(instance: Instance) -> None:
    try:
        await instance.archicad.call(WRITE, {SUSPENDED: False})
    except CallFailed as error:
        log.warning("The groups of Archicad stay suspended: %s", error.code)
