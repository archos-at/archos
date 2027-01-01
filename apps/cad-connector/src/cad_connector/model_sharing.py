import asyncio
import contextlib
import logging
import time
from dataclasses import dataclass, field
from pathlib import Path
from typing import TYPE_CHECKING

from cad_connector.archicad_port import ConnectionLost, canonical, standing_back_until
from cad_connector.element_facts import read_pieces
from cad_connector.element_pieces import BUILT, FURNISHED
from cad_connector.element_reads import elements_of, read_rows
from cad_connector.failures import note_failure
from cad_connector.instances import Instance, ProjectSwitched
from cad_connector.machine_files import place_of
from cad_connector.model_copy import Moment
from cad_connector.model_frame import read_frame, read_surfaces
from cad_connector.state_wire import HASHES_PER_REQUEST, ModelState, Pieces, PiecesWanted, hash_of
from cad_connector.wire import TAKES_CLASSIFICATIONS, TAKES_FILE_AGE, CallFailed
from cad_connector.workspace import Rejected, Unauthorized, Unreachable, backoff_seconds

if TYPE_CHECKING:
    from cad_connector.session import Session

log = logging.getLogger(__name__)
LOOK_SECONDS, IDLE_SECONDS = 0.1, 0.5
REST_SHARE = 2.0
FRAME_SECONDS, FRAME_SHARE = 20.0, 100
BLOCKED_SECONDS = 0.25
FIRST_SLICE, MOST_AT_ONCE, GROWTH = 1, 40, 3
SENT_AT_ONCE = 2_000_000
PIECE_BYTES = 8_000_000
REFUSED_SECONDS = 600.0


@dataclass
class Outbox:
    """Pieces on their way: sent once they are worth a request, and before the state that names them."""

    pieces: dict[str, str] = field(default_factory=dict)

    @property
    def is_full(self) -> bool:
        return sum(map(len, self.pieces.values())) >= SENT_AT_ONCE or len(self.pieces) >= MOST_AT_ONCE

    def put(self, piece: dict) -> dict:
        text = canonical(piece)
        if len(text.encode()) > PIECE_BYTES:
            piece = {**piece, "bodies": [], "surfaces": []}
            text = canonical(piece)
        self.pieces[hash_of(text)] = text
        return piece


@dataclass
class Following:
    instance: Instance
    project_key: str
    takes: frozenset[str]
    outbox: Outbox = field(default_factory=Outbox)
    framed: int | None = None
    look_again_unprompted_at: float | None = None
    at_once: dict[str, int] = field(default_factory=dict)
    next_at: float | None = None
    failures: int = 0


