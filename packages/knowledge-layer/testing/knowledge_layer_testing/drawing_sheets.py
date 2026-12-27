from __future__ import annotations

import math
from dataclasses import dataclass
from dataclasses import field

from knowledge_layer_testing.sheet_fixtures import A1_LANDSCAPE
from knowledge_layer_testing.sheet_fixtures import SheetPage
from knowledge_layer_testing.sheet_fixtures import dimension

PAPER_M_PER_PT = 0.0254 / 72


def label(metres: float) -> str:
    half_cm = round(metres * 200)
    whole_cm, half = divmod(half_cm, 2)
    raised = "^5" if half else ""
    if metres >= 1:
        return f"{whole_cm // 100},{whole_cm % 100:02d}{raised}"
    return f"{whole_cm}{raised}"


@dataclass
class FloorSheet:
    scale: int = 100
    rotate: int = 0
    cropped: bool = False
    stored_region: bool = True
    stored_unit: str = ""
    stored_factor: float = 1.0
    scale_note: bool = True
    replot: float = 1.0
    hatching: bool = False
    view_angle: float = 0.0
    origin: tuple[float, float] = (420.0, 520.0)
    page: SheetPage = field(init=False)
    dimensions: list[tuple[float, str]] = field(default_factory=list, init=False)

    CORRIDOR = (3.0, 4.2)
    WIDTH_M = 10.0
    LINING_M = 0.1
    DEPTH_M = 6.0

    def __post_init__(self) -> None:
        boxes = {"media_box": (0.0, 0.0, *A1_LANDSCAPE)}
        if self.cropped:
            boxes = {
                "media_box": (-40.0, -30.0, A1_LANDSCAPE[0] + 60, A1_LANDSCAPE[1] + 50),
                "crop_box": (0.0, 0.0, *A1_LANDSCAPE),
            }
        self.page = SheetPage(rotate=self.rotate, **boxes)
        self._draw()

    @property
    def true_metres_per_point(self) -> float:
        return self.scale * PAPER_M_PER_PT / self.replot

    def at(self, x_m: float, y_m: float) -> tuple[float, float]:
        points = self.replot / (self.scale * PAPER_M_PER_PT)
        cos, sin = math.cos(math.radians(self.view_angle)), math.sin(math.radians(self.view_angle))
        x, y = x_m * points, y_m * points
        return self.origin[0] + x * cos - y * sin, self.origin[1] + x * sin + y * cos

    def share(self, x_m: float, y_m: float) -> tuple[float, float]:
        return self.page.shown_share(*self.at(x_m, y_m))

    def _wall(self, x0: float, y0: float, x1: float, y1: float) -> None:
        self.page.line(*self.at(x0, y0), *self.at(x1, y1))

    def _dimension(self, start: tuple[float, float], end: tuple[float, float], offset: tuple[float, float]) -> None:
        metres = math.dist(start, end)
        text = label(metres)
        a = self.at(start[0] + offset[0], start[1] + offset[1])
        b = self.at(end[0] + offset[0], end[1] + offset[1])
        body, _, raised = text.partition("^")
        self.page.style(width=0.18)
        self.page.line(*self.at(*start), *a)
        self.page.line(*self.at(*end), *b)
        dimension(self.page, a, b, body, raised=raised)
        self.dimensions.append((metres, text.replace("^5", "⁵")))

    def _chain(self, stations: list[float], along: str, offset: float) -> None:
        for first, second in zip(stations, stations[1:], strict=False):
            if along == "x":
                self._dimension((first, 0.0), (second, 0.0), (0.0, -offset))
            else:
                self._dimension((0.0, second), (0.0, first), (-offset, 0.0))

    def _draw(self) -> None:
        low, high = self.CORRIDOR
        page = self.page
        page.style(width=0.5)
        page.polyline(
            [self.at(0, 0), self.at(self.WIDTH_M, 0), self.at(self.WIDTH_M, self.DEPTH_M), self.at(0, self.DEPTH_M)],
            close=True,
        )
        self._wall(0, low, self.WIDTH_M, low)
        self._wall(0, high, self.WIDTH_M, high)
        self._wall(4.0, 0, 4.0, low)
        self._wall(4.5, 0, 4.5, low)
        self._wall(self.WIDTH_M - self.LINING_M, 0, self.WIDTH_M - self.LINING_M, low)
        self._chain([0.0, 4.0, 4.5, self.WIDTH_M], "x", 0.9)
        self._chain([0.0, 7.385, self.WIDTH_M], "x", 1.8)
        self._chain([0.0, low, high, self.DEPTH_M], "y", 0.9)
        page.style(width=0.25)
        page.curve(self.at(1.0, low), self.at(1.0, low - 0.5), self.at(1.4, low - 0.9), self.at(1.9, low - 0.9))
        page.rect(*self.at(6.0, 0.8), 40 * self.replot, 25 * self.replot)
        page.text(*self.at(1.2, 1.6), "Wohnen", size=9)
        page.text(*self.at(1.2, 1.2), "12,00 m2", size=9)
        page.text(*self.at(6.0, 2.2), "Zimmer", size=9)
        page.text(*self.at(6.0, 1.8), "16,50 m2", size=9)
        page.text(*self.at(8.5, 5.0), "+3,25", size=7)
        page.text(*self.at(2.0, 5.0), "90/210", size=7)
        if self.hatching:
            self._hatch()
        if self.scale_note:
            page.text(1900, 120, f"M 1:{self.scale}", size=14)
        if self.stored_region:
            self._store_region()

    def _hatch(self) -> None:
        self.page.style(width=0.1)
        step_m = 3.0 * self.true_metres_per_point
        count = int((self.WIDTH_M + self.DEPTH_M) / step_m)
        for index in range(1, count):
            reach = index * step_m
            start = (min(reach, self.WIDTH_M), max(0.0, reach - self.WIDTH_M))
            end = (max(0.0, reach - self.DEPTH_M), min(reach, self.DEPTH_M))
            self._wall(*start, *end)

    def _store_region(self) -> None:
        corners = [
            self.at(-3.0, -3.0),
            self.at(self.WIDTH_M + 2.0, -3.0),
            self.at(self.WIDTH_M + 2.0, self.DEPTH_M + 2.0),
            self.at(-3.0, self.DEPTH_M + 2.0),
        ]
        xs, ys = [corner[0] for corner in corners], [corner[1] for corner in corners]
        unit_metres = {"": 1.0, "m": 1.0, "cm": 0.01, "mm": 0.001}.get(self.stored_unit, 1.0)
        self.page.viewport(
            (min(xs), min(ys), max(xs), max(ys)),
            units_per_point=self.scale * PAPER_M_PER_PT * self.stored_factor / unit_metres,
            unit=self.stored_unit,
            ratio=f"1:{self.scale}",
            name="Floor",
        )


