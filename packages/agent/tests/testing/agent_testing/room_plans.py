from __future__ import annotations

import random
from dataclasses import dataclass
from dataclasses import field

from knowledge_layer_testing.drawing_sheets import PAPER_M_PER_PT
from knowledge_layer_testing.drawing_sheets import label
from knowledge_layer_testing.sheet_fixtures import A1_LANDSCAPE
from knowledge_layer_testing.sheet_fixtures import SheetPage
from knowledge_layer_testing.sheet_fixtures import dimension

from agent.drawings.sheet_scale import Calibration

Rect = tuple[float, float, float, float]
WALL_PT = 0.5
FRAME_PT = 0.7
TITLE_PT = 0.35
DETAIL_PT = 0.25
DIMENSION_PT = 0.18
EXTERIOR: tuple[Rect, ...] = ((0, 0, 14, 0.3), (0, 8.7, 14, 9), (0, 0, 0.3, 9), (13.7, 0, 14, 9))
PARTITIONS: tuple[tuple[Rect, tuple[tuple[float, float], ...]], ...] = (
    ((0.3, 3.6, 13.7, 3.72), ((1.5, 2.4), (5.5, 6.4), (8.8, 9.7), (11.5, 12.5))),
    ((0.3, 5.0, 13.7, 5.12), ((2.0, 2.9), (7.0, 7.9), (12.0, 12.9))),
    ((4.5, 0.3, 4.62, 3.6), ()),
    ((8.0, 0.3, 8.12, 3.6), ()),
    ((10.5, 0.3, 10.62, 3.6), ()),
    ((6.0, 5.12, 6.12, 8.7), ()),
    ((10.0, 5.12, 10.12, 8.7), ()),
    ((11.12, 5.12, 11.24, 8.7), ()),
)


@dataclass(frozen=True)
class TrueRoom:
    name: str
    rect: Rect
    stamp: tuple[str, ...]
    is_room: bool = True

    @property
    def area(self) -> float:
        x0, y0, x1, y1 = self.rect
        return (x1 - x0) * (y1 - y0)


ROOMS: tuple[TrueRoom, ...] = (
    TrueRoom("living", (0.3, 0.3, 4.5, 3.6), ("0.01", "Living", "13,86 m2")),
    TrueRoom("bedroom", (4.62, 0.3, 8.0, 3.6), ("0.02", "Bedroom", "11,15 m2")),
    TrueRoom("bath", (8.12, 0.3, 10.5, 3.6), ("0.03", "Bath", "7,85 m2")),
    TrueRoom("stair", (10.62, 0.3, 13.7, 3.6), (), is_room=False),
    TrueRoom("corridor", (0.3, 3.72, 13.7, 5.0), ()),
    TrueRoom("kitchen", (0.3, 5.12, 6.0, 8.7), ("1.01", "Kitchen", "20,00 m2")),
    TrueRoom("office", (6.12, 5.12, 10.0, 8.7), ()),
    TrueRoom("duct", (10.12, 5.12, 11.12, 8.7), (), is_room=False),
    TrueRoom("storage", (11.24, 5.12, 13.7, 8.7), ("1.03", "Storage", "8,81 m2")),
)


