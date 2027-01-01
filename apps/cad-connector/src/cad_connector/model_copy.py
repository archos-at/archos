from collections.abc import Iterable, Mapping
from dataclasses import dataclass, field, replace
from itertools import islice, takewhile

from cad_connector.element_pieces import BUILT, FURNISHED, content_hash
from cad_connector.state_wire import Occasion, state_hash
from cad_connector.wire import ElementRow

TOUCHING = 100
CALM_SECONDS = 120.0
APPLIED_SECONDS = 120.0
ORDER = {kind: at for at, kind in enumerate((*BUILT, *FURNISHED))}
NEW_KIND = ""
Box = tuple[int, ...]


@dataclass(frozen=True)
class KnownElement:
    hash: str
    kind: str
    story: int | None
    surfaces: tuple[str, ...]
    box: Box | None


@dataclass(frozen=True)
class Moment:
    occasion: Occasion
    message: str | None = None


@dataclass(frozen=True)
class AppliedChange:
    title: str
    at: float
    framed: bool = False


@dataclass
class ModelCopy:
    known: dict[str, KnownElement] = field(default_factory=dict)
    to_read: dict[str, bool] = field(default_factory=dict)
    kinds: dict[str, str] = field(default_factory=dict)
    being_read: set[str] = field(default_factory=set)
    listed: bool = False
    frame: str | None = None
    told: str | None = None
    changed_at: float = 0.0
    saved_at: float | None = None
    was_saved: bool = False
    applied: AppliedChange | None = None
    version: int = 0
    _hash: tuple[int, str] | None = None

    def start_over(self) -> None:
        """Nobody knows what changed meanwhile: every element is looked at again, and only different ones travel."""
        self.listed = False

    def list_all(self, rows: Iterable[ElementRow]) -> None:
        kinds = {one.guid: one.type for one in rows if one.type in ORDER}
        self.kinds = kinds
        for gone in self.known.keys() - kinds.keys():
            del self.known[gone]
        self.to_read = dict.fromkeys(sorted(kinds, key=lambda guid: ORDER[kinds[guid]]), False)
        self.listed = True
        self._moved()

    @property
    def next_kind(self) -> str:
        return self.kinds.get(next(iter(self.to_read), ""), NEW_KIND)

    def next_to_read(self, most: int) -> list[str]:
        kind = self.next_kind
        found = list(islice(takewhile(lambda guid: self.kinds.get(guid, NEW_KIND) == kind, self.to_read), most))
        self.being_read = {*found}
        return found

    def touch(self, guids: Iterable[str], now: float) -> None:
        touched = [one.upper() for one in guids]
        self.being_read -= {*touched}
        self.to_read = dict.fromkeys(touched, True) | self.to_read
        self.changed_at = now

    def remove(self, guids: Iterable[str], now: float) -> None:
        for guid in guids:
            self.to_read.pop(guid.upper(), None)
            if gone := self.known.pop(guid.upper(), None):
                self._look_beside(guid.upper(), gone)
                self._moved()
        self.changed_at = now

    def keep(self, piece: Mapping) -> None:
        guid, kind = piece["guid"], piece["type"]
        self.kinds[guid] = kind
        now = KnownElement(content_hash(piece), kind, piece["story"], tuple(piece["surfaces"]), _box(piece))
        before, spreads = self.known.get(guid), self.to_read.pop(guid, False)
        if before is not None and before.hash == now.hash:
            return
        self.known[guid] = now
        self._moved()
        if spreads:
            for one in (before, now):
                self._look_beside(guid, one)

    def _look_beside(self, changed_guid: str, changed: KnownElement | None) -> None:
        """What meets a changed element is trimmed by it, though nobody touched it."""
        if changed is None or changed.box is None or changed.kind in FURNISHED:
            return
        for guid, one in self.known.items():
            if (
                guid != changed_guid
                and one.box is not None
                and one.kind not in FURNISHED
                and _meet(one.box, changed.box)
            ):
                self.to_read.setdefault(guid, False)

    def read_again(self, hashes: Iterable[str]) -> None:
        wanted = set(hashes)
        self.to_read |= {guid: False for guid, one in self.known.items() if one.hash in wanted}

    @property
    def awaits_frame(self) -> bool:
        return self.applied is not None and not self.applied.framed

    def stands_on(self, frame: str, noticed_at: float | None = None, after: AppliedChange | None = None) -> None:
        if after is not None and after is self.applied:
            self.applied = replace(after, framed=True)
        if frame != self.frame:
            self.frame = frame
            self.changed_at = self.changed_at if noticed_at is None else noticed_at
            self._moved()

    def _moved(self) -> None:
        self.version += 1

    @property
    def is_settled(self) -> bool:
        return self.listed and not self.to_read and self.frame is not None

    @property
    def elements(self) -> dict[str, str]:
        return {guid: one.hash for guid, one in self.known.items()}

    @property
    def one_of_each_story(self) -> dict[int, str]:
        return {one.story: guid for guid, one in self.known.items() if one.story is not None}

    @property
    def surfaces(self) -> set[str]:
        return {surface for one in self.known.values() for surface in one.surfaces}

    @property
    def hash(self) -> str | None:
        """Of the whole model as it is open now; none while something is still to be read."""
        if not self.is_settled or self.frame is None:
            return None
        if self._hash is None or self._hash[0] != self.version:
            self._hash = (self.version, state_hash(self.frame, self.elements))
        return self._hash[1]

    @property
    def has_news(self) -> bool:
        return self.hash is not None and self.hash != self.told

    def note_applied(self, title: str, guids: Iterable[str], now: float) -> None:
        self.applied = AppliedChange(title, now)
        self.touch(guids, now)

    def note_saved(self, saved_at: float | None) -> None:
        if self.saved_at is not None and saved_at != self.saved_at:
            self.was_saved = self.has_news or not self.is_settled
        self.saved_at = saved_at

    def moment(self, now: float) -> Moment | None:
        if not self.has_news:
            self._forget_a_change_that_left_nothing_new()
            return None
        if self.told is None:
            return Moment("opened")
        if self.applied is not None and now - self.applied.at <= APPLIED_SECONDS:
            return Moment("change", self.applied.title)
        if self.was_saved:
            return Moment("saved")
        return Moment("calm") if now - self.changed_at >= CALM_SECONDS else None

    def _forget_a_change_that_left_nothing_new(self) -> None:
        if self.is_settled and not self.awaits_frame:
            self.applied = None

    def was_told(self, content_hash: str) -> None:
        self.told, self.applied, self.was_saved = content_hash, None, False


def _box(piece: Mapping) -> Box | None:
    points = [body["points"] for body in piece["bodies"]]
    axes = [[value for one in points for value in one[axis::3]] for axis in range(3)]
    return (*map(min, axes), *map(max, axes)) if axes[0] else None


def _meet(one: Box, other: Box) -> bool:
    return all(one[axis] <= other[axis + 3] + TOUCHING and other[axis] <= one[axis + 3] + TOUCHING for axis in range(3))
