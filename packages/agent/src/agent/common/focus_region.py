from __future__ import annotations

from typing import Annotated
from typing import Any

from pydantic import Field
from pydantic import model_validator

from agent.common.wire_model import WireModel

MAX_REGION_POINTS = 64
POINTS_FIELD = "user_message.focus_region.points"
FOCUS_REGION_ABOUT = (
    "A place on a page of the conversation's document, drawn as an outline: the turn answers about what "
    "lies within it. Sent only to a server whose hello accepts 'user_message.focus_region'."
)

Share = Annotated[float, Field(ge=0, le=1)]
RegionPoint = Annotated[list[Share], Field(min_length=2, max_length=2)]
Outline = tuple[tuple[float, float], ...]

_BOX_KEYS = ("x", "y", "w", "h")
_EDGE_EPSILON = 1e-6
_ON_ONE_LINE = 1e-12


def _edge(value: float) -> float:
    return min(1.0, round(value, 12))


def _on_one_line(points: list[list[float]]) -> bool:
    origin = points[0]
    far = next((point for point in points if point != origin), None)
    if far is None:
        return True
    dx, dy = far[0] - origin[0], far[1] - origin[1]
    return all(abs(dx * (y - origin[1]) - dy * (x - origin[0])) <= _ON_ONE_LINE for x, y in points)


def box_outline(x: float, y: float, w: float, h: float) -> list[list[float]]:
    if not (0 <= x <= 1 and 0 <= y <= 1 and 0 < w <= 1 and 0 < h <= 1):
        raise ValueError("a box is x and y from 0 to 1 and w and h above 0 up to 1, as shares of the page")
    if x + w > 1 + _EDGE_EPSILON or y + h > 1 + _EDGE_EPSILON:
        raise ValueError("the box reaches past the page: x + w and y + h are at most 1")
    left, top = x, y
    right, bottom = _edge(x + w), _edge(y + h)
    return [[left, top], [right, top], [right, bottom], [left, bottom]]


def _is_number(value: Any) -> bool:
    return isinstance(value, int | float) and not isinstance(value, bool)


class FocusRegion(WireModel):
    page: int = Field(ge=1, description="The page, from 1.")
    points: list[RegionPoint] = Field(
        min_length=3,
        max_length=MAX_REGION_POINTS,
        description=(
            "The outline drawn on the page, as [x, y] shares of the page in drawing order, origin top left: a frame's "
            "four corners, a change's box, or a free shape. Sent only to a server whose hello accepts "
            f"'{POINTS_FIELD}'; an older server reads the outline's box as x, y, w, h."
        ),
    )
    annotation_id: str | None = Field(
        default=None,
        min_length=1,
        max_length=128,
        description="The Anmerkung this outline is the region of, when the question was asked in its thread.",
    )

    @model_validator(mode="before")
    @classmethod
    def _a_box_is_its_corners(cls, data: Any) -> Any:
        if not isinstance(data, dict) or "points" in data or not all(_is_number(data.get(key)) for key in _BOX_KEYS):
            return data
        rest = {key: value for key, value in data.items() if key not in _BOX_KEYS}
        return {**rest, "points": box_outline(*(float(data[key]) for key in _BOX_KEYS))}

    @model_validator(mode="after")
    def _has_an_area(self) -> FocusRegion:
        if _on_one_line(self.points):
            raise ValueError("the region has no area: its points lie on one line")
        return self

    @property
    def outline(self) -> Outline:
        return tuple((point[0], point[1]) for point in self.points)

    @property
    def x(self) -> float:
        return min(point[0] for point in self.points)

    @property
    def y(self) -> float:
        return min(point[1] for point in self.points)

    @property
    def w(self) -> float:
        return max(point[0] for point in self.points) - self.x

    @property
    def h(self) -> float:
        return max(point[1] for point in self.points) - self.y

    @property
    def box(self) -> tuple[float, float, float, float]:
        return (self.x, self.y, self.w, self.h)

    @property
    def is_rectangle(self) -> bool:
        xs = {round(point[0], 6) for point in self.points}
        ys = {round(point[1], 6) for point in self.points}
        return len(self.points) == 4 and len(xs) == 2 and len(ys) == 2