@dataclass
class ModelSharing:
    """Brings the state of every open, linked model to its project, in slices so small that nobody waits for them."""

    session: "Session"
    followed: dict[str, Following] = field(default_factory=dict)

    async def run(self) -> None:
        while True:
            await asyncio.sleep(LOOK_SECONDS)
            shared = self._shared()
            for name in [*self.followed]:
                if name not in shared:
                    await self._leave(self.followed.pop(name))
            for name, instance in shared.items():
                one = self.followed.setdefault(name, Following(instance, instance.project_key, self.session.takes))
                instance.follow()
                if one.next_at is None or time.monotonic() >= one.next_at:
                    await self._look_after(one)

    def _shared(self) -> dict[str, Instance]:
        keys = {one.project_key for one in self.session.bindings if one.share}
        there = self.session.watch.open_instances.by_port.values()
        return {one.instance_id: one for one in there if one.project_key in keys}

    async def _leave(self, one: Following) -> None:
        open_still = one.instance in self.session.watch.open_instances.by_port.values()
        if not open_still:
            await self._tell_last(one)
        one.instance.forget_copy()

    async def _look_after(self, one: Following) -> None:
        archicad = one.instance.archicad
        kept_busy = archicad.seconds_answering
        try:
            with standing_back_until(self.session.watch.nobody_asks):
                await self._step(one)
            one.failures = 0
            one.next_at = time.monotonic() + (REST_SHARE * (archicad.seconds_answering - kept_busy) or IDLE_SECONDS)
        except (ProjectSwitched, ConnectionLost):
            self.session.watch.look_again.set()
        except Rejected as error:
            log.info("The workspace does not take the state of a model now (%d).", error.status)
            one.next_at = time.monotonic() + REFUSED_SECONDS
        except Unreachable:
            one.failures += 1
            one.next_at = time.monotonic() + backoff_seconds(one.failures, 1.0)
        except (CallFailed, Unauthorized) as error:
            one.failures += 1
            one.next_at = time.monotonic() + backoff_seconds(one.failures, 1.0)
            log.info(
                "A slice of a model was not read: %s at %s",
                getattr(error, "code", type(error).__name__),
                place_of(error),
            )
        except Exception as error:
            one.next_at = time.monotonic() + REFUSED_SECONDS
            log.error("Sharing a model failed: %s at %s", type(error).__name__, place_of(error))
            note_failure(error, "sharing", str(one.instance.version))

    async def _step(self, one: Following) -> None:
        instance, copy = one.instance, one.instance.copy
        archicad = instance.archicad
        if one.takes != self.session.takes:
            self._start_over_for_another_workspace(one)
        if one.outbox.is_full:
            await self._send_pieces(one)
        if copy is None or not instance.revision_known or self.session.busy or archicad.answering or archicad.waiting:
            return
        if not copy.listed:
            copy.list_all(await elements_of(instance, (*BUILT, *FURNISHED)))
        elif copy.to_read:
            await self._read_slice(one)
        elif (
            one.framed != copy.version
            or copy.awaits_frame
            or one.look_again_unprompted_at is None
            or time.monotonic() >= one.look_again_unprompted_at
        ):
            await self._read_frame(one)
        else:
            copy.note_saved(await asyncio.to_thread(_saved_at, instance.project.location))
            if moment := copy.moment(time.monotonic()):
                await self._tell(one, moment)

    def _start_over_for_another_workspace(self, one: Following) -> None:
        one.takes, one.outbox.pieces = self.session.takes, {}
        if one.instance.copy is not None:
            one.instance.copy.start_over()

    async def _read_slice(self, one: Following) -> None:
        instance, copy = one.instance, one.instance.copy
        kind = copy.next_kind
        size = one.at_once.get(kind, FIRST_SLICE)
        guids = copy.next_to_read(size)
        instance.archicad.longest_answer = 0.0
        rows = await read_rows(instance, guids)
        there = [row for row in rows if row.type in (*BUILT, *FURNISHED)]
        pieces = await read_pieces(instance, there, classified=TAKES_CLASSIFICATIONS in one.takes) if there else []
        await instance.confirm_project()
        one.at_once[kind] = _next_slice(size, instance.archicad.longest_answer)
        copy.remove(copy.being_read - {row.guid for row in there}, copy.changed_at)
        for piece in pieces:
            if piece["guid"] in copy.being_read:
                copy.keep(one.outbox.put(piece))
        if one.outbox.is_full or not copy.to_read:
            await self._send_pieces(one)
        self.session.watch.news.set()

    async def _read_frame(self, one: Following) -> None:
        instance, copy = one.instance, one.instance.copy
        version, applied, started = copy.version, copy.applied, time.monotonic()
        surfaces = await read_surfaces(instance.archicad, copy.surfaces)
        frame = await read_frame(instance, copy, surfaces)
        await instance.confirm_project()
        if copy.version != version:
            return
        now = time.monotonic()
        one.look_again_unprompted_at = now + max(FRAME_SECONDS, FRAME_SHARE * (now - started))
        copy.stands_on(frame, noticed_at=now if one.framed == version else None, after=applied)
        one.framed = copy.version
        self.session.watch.news.set()

    async def _send_pieces(self, one: Following) -> None:
        token, pieces = self._token(), one.outbox.pieces
        if not pieces:
            return
        wanted = PiecesWanted(project_key=one.project_key, hashes=list(pieces)[:HASHES_PER_REQUEST])
        missing = await self.session.workspace.missing_pieces(token, wanted)
        if missing:
            texts = [pieces[found] for found in missing if found in pieces]
            await self.session.workspace.send_pieces(token, Pieces(project_key=one.project_key, pieces=texts))
        one.outbox.pieces = {}

    async def _tell(self, one: Following, moment: Moment) -> None:
        copy = one.instance.copy
        if copy.frame is None or copy.hash is None:
            return
        await self._send_pieces(one)
        state = ModelState(
            project_key=one.project_key,
            frame=copy.frame,
            elements=copy.elements,
            occasion=moment.occasion,
            message=moment.message,
            file_age_seconds=_age(copy.saved_at) if TAKES_FILE_AGE in one.takes else None,
        )
        now = copy.hash
        answer = await self.session.workspace.send_state(self._token(), state)
        if answer.status == "missing":
            copy.read_again(answer.missing)
            return
        copy.was_told(now)
        log.info("The state of a model reached its project (%s, %s).", moment.occasion, answer.status)

    async def _tell_last(self, one: Following) -> None:
        copy = one.instance.copy
        if copy is None or copy.told is None or not copy.has_news:
            return
        with contextlib.suppress(Unauthorized, Unreachable, Rejected):
            await self._tell(one, Moment("closing"))

    async def say_goodbye(self) -> None:
        await asyncio.gather(*(self._tell_last(one) for one in self.followed.values()))

    def _token(self) -> str:
        if self.session.token is None:
            raise Unauthorized
        return self.session.token


def _next_slice(size: int, blocked: float) -> int:
    """As many as Archicad answers for before the person at it notices, by the slowest answer to the last ones."""
    fits = int(size * BLOCKED_SECONDS / max(blocked, 0.001))
    return max(1, min(MOST_AT_ONCE, max(size // 2, min(fits, size * GROWTH))))


def _age(saved_at: float | None) -> int | None:
    return None if saved_at is None else round(time.time() - saved_at)


def _saved_at(location: str | None) -> float | None:
    try:
        return Path(location).stat().st_mtime if location else None
    except OSError:
        return None
