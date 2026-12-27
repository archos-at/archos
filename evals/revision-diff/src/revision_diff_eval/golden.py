from __future__ import annotations

import json
from dataclasses import asdict
from dataclasses import dataclass
from dataclasses import field
from pathlib import Path
from typing import Literal
from typing import get_args

Kind = Literal["moved", "value_changed", "added", "removed"]
Guard = Literal["fire_rating", "level", "dimension"]
Verdict = Literal["done", "not_done", "look"]
Labelled = Literal["written", "hand"]
Share = tuple[float, float, float, float]

KINDS: tuple[Kind, ...] = get_args(Kind)
GUARDS: tuple[Guard, ...] = get_args(Guard)
VERDICTS: tuple[Verdict, ...] = get_args(Verdict)


@dataclass(frozen=True)
class TrueChange:
    id: str
    page: int
    kind: Kind
    guard: Guard | None
    what: str
    before: Share | None
    after: Share | None
    title_block: bool = False

    def place(self) -> Share:
        boxes = [box for box in (self.before, self.after) if box is not None]
        x0 = min(b[0] for b in boxes)
        y0 = min(b[1] for b in boxes)
        x1 = max(b[0] + b[2] for b in boxes)
        y1 = max(b[1] + b[3] for b in boxes)
        return x0, y0, x1 - x0, y1 - y0


@dataclass(frozen=True)
class AskedMark:
    id: str
    page: int
    box: Share
    text: str
    verdict: Verdict


@dataclass(frozen=True)
class Pair:
    name: str
    source: str
    labelled: Labelled
    pages: int
    null: bool
    what: str
    changes: tuple[TrueChange, ...] = ()
    marks: tuple[AskedMark, ...] = ()
    page_mm: tuple[float, float] = (0.0, 0.0)
    notes: tuple[str, ...] = field(default=())
    redrawn: tuple[int, ...] = ()

    def as_json(self) -> str:
        data = asdict(self)
        if not self.redrawn:
            del data["redrawn"]
        return json.dumps(data, indent=1, ensure_ascii=False) + "\n"

    @classmethod
    def from_json(cls, text: str) -> Pair:
        data = json.loads(text)
        data["changes"] = tuple(TrueChange(**{**c, **_boxes(c, "before", "after")}) for c in data["changes"])
        data["marks"] = tuple(AskedMark(**{**m, "box": tuple(m["box"])}) for m in data["marks"])
        data["page_mm"] = tuple(data["page_mm"])
        data["notes"] = tuple(data.get("notes", ()))
        data["redrawn"] = tuple(data.get("redrawn", ()))
        pair = cls(**data)
        pair.check()
        return pair

    def check(self) -> None:
        if self.null and self.changes:
            raise ValueError(f"{self.name}: a null pair holds no change")
        if self.null and self.redrawn:
            raise ValueError(f"{self.name}: a null pair redraws no page")
        if any(change.page in self.redrawn for change in self.changes):
            raise ValueError(f"{self.name}: a redrawn page lists no change")
        for change in self.changes:
            if change.kind not in KINDS or (change.guard is not None and change.guard not in GUARDS):
                raise ValueError(f"{self.name}/{change.id}: unknown kind or guard")
            if change.before is None and change.after is None:
                raise ValueError(f"{self.name}/{change.id}: a change has a place")
        for mark in self.marks:
            if mark.verdict not in VERDICTS:
                raise ValueError(f"{self.name}/{mark.id}: unknown verdict {mark.verdict}")


def _boxes(data: dict, *keys: str) -> dict:
    return {key: None if data[key] is None else tuple(data[key]) for key in keys}


@dataclass(frozen=True)
class Stored:
    pair: Pair
    folder: Path

    @property
    def older(self) -> bytes:
        return (self.folder / "older.pdf").read_bytes()

    @property
    def newer(self) -> bytes:
        return (self.folder / "newer.pdf").read_bytes()


def load(root: Path) -> list[Stored]:
    return [Stored(Pair.from_json((folder / "truth.json").read_text()), folder) for folder in _folders(root)]


def _folders(root: Path) -> list[Path]:
    return sorted(path.parent for path in root.glob("*/truth.json"))


def write(stored_root: Path, pair: Pair, older: bytes, newer: bytes) -> Stored:
    folder = stored_root / pair.name
    folder.mkdir(parents=True, exist_ok=True)
    (folder / "older.pdf").write_bytes(older)
    (folder / "newer.pdf").write_bytes(newer)
    (folder / "truth.json").write_text(pair.as_json())
    return Stored(pair, folder)