Span = tuple[float, float]
Rect = tuple[float, float, float, float]

POCHE = (0.92, 0.78, 0.78)
CONCRETE = (0.45, 0.75, 0.9)
AXIS_GREY = (0.75, 0.75, 0.75)
WHITE = (1, 1, 1)
THIN_PT = 0.18
WALL_PT = 0.5

LEGEND = (
    ("Gang", "Hallway"),
    ("Büro", "Office"),
    ("Zimmer", "Room"),
    ("Küche", "Kitchen"),
    ("WC Damen", "Women's Restroom"),
    ("Duschen", "Showers"),
    ("Besprechungsraum", "Conference Room"),
    ("WC Herren", "Men's Restroom"),
    ("Lager", "Storage"),
    ("Aufenthaltsraum", "Lounge"),
    ("Heizung", "Heating System"),
    ("Bad", "Bathroom"),
    ("Wäschelager", "Linen Storage"),
    ("Waschküche", "Laundry Room"),
)

MATERIALS = ((POCHE, ("Ziegelmauerwerk", "brick masonry")), (CONCRETE, ("Stahlbeton", "reinforced concrete")))

WC_OUTLINE = (
    ((0.0, -0.225), (0.2, -0.225), (0.2, 0.225), (0.0, 0.225), (0.0, -0.225)),
    ((0.2, -0.18), (0.45, -0.18), (0.6, -0.1), (0.62, 0.0), (0.6, 0.1), (0.45, 0.18), (0.2, 0.18)),
)


@dataclass(frozen=True)
class Room:
    label: str
    box: Rect

    @property
    def area_m2(self) -> float:
        x0, y0, x1, y1 = self.box
        return (x1 - x0) * (y1 - y0)

    @property
    def centre(self) -> tuple[float, float]:
        x0, y0, x1, y1 = self.box
        return (x0 + x1) / 2, (y0 + y1) / 2


def _pieces(span: Span, gaps: list[Span]) -> list[Span]:
    pieces, start = [], span[0]
    for low, high in sorted(gaps):
        pieces.append((start, low))
        start = high
    pieces.append((start, span[1]))
    return [(low, high) for low, high in pieces if high > low]


def legend_name(label: str) -> str:
    return " / ".join(LEGEND[int(label) - 1])


