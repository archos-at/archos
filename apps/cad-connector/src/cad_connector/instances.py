import asyncio
import re
import time
from collections import Counter
from collections.abc import Awaitable, Callable, Collection, Iterable, Iterator, Mapping
from contextlib import contextmanager
from contextvars import ContextVar
from dataclasses import dataclass, field
from hashlib import sha256
from uuid import uuid4

from cad_connector.answer_pages import AnswerPages
from cad_connector.archicad_port import GATE_SECONDS, ArchicadPort, holding_what_others_need
from cad_connector.attribute_names import SETTABLE, AttributeList, read_attributes, with_attributes
from cad_connector.camera import PersonsCamera
from cad_connector.command_policy import Policy, policy_under
from cad_connector.composite_builds import CompositeBuild
from cad_connector.model_copy import ModelCopy
from cad_connector.persons_sight import PersonsSight
from cad_connector.property_catalogue import PropertyCatalogue, read_catalogue
from cad_connector.seen_previews import SeenPreviews
from cad_connector.story_elements import StoryElements
from cad_connector.wire import SELECTION_GUIDS, CallFailed, InstanceReport, Problem, Selection

BeforeWriting = Callable[[], Awaitable[None]]
FIRST_VERSION, LAST_VERSION = 25, 30
FIRST_TAPIR = 3
CACHE_SECONDS = 60.0
SWITCHED: dict = {}
any_age: ContextVar[bool] = ContextVar("any_age", default=False)
BLOCKED_REASON, VERSION_REASON, TAPIR_REASON = "not_answering", "unsupported_version", "outdated_tapir"
UNRESPONSIVE = "unresponsive"
SUPPORTED = f"Archicad {FIRST_VERSION} to {LAST_VERSION} are supported."
TAKEN_BACK = "↩"
PROJECT_CHANGED = "Another project was opened in this Archicad. Read the open projects again."


@contextmanager
def as_the_preview_read_it() -> Iterator[None]:
    """What was read for the preview serves its apply too, however long the person thought about it."""
    before = any_age.set(True)
    try:
        yield
    finally:
        any_age.reset(before)


class ProjectSwitched(CallFailed):
    def __init__(self) -> None:
        super().__init__("unavailable", PROJECT_CHANGED)


@dataclass(frozen=True)
class Project:
    name: str
    kind: str
    location: str | None

    def key(self, instance_id: str) -> str:
        if self.location is None or self.kind == "untitled":
            return sha256(f"untitled:{instance_id}".encode()).hexdigest()
        normal = re.sub(r"[\\/]+", "/", self.location).casefold()
        return sha256(f"{self.kind}:{normal}".encode()).hexdigest()

    def is_shown_by(self, info: dict) -> bool:
        kind = "untitled" if info["isUntitled"] else "teamwork" if info["isTeamwork"] else "solo"
        return kind == self.kind and (kind == "untitled" or info.get("projectName") == self.name)


@dataclass(frozen=True)
class Story:
    index: int
    name: str
    elevation: float


@dataclass
class Cached[Value]:
    value: Value
    revision: int
    read_at: float = field(default_factory=time.monotonic)

    def is_fresh(self, revision: int) -> bool:
        return self.revision == revision and (any_age.get() or time.monotonic() - self.read_at < CACHE_SECONDS)


