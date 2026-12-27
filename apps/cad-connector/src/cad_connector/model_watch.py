import asyncio
import logging
import time
from dataclasses import dataclass, field

from cad_connector.archicad_port import ArchicadPort, ConnectionLost, WrongMoment
from cad_connector.bridge import Bridge
from cad_connector.element_changes import ElementChanges
from cad_connector.instances import Instance, OpenInstances, ProjectSwitched
from cad_connector.model_show import end_highlight_of_an_earlier_project_or_connector
from cad_connector.official_server import ServerGone, ToolRefused
from cad_connector.wire import CallFailed, Problem, Waiting

log = logging.getLogger(__name__)
DISCOVERY_SECONDS = 5.0
SELECTION_SECONDS = 0.4
PROJECT_SECONDS = 2.0
RESTART_SECONDS = 5.0
BLOCKED_LOOK_SECONDS = 1.0
PROBLEM_SECONDS = 0.5
BRIDGE_PROBLEM = Problem(reason="bridge_failed", message="The connector's part that talks to Archicad does not start.")


@dataclass
class ModelWatch:
    bridge: Bridge
    open_instances: OpenInstances = field(default_factory=OpenInstances)
    news: asyncio.Event = field(default_factory=asyncio.Event)
    look_again: asyncio.Event = field(default_factory=asyncio.Event)
    first_look: asyncio.Event = field(default_factory=asyncio.Event)
    nobody_asks: asyncio.Event = field(default_factory=asyncio.Event)
    watchers: dict[str, asyncio.Task] = field(default_factory=dict)
    reported: tuple[list[Problem], list[Waiting | None]] = ([], [])

    def __post_init__(self) -> None:
        self.nobody_asks.set()

    async def run(self) -> None:
        problems = asyncio.create_task(self._watch_problems())
        try:
            while True:
                await self._discover()
                self.look_again.clear()
                try:
                    async with asyncio.timeout(DISCOVERY_SECONDS):
                        await self.look_again.wait()
                except TimeoutError:
                    continue
        finally:
            for one in (problems, *self.watchers.values()):
                one.cancel()

    def standing(self) -> tuple[list[Problem], list[Waiting | None]]:
        waiting = [one.archicad.waiting for one in self.open_instances.by_port.values()]
        return self.open_instances.problems(), waiting

    async def _watch_problems(self) -> None:
        while True:
            if self.standing() != self.reported:
                self.news.set()
            await asyncio.sleep(PROBLEM_SECONDS)

    async def _discover(self) -> None:
        if any(
            one.archicad.blocked or not one.archicad.unchanging.is_set() for one in self.open_instances.by_port.values()
        ):
            return
        try:
            server = await self.bridge.server()
            found = await server.call_tool("discovery_list_active_archicads", {})
        except (ServerGone, ToolRefused, TimeoutError, OSError) as error:
            log.warning("Looking for open Archicads failed: %s", type(error).__name__)
            self.open_instances.unavailable = (BRIDGE_PROBLEM,)
            self.first_look.set()
            await asyncio.sleep(RESTART_SECONDS)
            return
        discovered = dict(found.content)
        doubted = [one.archicad for one in self.open_instances.doubted(discovered)]
        held_up = [one.port for one in doubted if await one.is_held_up()]
        if self.open_instances.take(discovered, self._port, held_up):
            self.news.set()
        self._keep_watchers()
        self.first_look.set()

    def _port(self, port: int, version: int) -> ArchicadPort:
        return ArchicadPort(port, version, self.bridge.server)

    def _keep_watchers(self) -> None:
        there = {one.instance_id: one for one in self.open_instances.by_port.values()}
        for gone in self.watchers.keys() - there.keys():
            self.watchers.pop(gone).cancel()
        for name, instance in there.items():
            if name not in self.watchers or self.watchers[name].done():
                self.watchers[name] = asyncio.create_task(self._watch(instance))

    async def _watch(self, instance: Instance) -> None:
        changes, project_at = ElementChanges(), 0.0
        while True:
            await instance.archicad.unchanging.wait()
            started = time.monotonic()
            try:
                if started >= project_at:
                    await instance.confirm_project()
                    project_at = started + PROJECT_SECONDS
                await instance.archicad.unchanging.wait()
                await end_highlight_of_an_earlier_project_or_connector(instance)
                await self._look_at_selection(instance)
                await instance.archicad.unchanging.wait()
                if await changes.look(instance, self.nobody_asks):
                    self.news.set()
                if instance.catalogue_cache is None:
                    await instance.catalogue()
            except (ProjectSwitched, ConnectionLost):
                self.look_again.set()
                return
            except CallFailed as error:
                self._note_blocked(instance, error)
            await asyncio.sleep(min(BLOCKED_LOOK_SECONDS, max(SELECTION_SECONDS, time.monotonic() - started)))

    async def _look_at_selection(self, instance: Instance) -> None:
        selection = await instance.read_selection()
        if selection != instance.selection:
            instance.selection_types = await instance.read_selection_types(selection)
            instance.selection = selection
            self.news.set()

    def _note_blocked(self, instance: Instance, error: CallFailed) -> None:
        if instance.archicad.blocked and instance.selection is not None:
            log.info("Archicad on port %d is not answering.", instance.archicad.port)
            instance.selection = None
        elif error.code != "unavailable" and not isinstance(error, WrongMoment):
            log.warning("Watching Archicad on port %d failed: %s", instance.archicad.port, error.code)