@dataclass
class NumberedPlan:
    closed: bool = True
    scale: int = 100
    origin: tuple[float, float] = (120.0, 150.0)
    page: SheetPage = field(init=False)

    LENGTH_M = 24.0
    DEPTH_M = 12.0
    OUTER_M = 0.4
    NORTH = (7.4, 11.6)
    SOUTH = (0.4, 4.6)
    CORRIDOR = (4.8, 7.2)
    DOOR_M = 0.9
    WINDOW_M = 1.0
    AXIS_X = 11.0
    NORTH_ROOMS = (
        ("5", 0.4, 3.4),
        ("3", 3.55, 7.0),
        ("3", 7.15, 10.6),
        ("4", 10.75, 14.2),
        ("9", 14.35, 17.8),
        ("13", 17.95, 20.6),
        ("8", 20.75, 23.6),
    )
    SOUTH_ROOMS = (
        ("6", 0.4, 3.4),
        ("11", 3.55, 6.0),
        ("7", 6.15, 10.6),
        ("2", 10.75, 14.2),
        ("12", 14.35, 17.0),
        ("14", 17.15, 20.6),
        ("10", 20.75, 23.6),
    )
    OPEN_PARTITION = (14.2, 14.35)
    POCKET = (20.6, 20.75, 1.2)
    COLUMNS = ((7.075, 7.2), (14.275, 7.2), (10.675, 4.6))
    WC_ROWS = ((0.4, 1.0, (10.9, 9.9, 8.9)), (23.6, -1.0, (10.9, 9.9, 8.9)))
    PARAPET_AT = (4.9, 11.2)

    def __post_init__(self) -> None:
        self.page = SheetPage()
        self._draw()

    @property
    def metres_per_point(self) -> float:
        return self.scale * PAPER_M_PER_PT

    def at(self, x_m: float, y_m: float) -> tuple[float, float]:
        return self.origin[0] + x_m / self.metres_per_point, self.origin[1] + y_m / self.metres_per_point

    def share(self, x_m: float, y_m: float) -> tuple[float, float]:
        return self.page.shown_share(*self.at(x_m, y_m))

    def share_box(self, x0: float, y0: float, x1: float, y1: float) -> list[float]:
        left, top = self.share(x0, y1)
        right, bottom = self.share(x1, y0)
        return [left, top, right - left, bottom - top]

    @property
    def rooms(self) -> list[Room]:
        north = [Room(label, (x0, self.NORTH[0], x1, self.NORTH[1])) for label, x0, x1 in self.NORTH_ROOMS]
        south = [Room(label, (x0, self.SOUTH[0], x1, self.SOUTH[1])) for label, x0, x1 in self.SOUTH_ROOMS]
        corridor = Room("1", (self.OUTER_M, self.CORRIDOR[0], self.LENGTH_M - self.OUTER_M, self.CORRIDOR[1]))
        return [*north, corridor, *south]

    @property
    def wc_places(self) -> list[tuple[float, float]]:
        return [self.share(face + side * 0.35, y) for face, side, rows in self.WC_ROWS for y in rows]

    def _draw(self) -> None:
        self._outer_walls()
        self._corridor_walls()
        self._partitions()
        self._columns()
        self._doors()
        self._wcs()
        self.page.fill(self._corners((9.0, 5.3, 15.0, 6.7)), rgb=WHITE)
        self.page.style(width=THIN_PT, dash=(6, 3), rgb=AXIS_GREY)
        self.page.line(*self.at(self.AXIS_X, -1.5), *self.at(self.AXIS_X, self.DEPTH_M + 1.5))
        self._texts()
        self._legend()

    def _corners(self, rect: Rect) -> list[tuple[float, float]]:
        x0, y0, x1, y1 = rect
        return [self.at(x0, y0), self.at(x1, y0), self.at(x1, y1), self.at(x0, y1)]

    def _poche(self, rect: Rect, *, rgb: tuple = POCHE, hatch: bool = False) -> None:
        self.page.fill(self._corners(rect), rgb=rgb)
        self.page.style(width=WALL_PT)
        self.page.polyline(self._corners(rect), close=True)
        if hatch:
            self._hatch(rect)

    def _hatch(self, rect: Rect, step: float = 0.2) -> None:
        x0, y0, x1, y1 = rect
        self.page.style(width=THIN_PT)
        for number in range(math.floor((x0 - y1) / step), math.ceil((x1 - y0) / step) + 1):
            offset = number * step
            low, high = max(y0, x0 - offset), min(y1, x1 - offset)
            if high - low > 0.01:
                self.page.line(*self.at(low + offset, low), *self.at(high + offset, high))

    def _windows(self, rooms: tuple, wall: Span) -> list[Span]:
        gaps = []
        for _, x0, x1 in rooms:
            middle = (x0 + x1) / 2
            gaps.append((middle - self.WINDOW_M / 2, middle + self.WINDOW_M / 2))
        centre = (wall[0] + wall[1]) / 2
        self.page.style(width=THIN_PT)
        for low, high in gaps:
            self.page.polyline(self._corners((low, centre - 0.05, high, centre + 0.05)), close=True)
        return gaps

    def _outer_walls(self) -> None:
        top, outer = (self.DEPTH_M - self.OUTER_M, self.DEPTH_M), self.OUTER_M
        for rooms, wall in ((self.NORTH_ROOMS, top), (self.SOUTH_ROOMS, (0.0, outer))):
            for low, high in _pieces((0.0, self.LENGTH_M), self._windows(rooms, wall)):
                self._poche((low, wall[0], high, wall[1]), hatch=True)
        self._poche((0.0, outer, outer, self.DEPTH_M - outer), hatch=True)
        self._poche((self.LENGTH_M - outer, outer, self.LENGTH_M, self.DEPTH_M - outer), hatch=True)

    def _door_gaps(self, rooms: tuple) -> list[Span]:
        return [(x0 + 0.3, x0 + 0.3 + self.DOOR_M) for _, x0, _ in rooms]

    def _corridor_walls(self) -> None:
        inside = (self.OUTER_M, self.LENGTH_M - self.OUTER_M)
        walls = (
            (self.NORTH_ROOMS, (self.CORRIDOR[1], self.NORTH[0])),
            (self.SOUTH_ROOMS, (self.SOUTH[1], self.CORRIDOR[0])),
        )
        for rooms, (bottom, top) in walls:
            for low, high in _pieces(inside, self._door_gaps(rooms)):
                self._poche((low, bottom, high, top))

    def _partitions(self) -> None:
        for rooms, (low, high) in ((self.NORTH_ROOMS, self.NORTH), (self.SOUTH_ROOMS, self.SOUTH)):
            for (_, _, x0), (_, x1, _) in zip(rooms, rooms[1:], strict=False):
                if rooms is self.SOUTH_ROOMS and (x0, x1) == self.OPEN_PARTITION and not self.closed:
                    self._poche((x0, low + 2.2, x1, high))
                elif rooms is self.NORTH_ROOMS and x0 == self.POCKET[0]:
                    self._pocket(low, high)
                else:
                    self._poche((x0, low, x1, high))

    def _pocket(self, low: float, high: float) -> None:
        x0, x1, deep = self.POCKET
        top = low + deep
        self._poche((x0, low, x0 + 0.05, top))
        self._poche((x1 - 0.05, low, x1, top))
        self._poche((x0, top, x1, high))

    def _columns(self) -> None:
        for x, y in self.COLUMNS:
            self._poche((x - 0.1, y, x + 0.1, y + 0.2), rgb=CONCRETE)

    def _doors(self) -> None:
        self.page.style(width=THIN_PT)
        for rooms, face, side in ((self.NORTH_ROOMS, self.NORTH[0], 1.0), (self.SOUTH_ROOMS, self.SOUTH[1], -1.0)):
            for hinge, free in self._door_gaps(rooms):
                reach, bend = side * self.DOOR_M, side * self.DOOR_M * 0.5523
                self.page.line(*self.at(hinge, face), *self.at(hinge, face + reach))
                self.page.curve(
                    self.at(hinge, face + reach),
                    self.at(hinge + self.DOOR_M * 0.5523, face + reach),
                    self.at(free, face + bend),
                    self.at(free, face),
                )

    def _wcs(self) -> None:
        self.page.style(width=THIN_PT)
        for face, side, rows in self.WC_ROWS:
            for y in rows:
                for outline in WC_OUTLINE:
                    self.page.polyline([self.at(face + side * (0.05 + u), y + v) for u, v in outline])

    def _texts(self) -> None:
        for room in self.rooms:
            self.page.text(*self.at(*room.centre), room.label, size=9)
        self.page.text(*self.at(*self.PARAPET_AT), "90", size=7)
        self.page.text(*self.at(0.0, self.DEPTH_M + 9.0), "ERDGESCHOSS / GROUND FLOOR", size=16)

    def _legend(self) -> None:
        half = len(LEGEND) // 2
        for column, x in ((0, 560.0), (1, 820.0)):
            for row in range(half):
                first, second = LEGEND[row][column], LEGEND[row + half][column]
                line = f"{row + 1}. {first}  {row + half + 1}. {second}"
                self.page.text(x, 790.0 - 11.0 * row, line, size=8)
            for row, (swatch, name) in enumerate(MATERIALS):
                top = 700.0 - 12.0 * row
                self.page.fill([(x, top), (x + 8, top), (x + 8, top + 8), (x, top + 8)], rgb=swatch)
                self.page.text(x + 12, top, name[column], size=8)
