import math
from collections.abc import Iterable, Sequence
from dataclasses import dataclass
from typing import Any

from cad_connector.archicad_port import ArchicadPort
from cad_connector.wire import CallFailed

AXES = ("x", "y", "z")
LEAST_RADIUS = 10.0
SMALL_ACROSS = 6.0
LEAST_PITCH, PITCH, MOST_PITCH = 15.0, 30.0, 60.0
EDGE = 0.85
SMALLEST_SHARE = 0.5
AROUND_ON_PLAN, SHARE_AROUND = 2.0, 0.1
SAME_PLACE = 0.01
Vector = tuple[float, float, float]
Settings = dict[str, Any]


@dataclass(frozen=True)
class Space:
    low: Vector
    high: Vector

    @classmethod
    def of(cls, boxes: Iterable[dict]) -> "Space":
        found = list(boxes)
        return cls(
            _each(lambda at: min(one[f"{at}Min"] for one in found)),
            _each(lambda at: max(one[f"{at}Max"] for one in found)),
        )

    @property
    def middle(self) -> Vector:
        return tuple((low + high) / 2 for low, high in zip(self.low, self.high, strict=True))

    @property
    def radius(self) -> float:
        return max(LEAST_RADIUS, math.dist(self.low, self.high) / 2)

    def on_plan(self) -> dict[str, float]:
        around = AROUND_ON_PLAN + SHARE_AROUND * max(self.high[at] - self.low[at] for at in (0, 1))
        sides = zip(("x", "y"), self.low, self.high, strict=False)
        return {
            key: value
            for at, low, high in sides
            for key, value in ((f"{at}Min", low - around), (f"{at}Max", high + around))
        }


@dataclass(frozen=True)
class Camera:
    settings: Settings

    @property
    def place(self) -> Vector:
        return _vector(self.settings["cameraPosition"])

    @property
    def target(self) -> Vector:
        return _vector(self.settings["targetPosition"])

    @property
    def half_cone(self) -> float:
        return math.radians(self.settings["viewCone"]) / 2

    @property
    def pitch(self) -> float:
        across = math.dist(self.place[:2], self.target[:2])
        return math.degrees(math.atan2(self.place[2] - self.target[2], across))

    def is_at(self, other: "Camera") -> bool:
        return math.dist(self.place, other.place) < SAME_PLACE and math.dist(self.target, other.target) < SAME_PLACE

    def has_in_view(self, space: Space) -> bool:
        away = math.dist(self.place, space.middle)
        if away <= space.radius or self.place[2] < space.low[2]:
            return False
        towards = [middle - place for middle, place in zip(space.middle, self.place, strict=True)]
        ahead = [target - place for target, place in zip(self.target, self.place, strict=True)]
        cosine = sum(one * other for one, other in zip(towards, ahead, strict=True)) / (
            away * math.hypot(*ahead) or 1.0
        )
        beside = math.acos(max(-1.0, min(1.0, cosine)))
        half = math.asin(space.radius / away)
        return beside + half * EDGE <= self.half_cone and half >= self.half_cone * SMALLEST_SHARE

    def framing(self, space: Space) -> "Camera":
        """From the side the person looks from, a little from above, so that they recognise their building."""
        away = space.radius / math.sin(self.half_cone)
        pitch = math.radians(self.pitch if LEAST_PITCH <= self.pitch <= MOST_PITCH else PITCH)
        turn, across = math.radians(self.settings["azimuth"]), away * math.cos(pitch)
        x, y, z = space.middle
        place = (x + across * math.cos(turn), y + across * math.sin(turn), z + away * math.sin(pitch))
        moved = {"cameraPosition": _point(place), "targetPosition": _point(space.middle), "distance": across}
        return Camera({**self.settings, **moved, "rollAngle": 0})


@dataclass
class PersonsCamera:
    """Where the person looked from before something was shown to them, for as long as they do not move themselves."""

    before: Camera | None = None
    ours: Camera | None = None

    async def frame(self, archicad: ArchicadPort, guids: Sequence[str]) -> None:
        space, now = await _solid_space(archicad, guids), await _camera(archicad)
        if space is None or now is None or now.has_in_view(space):
            return
        if self.before is None or self.ours is None or not now.is_at(self.ours):
            self.before = now
        self.ours = now.framing(space)
        await _look(archicad, self.ours)

    async def give_back(self, archicad: ArchicadPort) -> None:
        before, ours = self.before, self.ours
        self.before = self.ours = None
        if before is None or ours is None:
            return
        now = await _camera(archicad)
        if now is not None and now.is_at(ours):
            await _look(archicad, before)


async def frame_on_plan(archicad: ArchicadPort, guids: Sequence[str]) -> bool:
    space = await _flat_space(archicad, guids)
    return space is not None and (await archicad.call("navigator_set_zoom", {"zoomBox": space.on_plan()}))["success"]


async def are_in_one_spot(archicad: ArchicadPort, guids: Sequence[str]) -> bool:
    """One door inside a building is lost behind its walls in 3D, however near the camera goes."""
    space = await _flat_space(archicad, guids)
    return space is not None and math.dist(space.low, space.high) <= SMALL_ACROSS


async def _flat_space(archicad: ArchicadPort, guids: Sequence[str]) -> Space | None:
    answer = await archicad.call("elements_get2_d_bounding_boxes", _asked(guids))
    found = [one["boundingBox2D"] for one in answer["boundingBoxes2D"] if "boundingBox2D" in one]
    return Space.of(one | {"zMin": 0.0, "zMax": 0.0} for one in found) if found else None


async def cuts_away(archicad: ArchicadPort) -> bool:
    return (await archicad.call("app_get3_d_cutaway_status"))["cutawayEnabled"]


async def _solid_space(archicad: ArchicadPort, guids: Sequence[str]) -> Space | None:
    answer = await archicad.call("elements_get3_d_bounding_boxes", _asked(guids))
    boxes = [one["boundingBox3D"] for one in answer["boundingBoxes3D"] if "boundingBox3D" in one]
    return Space.of(boxes) if boxes else None


async def _camera(archicad: ArchicadPort) -> Camera | None:
    settings = await archicad.call("navigator_get3_d_projection_settings")
    return Camera(settings["perspective"]) if settings.get("isPersp") else None


async def _look(archicad: ArchicadPort, camera: Camera) -> None:
    settings = {key: value for key, value in camera.settings.items() if key != "sun"}
    result = await archicad.call("navigator_set3_d_projection_settings", {"perspective": settings})
    if not result["success"]:
        raise CallFailed("archicad", result["error"]["message"])
    await archicad.call("project_rebuild_view", {})


def _asked(guids: Sequence[str]) -> dict:
    return {"elements": [{"elementId": {"guid": one}} for one in guids]}


def _each(value: Any) -> Vector:
    return tuple(value(at) for at in AXES)


def _vector(point: dict[str, float]) -> Vector:
    return _each(point.__getitem__)


def _point(vector: Vector) -> dict[str, float]:
    return dict(zip(AXES, vector, strict=True))
