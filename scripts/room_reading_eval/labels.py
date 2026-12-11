from __future__ import annotations

from dataclasses import dataclass
from pathlib import Path
from typing import Any

import yaml

REPO_ROOT = Path(__file__).resolve().parents[2]
LABELS = REPO_ROOT / "tests" / "fixtures" / "room_reading" / "rooms.yaml"
KINDS = ("rooms", "too_dense", "scan")

Points = tuple[tuple[float, float], ...]


class LabelError(ValueError): ...


@dataclass(frozen=True)
class Outline:
    points: Points
    area_m2: float
    piers: tuple[Points, ...] = ()


@dataclass(frozen=True)
class TrueRoom:
    label: str | None
    name: str
    outlines: tuple[Outline, ...]  # the room as labelled first, then readings a person would accept as well
    required: bool = True
    note: str = ""

    @property
    def area_m2(self) -> float:
        return self.outlines[0].area_m2


@dataclass(frozen=True)
class Page:
    doc: str
    page: int
    about: str
    kind: str
    scale: float | None
    rooms: tuple[TrueRoom, ...] = ()

    @property
    def key(self) -> tuple[str, int]:
        return self.doc, self.page

    @property
    def required(self) -> tuple[TrueRoom, ...]:
        return tuple(room for room in self.rooms if room.required)


def _points(raw: Any, where: str) -> Points:
    points = tuple((float(x), float(y)) for x, y in raw)
    if len(points) < 3 or not all(0.0 <= value <= 1.0 for point in points for value in point):
        raise LabelError(f"{where}: an outline needs three or more points, each a share of the page")
    return points


def _outline(raw: dict, where: str) -> Outline:
    piers = tuple(_points(pier, f"{where} pier") for pier in raw.get("piers") or ())
    return Outline(_points(raw["outline"], where), float(raw["area_m2"]), piers)


def _room(raw: dict, where: str) -> TrueRoom:
    label = raw.get("label")
    alternatives = tuple(_outline(other, f"{where} alternative") for other in raw.get("alternatives") or ())
    return TrueRoom(
        None if label is None else str(label),
        str(raw.get("name") or ""),
        (_outline(raw, where), *alternatives),
        bool(raw.get("required", True)),
        str(raw.get("note") or ""),
    )


def _page(raw: dict) -> Page:
    where = f"{raw['doc']} page {raw['page']}"
    kind = raw["kind"]
    if kind not in KINDS:
        raise LabelError(f"{where}: kind {kind!r} is none of {KINDS}")
    rooms = tuple(_room(room, f"{where} room {number}") for number, room in enumerate(raw.get("rooms") or (), 1))
    if kind == "rooms" and not (rooms and raw.get("scale")):
        raise LabelError(f"{where}: a page of rooms needs its rooms and its true scale")
    scale = raw.get("scale")
    return Page(str(raw["doc"]), int(raw["page"]), str(raw.get("about") or ""), kind, scale and float(scale), rooms)


def load(path: Path = LABELS) -> list[Page]:
    pages = [_page(raw) for raw in yaml.safe_load(path.read_text(encoding="utf-8"))["pages"]]
    if len({page.key for page in pages}) != len(pages):
        raise LabelError("a page is labelled twice")
    return pages
