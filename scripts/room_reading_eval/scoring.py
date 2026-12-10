from __future__ import annotations

import re
import unicodedata
from dataclasses import dataclass
from dataclasses import field
from typing import Any

from shapely.geometry import Polygon

from scripts.room_reading_eval.labels import Outline
from scripts.room_reading_eval.labels import Page
from scripts.room_reading_eval.labels import Points
from scripts.room_reading_eval.labels import TrueRoom

RIGHT_IOU = 0.95
SAME_ROOM_IOU = 0.5


@dataclass(frozen=True)
class Found:
    points: Points  # shares of the page; empty for a room seen but not outlined
    label: str | None = None
    name: str = ""
    value_m2: float | None = None
    low_m2: float | None = None
    high_m2: float | None = None

    @property
    def in_sum(self) -> bool:
        return self.value_m2 is not None

    def to_json(self) -> dict[str, Any]:
        return {
            "points": [list(point) for point in self.points],
            "label": self.label,
            "name": self.name,
            "value_m2": self.value_m2,
            "low_m2": self.low_m2,
            "high_m2": self.high_m2,
        }

    @classmethod
    def from_json(cls, raw: dict[str, Any]) -> Found:
        return cls(
            tuple((float(x), float(y)) for x, y in raw["points"]),
            raw.get("label"),
            raw.get("name") or "",
            raw.get("value_m2"),
            raw.get("low_m2"),
            raw.get("high_m2"),
        )


def fold(text: str | None) -> str:
    text = unicodedata.normalize("NFKD", (text or "").lower().replace("ß", "ss"))
    text = "".join(char for char in text if not unicodedata.combining(char))
    return re.sub(r"\s+", " ", text).strip().rstrip(".")


def tokens(text: str) -> set[str]:
    return {token.rstrip(".") for token in re.split(r"[\s/,;:]+", fold(text)) if token}


def polygon(points: Points, piers: tuple[Points, ...] = ()) -> Polygon:
    shape = Polygon(points, list(piers))
    return shape if shape.is_valid else shape.buffer(0)


def iou(first: Polygon, second: Polygon) -> float:
    if first.is_empty or second.is_empty:
        return 0.0
    union = first.union(second).area
    return first.intersection(second).area / union if union else 0.0


def _best(room: TrueRoom, shape: Polygon) -> tuple[float, int]:
    scores = [iou(polygon(outline.points, outline.piers), shape) for outline in room.outlines]
    best = max(range(len(scores)), key=scores.__getitem__)
    return scores[best], best


@dataclass(frozen=True)
class Verdict:
    room: TrueRoom
    found: Found | None
    iou: float = 0.0
    variant: int = 0

    @property
    def outline(self) -> Outline:
        return self.room.outlines[self.variant]

    @property
    def outline_right(self) -> bool:
        return self.found is not None and self.iou >= RIGHT_IOU

    @property
    def area_right(self) -> bool:
        found = self.found
        if found is None or found.low_m2 is None or found.high_m2 is None:
            return False
        return found.low_m2 <= self.outline.area_m2 <= found.high_m2

    @property
    def label_right(self) -> bool:
        if self.found is None:
            return False
        if self.room.label is None:
            return not fold(self.found.label)
        return fold(self.room.label) in tokens(f"{self.found.label or ''} {self.found.name}")

    @property
    def name_right(self) -> bool:
        if self.found is None:
            return False
        return not self.room.name or fold(self.room.name) in fold(self.found.name)

    @property
    def right(self) -> bool:
        return self.outline_right and self.area_right and self.label_right and self.name_right

    def why(self) -> str:
        if self.found is None:
            return "not found"
        found, reasons = self.found, []
        if not self.outline_right:
            reasons.append(f"outline IoU {self.iou:.2f}")
        if not self.area_right:
            interval = "no area" if found.low_m2 is None else f"{found.low_m2:.2f} to {found.high_m2:.2f}"
            reasons.append(f"true {self.outline.area_m2:.2f} m2, stated {interval}")
        if not self.label_right:
            reasons.append(f"label {found.label!r}")
        if not self.name_right:
            reasons.append(f"name {found.name!r}")
        return "; ".join(reasons)


@dataclass
class PageScore:
    page: Page
    verdicts: list[Verdict] = field(default_factory=list)
    extra: list[Found] = field(default_factory=list)
    refused: str | None = None
    seconds: dict[str, float] = field(default_factory=dict)

    @property
    def required(self) -> list[Verdict]:
        return [verdict for verdict in self.verdicts if verdict.room.required]

    def count(self, attribute: str) -> int:
        return sum(1 for verdict in self.required if getattr(verdict, attribute))

    @property
    def missed(self) -> int:
        return sum(1 for verdict in self.required if verdict.found is None)

    @property
    def non_rooms_in_sum(self) -> int:
        return sum(1 for found in self.extra if found.in_sum)

    @property
    def refused_rightly(self) -> bool:
        return self.page.kind != "rooms" and self.refused == self.page.kind


def score(page: Page, found: list[Found] | None, refused: str | None, seconds: dict[str, float]) -> PageScore:
    result = PageScore(page, refused=refused, seconds=seconds)
    if found is None:
        result.verdicts = [Verdict(room, None) for room in page.rooms]
        return result
    shapes = [polygon(item.points) if len(item.points) >= 3 else Polygon() for item in found]
    pairs = sorted(
        (
            (*_best(room, shape), t, f)
            for t, room in enumerate(page.rooms)
            for f, shape in enumerate(shapes)
            if not shape.is_empty
        ),
        reverse=True,
    )
    taken_room: dict[int, Verdict] = {}
    taken_found: set[int] = set()
    for value, variant, t, f in pairs:
        if value < SAME_ROOM_IOU or t in taken_room or f in taken_found:
            continue
        taken_room[t] = Verdict(page.rooms[t], found[f], value, variant)
        taken_found.add(f)
    result.verdicts = [taken_room.get(t, Verdict(room, None)) for t, room in enumerate(page.rooms)]
    result.extra = [item for f, item in enumerate(found) if f not in taken_found]
    return result


@dataclass
class Totals:
    rooms: int = 0
    right: int = 0
    outline_right: int = 0
    area_right: int = 0
    named_right: int = 0
    missed: int = 0
    non_rooms_in_sum: int = 0
    pages_with_non_rooms: int = 0
    refusals_right: int = 0
    refusals: int = 0

    @property
    def share_right(self) -> float | None:
        return self.right / self.rooms if self.rooms else None


def totals(scores: list[PageScore]) -> Totals:
    out = Totals()
    for page in scores:
        if page.page.kind != "rooms":
            out.refusals += 1
            out.refusals_right += int(page.refused_rightly)
            continue
        out.rooms += len(page.required)
        out.right += page.count("right")
        out.outline_right += page.count("outline_right")
        out.area_right += page.count("area_right")
        out.named_right += sum(1 for v in page.required if v.label_right and v.name_right)
        out.missed += page.missed
        out.non_rooms_in_sum += page.non_rooms_in_sum
        out.pages_with_non_rooms += int(page.non_rooms_in_sum > 0)
    return out