@dataclass
class Instance:
    archicad: ArchicadPort
    project: Project
    tapir_version: str | None
    warning: str | None
    instance_id: str = field(default_factory=lambda: str(uuid4()))
    project_info: dict | None = None
    revision: int = 1
    revision_known: bool = False
    restless: Mapping[str, str] = field(default_factory=dict)
    selection: tuple[int, tuple[str, ...]] | None = None
    highlighted: bool = False
    colors_known: bool = False
    selection_types: dict[str, int] | None = None
    stories_cache: Cached[tuple[Story, ...]] | None = None
    catalogue_cache: Cached[PropertyCatalogue] | None = None
    attribute_caches: dict[str, Cached[AttributeList]] = field(default_factory=dict)
    story_caches: dict[int, Cached[StoryElements]] = field(default_factory=dict)
    build_caches: dict[str, Cached[CompositeBuild]] = field(default_factory=dict)
    previews: SeenPreviews = field(default_factory=SeenPreviews)
    pages: AnswerPages = field(default_factory=AnswerPages)
    copy: ModelCopy | None = None
    camera: PersonsCamera = field(default_factory=PersonsCamera)
    sight: PersonsSight = field(default_factory=PersonsSight)
    catalogue_reading: asyncio.Lock = field(default_factory=asyncio.Lock)

    @property
    def version(self) -> int:
        return self.archicad.version

    @property
    def policy(self) -> Policy:
        return policy_under(self.tapir_version)

    @property
    def project_key(self) -> str:
        return self.project.key(self.instance_id)

    async def confirm_project(self) -> None:
        info = await self.archicad.call("project_get_project_info", seconds=GATE_SECONDS)
        if self.project_info is None and self.project.is_shown_by(info):
            self.project_info = info
        if info != self.project_info:
            self.project_info = SWITCHED
            raise ProjectSwitched

    async def stories(self) -> tuple[Story, ...]:
        if self.stories_cache is None or not self.stories_cache.is_fresh(self.revision):
            revision = self.revision
            answer = await self.archicad.call("project_get_stories")
            found = tuple(Story(one["index"], one["name"], one["level"]) for one in answer["stories"])
            self.stories_cache = Cached(found, revision)
        return self.stories_cache.value

    async def catalogue(self, newer_than: float = 0.0) -> PropertyCatalogue:
        async with self.catalogue_reading:
            with holding_what_others_need():
                return await self._read_catalogue(newer_than)

    async def _read_catalogue(self, newer_than: float) -> PropertyCatalogue:
        cached = self.catalogue_cache
        if cached is None or cached.read_at <= newer_than or not cached.is_fresh(cached.revision):
            found = await read_catalogue(self.archicad)
            cached = Cached(with_attributes(found, await self._settable_attributes()), self.revision)
            self.catalogue_cache = cached
        return cached.value

    async def attributes(self, kind: str, renewed: bool = False) -> AttributeList:
        cached = self.attribute_caches.get(kind)
        if renewed or cached is None or not cached.is_fresh(cached.revision):
            cached = Cached(await read_attributes(self.archicad, kind), self.revision)
            self.attribute_caches[kind] = cached
        return cached.value

    async def _settable_attributes(self) -> dict[str, AttributeList]:
        found = {}
        for kind, _ in SETTABLE.values():
            try:
                found[kind] = await self.attributes(kind)
            except CallFailed as error:
                if error.code not in ("refused", "archicad"):
                    raise
        return found

    async def read_selection(self) -> tuple[int, tuple[str, ...]]:
        answer = await self.archicad.call("elements_get_selected_elements", seconds=GATE_SECONDS)
        guids = tuple(one["elementId"]["guid"].upper() for one in answer["elements"])
        return len(guids), guids[:SELECTION_GUIDS]

    async def read_selection_types(self, selection: tuple[int, tuple[str, ...]]) -> dict[str, int] | None:
        count, guids = selection
        if count != len(guids):
            return None
        if not guids:
            return {}
        asked = {"elements": [{"elementId": {"guid": one}} for one in guids], "fields": ["type"]}
        try:
            answer = await self.archicad.call("elements_get_details_of_elements", asked, seconds=GATE_SECONDS)
        except CallFailed as error:
            if error.code == "unavailable":
                raise
            return None
        types = Counter(one["type"] for one in answer["detailsOfElements"] if "type" in one)
        return dict(types) if types.total() == count else None

    def changed(self, touched: Iterable[str] = (), gone: Iterable[str] = ()) -> None:
        self.revision += 1
        if self.copy is not None:
            now = time.monotonic()
            self.copy.remove(gone, now)
            self.copy.touch(touched, now)

    def changes_unknown(self) -> None:
        if self.copy is not None:
            self.copy.start_over()

    def applied(self, title: str, outcome: Mapping) -> None:
        if self.copy is not None:
            guids = [one["guid"] for one in outcome.get("changes", ()) if one.get("guid")]
            self.copy.note_applied(title, guids, time.monotonic())

    def taken_back(self, title: str, guids: Iterable[str]) -> None:
        if self.copy is not None:
            self.copy.note_applied(f"{TAKEN_BACK} {title}", guids, time.monotonic())

    def follow(self) -> None:
        if self.copy is None:
            self.copy = ModelCopy()

    def forget_copy(self) -> None:
        self.copy = None

    def report(self) -> InstanceReport:
        selection = self.selection
        return InstanceReport(
            instance_id=self.instance_id,
            project_name=self.project.name[:300],
            project_key=self.project_key,
            project_kind=self.project.kind,
            archicad_version=str(self.version),
            tapir_version=self.tapir_version,
            warning=self.warning[:1000] if self.warning else None,
            model_revision=f"{self.instance_id[:8]}-{self.revision}" if self.revision_known else None,
            selection=selection and Selection(count=selection[0], guids=list(selection[1]), types=self.selection_types),
            waiting=self.archicad.waiting,
            highlighted=self.highlighted,
            state_hash=self.copy.hash if self.copy else None,
        )

    def problem(self) -> Problem | None:
        if self.archicad.blocked:
            message = f"Archicad with {self.project.name} is not answering. A dialog is probably open in it."
            return Problem(reason=BLOCKED_REASON, message=message, instance_id=self.instance_id)
        if self.tapir_version and _major(self.tapir_version) < FIRST_TAPIR:
            message = f"Tapir {self.tapir_version} is installed; version {FIRST_TAPIR} is needed."
            return Problem(reason=TAPIR_REASON, message=message, instance_id=self.instance_id)
        return None


