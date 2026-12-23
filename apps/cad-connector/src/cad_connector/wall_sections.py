from collections.abc import Mapping, Sequence
from typing import Any

from cad_connector.composite_builds import CompositeBuild, Layer
from cad_connector.element_details import is_number, outer_face_of, same

Leaves = Mapping[str, Any]


def section_of(leaves: Leaves) -> dict[str, float]:
    """How thick an element is and, for a wall, how far its faces lie from its reference line."""
    return _section(_thickness(leaves), outer_face_of(leaves))


def section_after(before: Leaves, after: Leaves, builds: Mapping[str, CompositeBuild]) -> dict[str, float]:
    """The section a change leads to. The faces are left out unless the same rule gives the ones the wall has now."""
    old, new = _build(before, builds), _build(after, builds)
    if after.get("structureType") == "Composite" and new is None:
        return {}
    if after.get("structureType") == "Profile" and not same(before.get("profileId"), after.get("profileId")):
        return {}
    thickness = new.thickness if new else _thickness(after)
    outside, place = outer_face_of(before), after.get("referenceLineLocation")
    if outside is None or not is_number(thickness) or not same(before.get("offset"), 0.0):
        return _section(thickness, None)
    known = _outside(before.get("referenceLineLocation"), old, _thickness(before))
    expected = _outside(place, new, thickness)
    trusted = known is not None and same(known, outside) and same(before.get("offset"), after.get("offset"))
    return _section(thickness, expected if trusted else None)


def faces_of_new(given: Leaves, builds: Mapping[str, CompositeBuild]) -> dict[str, float]:
    build = _build({"structureType": "Composite", **given}, builds)
    thickness = build.thickness if build else _thickness(given)
    outside = _outside(given.get("referenceLineLocation", "Outside"), build, thickness)
    if outside is None or not same(given.get("offset", 0.0), 0.0):
        return {}
    return {"begThickness": thickness, "offsetFromOutside": outside}


def _section(thickness: Any, outside: Any) -> dict[str, float]:
    if not is_number(thickness) or not thickness:
        return {}
    faces = {"outerFace": _tidy(outside), "innerFace": _tidy(thickness - outside)} if is_number(outside) else {}
    return {"thickness": _tidy(thickness), **faces}


def _tidy(value: float) -> float:
    return round(value, 6) + 0.0


def _thickness(leaves: Leaves) -> Any:
    begin, end = leaves.get("begThickness"), leaves.get("endThickness")
    if begin is not None and end is not None and not same(begin, end):
        return None
    return leaves.get("thickness") if begin is None else begin


def _build(leaves: Leaves, builds: Mapping[str, CompositeBuild]) -> CompositeBuild | None:
    return builds.get(leaves.get("compositeId")) if leaves.get("structureType") == "Composite" else None


def _outside(place: Any, build: CompositeBuild | None, thickness: Any) -> float | None:
    """How far the outer face is from the reference line, by where the line runs in the wall."""
    if not is_number(thickness):
        return None
    before_core, core = _core(build.layers) if build else (0.0, thickness)
    return {
        "Outside": 0.0,
        "Center": thickness / 2,
        "Inside": thickness,
        "CoreOutside": before_core,
        "CoreCenter": before_core + core / 2,
        "CoreInside": before_core + core,
    }.get(place)


def _core(layers: Sequence[Layer]) -> tuple[float, float]:
    at = [number for number, one in enumerate(layers) if one.core]
    if not at:
        return 0.0, sum(one.thickness for one in layers)
    return (
        sum(one.thickness for one in layers[: at[0]]),
        sum(one.thickness for one in layers[at[0] : at[-1] + 1]),
    )