@dataclass
class RoomPlan:
    columns: int = 1
    rows: int = 1
    scale: int = 100
    frame: bool = True
    noise: int = 0
    seed: int = 20261202
    page: SheetPage = field(init=False)

    def __post_init__(self) -> None:
        self.page = SheetPage(media_box=(0.0, 0.0, *A1_LANDSCAPE))
        if self.frame:
            self._frame()
        for column in range(self.columns):
            for row in range(self.rows):
                self._unit(column * 16.0, row * 11.0)
        self._noise()

    @property
    def metres_per_point(self) -> float:
        return self.scale * PAPER_M_PER_PT

    def at(self, x_m: float, y_m: float) -> tuple[float, float]:
        return 140 + x_m / self.metres_per_point, A1_LANDSCAPE[1] - 160 - y_m / self.metres_per_point

    def share(self, x_m: float, y_m: float) -> tuple[float, float]:
        return self.page.shown_share(*self.at(x_m, y_m))

    def calibrations(self) -> list[Calibration]:
        return [Calibration((0.0, 0.0, *A1_LANDSCAPE), self.metres_per_point, 600.0, "a person's calibration")]

    def truths(self) -> list[tuple[TrueRoom, tuple[float, float]]]:
        return [
            (room, (column * 16.0, row * 11.0))
            for column in range(self.columns)
            for row in range(self.rows)
            for room in ROOMS
        ]

    def _rect(self, rect: Rect, offset: tuple[float, float]) -> None:
        x0, y0, x1, y1 = rect
        corners = [(x0, y0), (x1, y0), (x1, y1), (x0, y1)]
        self.page.polyline([self.at(x + offset[0], y + offset[1]) for x, y in corners], close=True)

    def _line(self, x0: float, y0: float, x1: float, y1: float, offset: tuple[float, float]) -> None:
        self.page.line(*self.at(x0 + offset[0], y0 + offset[1]), *self.at(x1 + offset[0], y1 + offset[1]))

    def _walls(self, offset: tuple[float, float]) -> None:
        self.page.style(width=WALL_PT)
        for rect in EXTERIOR:
            self._rect(rect, offset)
        for (x0, y0, x1, y1), gaps in PARTITIONS:
            stations = [x0, *(edge for gap in gaps for edge in gap), x1]
            for start, end in zip(stations[::2], stations[1::2], strict=True):
                self._rect((start, y0, end, y1), offset)

    def _doors(self, offset: tuple[float, float]) -> None:
        self.page.style(width=DETAIL_PT)
        for (_, y0, _, _), gaps in PARTITIONS[:2]:
            for start, end in gaps:
                self._line(start, y0, start, y0 - (end - start), offset)

    def _furnish(self, offset: tuple[float, float]) -> None:
        self.page.style(width=DETAIL_PT)
        self._rect((5.0, 0.8, 6.6, 2.8), offset)
        self._rect((1.5, 6.2, 3.5, 7.4), offset)
        self._line(0.3, 8.1, 3.0, 8.1, offset)
        self._line(3.0, 8.1, 3.0, 8.7, offset)
        for step in range(1, 8):
            self._line(8.12 + 0.3 * step, 0.3, 8.12 + 0.3 * step, 3.6, offset)
        for step in range(1, 12):
            self._line(10.62, 0.3 + 0.275 * step, 13.7, 0.3 + 0.275 * step, offset)
        self._line(10.12, 5.12, 11.12, 8.7, offset)
        self._line(10.12, 8.7, 11.12, 5.12, offset)

    def _stamps(self, offset: tuple[float, float]) -> None:
        for room in ROOMS:
            x0, y0, x1, _ = room.rect
            for line_number, text in enumerate(room.stamp):
                x, y = self.at((x0 + x1) / 2 - 0.6 + offset[0], y0 + 0.8 + 0.45 * line_number + offset[1])
                self.page.text(x, y, text, size=9)

    def _dimensions(self, offset: tuple[float, float]) -> None:
        self.page.style(width=DIMENSION_PT)
        stations = [0.0, 4.5, 8.0, 10.5, 14.0]
        for station in stations:
            self._line(station, 9.0, station, 10.2, offset)
        for start, end in zip(stations, stations[1:], strict=False):
            a = self.at(start + offset[0], 10.0 + offset[1])
            b = self.at(end + offset[0], 10.0 + offset[1])
            dimension(self.page, a, b, label(end - start))

    def _unit(self, x_m: float, y_m: float) -> None:
        offset = (x_m, y_m)
        self._walls(offset)
        self._doors(offset)
        self._furnish(offset)
        self._stamps(offset)
        self._dimensions(offset)

    def _frame(self) -> None:
        width, height = A1_LANDSCAPE
        self.page.style(width=FRAME_PT)
        self.page.rect(20, 20, width - 40, height - 40)
        self.page.style(width=TITLE_PT)
        self.page.rect(width - 20 - 520, 20, 520, 160)
        for y in (60, 100, 140):
            self.page.line(width - 540, y, width - 20, y)
        self.page.line(width - 280, 20, width - 280, 180)
        for y, text in ((150, "Project: Sample house"), (110, "Ground floor plan"), (70, f"Scale 1:{self.scale}")):
            self.page.text(width - 530, y, text, size=12)
        self.page.text(width - 270, 30, "Date: 2026-12-02", size=10)

    def _noise(self) -> None:
        rng = random.Random(self.seed)
        self.page.style(width=DETAIL_PT)
        places = self.truths()
        for _ in range(self.noise):
            room, (ox, oy) = rng.choice(places)
            x0, y0, x1, y1 = room.rect
            x, y = rng.uniform(x0 + 0.2, x1 - 0.5), rng.uniform(y0 + 0.2, y1 - 0.5)
            length = rng.uniform(0.05, 0.3)
            if rng.random() < 0.5:
                self._line(x, y, x + length, y, (ox, oy))
            else:
                self._line(x, y, x, y + length, (ox, oy))