@dataclass
class OpenInstances:
    by_port: dict[int, Instance] = field(default_factory=dict)
    unavailable: tuple[Problem, ...] = ()

    def find(self, instance_id: str) -> Instance:
        for one in self.by_port.values():
            if one.instance_id.lower() == instance_id.lower():
                return one
        raise CallFailed("unavailable", "This Archicad project is no longer open on the machine.")

    def reports(self) -> list[InstanceReport]:
        return [one.report() for one in self.by_port.values()][:10]

    def problems(self) -> list[Problem]:
        blocked = [one.problem() for one in self.by_port.values()]
        return [*self.unavailable, *(one for one in blocked if one)][:10]

    def doubted(self, discovered: dict) -> list[Instance]:
        """The known ones that look gone or changed: while the person draws, Archicad does not say what is open."""
        same = {
            one["port"]: Project(one["projectName"], one["projectType"], one["projectPath"])
            for one in discovered["activeInstances"]
        }
        return [one for port, one in self.by_port.items() if same.get(port) != one.project]

    def take(
        self, discovered: dict, port_for: Callable[[int, int], ArchicadPort], held_up: Collection[int] = ()
    ) -> bool:
        active = [one for one in discovered["activeInstances"] if one["port"] not in held_up]
        answered = {one["port"] for one in active}
        found = {
            port: one
            for port, one in self.by_port.items()
            if port in held_up or (port not in answered and one.archicad.answering)
        }
        unavailable = sorted(discovered["unavailableInstances"], key=lambda one: one["reason"] != UNRESPONSIVE)
        busy = min(len(found), sum(one["reason"] == UNRESPONSIVE for one in unavailable))
        problems = [
            Problem(reason=one["reason"], message=f"{one['message'][:900]} {SUPPORTED}") for one in unavailable[busy:]
        ]
        for one in active:
            version = int(one["archicadVersion"])
            if not FIRST_VERSION <= version <= LAST_VERSION:
                problems.append(_unsupported(version))
                continue
            found[one["port"]] = self._instance(one, version, port_for)
        changed = found != self.by_port or tuple(problems) != self.unavailable
        self.by_port, self.unavailable = found, tuple(problems)
        return changed

    def _instance(self, one: dict, version: int, port_for: Callable[[int, int], ArchicadPort]) -> Instance:
        project = Project(one["projectName"], one["projectType"], one["projectPath"])
        known = self.by_port.get(one["port"])
        same_program = known is not None and known.version == version
        if same_program and known.project == project and known.project_info != SWITCHED:
            known.tapir_version, known.warning = one["tapirVersion"], _warning(one)
            return known
        archicad = known.archicad if same_program else port_for(one["port"], version)
        return Instance(archicad, project, one["tapirVersion"], _warning(one))


def _warning(one: dict) -> str | None:
    """The server asks for an update of any Tapir but its own; here each command says which one it needs."""
    told = one["warning"] and "older than supported" in one["warning"]
    return (
        f"Tapir {one['tapirVersion']} is installed: a command that needs a later one says so."
        if told
        else one["warning"]
    )


def _major(version: str) -> int:
    found = re.match(r"\d+", version)
    return int(found[0]) if found else FIRST_TAPIR


def _unsupported(version: int) -> Problem:
    return Problem(reason=VERSION_REASON, message=f"Archicad {version} is not supported. {SUPPORTED}")
