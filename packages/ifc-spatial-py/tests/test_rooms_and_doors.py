from __future__ import annotations

from collections.abc import Sequence
from pathlib import Path
from typing import Any

import pytest
from ifc_spatial import circulation as ci
from ifc_spatial import operators as op
from ifc_spatial.model import SpatialModel
from ifc_writer import Writer
from ifc_writer import gid

ROOM_WIDTH = 4.0
WALL = 0.2
HEIGHT = 3.0
PITCH = ROOM_WIDTH + WALL


def _room(index: int) -> str:
    return gid(f"Space{index}")


def _door(index: int) -> str:
    return gid(f"Door{index}")


def _row(
    path: Path,
    rooms: int,
    *,
    doors: Sequence[int],
    without_body: Sequence[int] = (),
    window_type: str | None = None,
    doubled_boundary: tuple[int, int] | None = None,
) -> SpatialModel:
    """A row of rooms between two facades that run along all of them. Door n stands in the wall before room n."""
    w = Writer("Raeume in einer Reihe")
    building = w.product("IfcBuilding", "Building", "Haus", CompositionType="ELEMENT")
    storey = w.product("IfcBuildingStorey", "Storey", "Erdgeschoss", CompositionType="ELEMENT", Elevation=0.0)
    w.rel("IfcRelAggregates", "Aggr1", RelatingObject=w.project, RelatedObjects=[building])
    w.rel("IfcRelAggregates", "Aggr2", RelatingObject=building, RelatedObjects=[storey])

    length = rooms * PITCH + WALL
    spaces = [
        w.product(
            "IfcSpace",
            f"Space{index}",
            f"Raum {index}",
            None
            if index in without_body
            else (index * PITCH + WALL, (index + 1) * PITCH, WALL, PITCH, 0.0, HEIGHT - WALL),
        )
        for index in range(rooms)
    ]
    w.rel("IfcRelAggregates", "Aggr3", RelatingObject=storey, RelatedObjects=spaces)

    south = w.product("IfcWall", "South", "Fassade Sued", (0.0, length, 0.0, WALL, 0.0, HEIGHT))
    north = w.product("IfcWall", "North", "Fassade Nord", (0.0, length, PITCH, PITCH + WALL, 0.0, HEIGHT))
    elements = [south, north]
    cross_walls = [
        w.product(
            "IfcWall",
            f"Wall{index}",
            f"Querwand {index}",
            (index * PITCH, index * PITCH + WALL, WALL, PITCH, 0.0, HEIGHT),
        )
        for index in range(rooms + 1)
    ]
    elements += cross_walls

    def opening(tag: str, wall: Any, filler: Any, coords: tuple[float, float, float, float, float, float]) -> None:
        void = w.product("IfcOpeningElement", f"{tag}V", f"{tag}V", coords)
        w.rel("IfcRelVoidsElement", f"{tag}W", RelatingBuildingElement=wall, RelatedOpeningElement=void)
        w.rel("IfcRelFillsElement", f"{tag}F", RelatingOpeningElement=void, RelatedBuildingElement=filler)

    for index in doors:
        coords = (index * PITCH, index * PITCH + WALL, 1.8, 2.6, 0.0, 2.1)
        door = w.product("IfcDoor", f"Door{index}", f"Tuer {index}", coords, OverallHeight=2.1, OverallWidth=0.8)
        elements.append(door)
        if doubled_boundary is not None and doubled_boundary[0] == index:
            for face in range(2):
                w.rel(
                    "IfcRelSpaceBoundary",
                    f"Bound{face}",
                    RelatingSpace=spaces[doubled_boundary[1]],
                    RelatedBuildingElement=door,
                    PhysicalOrVirtualBoundary="PHYSICAL",
                    InternalOrExternalBoundary="EXTERNAL",
                )
        else:
            opening(f"Door{index}", cross_walls[index], door, coords)
    if window_type is not None:
        coords = (1.2, 3.2, 0.0, WALL, 0.9, 2.1)
        window = w.product(window_type, "Window", "Fenster", coords, OverallHeight=1.2, OverallWidth=2.0)
        elements.append(window)
        opening("Window", south, window, coords)
    w.rel("IfcRelContainedInSpatialStructure", "Cont", RelatingStructure=storey, RelatedElements=elements)
    return w.write(path / "reihe.ifc")


def test_a_way_to_another_room_does_not_lead_over_the_outside(tmp_path: Path) -> None:
    model = _row(tmp_path, 3, doors=[0, 1, 2, 3])
    value = ci.reachable_from(model, _room(0)).value
    lengths = {entry["globalId"]: entry["length"] for entry in value["reachable"]}
    assert lengths[_room(2)] == pytest.approx(2 * PITCH, abs=0.01)
    assert value["outside"]["length"] == pytest.approx(PITCH / 2, abs=0.01)


def test_a_room_that_is_reached_only_over_the_street_is_not_reachable(tmp_path: Path) -> None:
    model = _row(tmp_path, 2, doors=[0, 2])
    answer = ci.reachable_from(model, _room(0))
    assert answer.value["reachable"] == []
    assert [entry["globalId"] for entry in answer.value["nichtErreichbar"]] == [_room(1)]
    assert "über das Freie" in answer.caveat


def test_a_room_without_a_body_does_not_make_its_doors_ways_out(tmp_path: Path) -> None:
    model = _row(tmp_path, 3, doors=[1, 2], without_body=[1])
    graph = ci.door_graph(model).value
    assert graph.edges == ()
    assert {entry["globalId"] for entry in graph.excluded} == {_door(1), _door(2)}
    assert all("Raum 1" in entry["why"] for entry in graph.excluded)
    assert not ci.egress_path(model, _room(0)).decidable


def test_a_door_at_the_end_of_a_row_of_measured_rooms_still_leads_outside(tmp_path: Path) -> None:
    model = _row(tmp_path, 2, doors=[0, 1])
    assert ci.egress_path(model, _room(1)).value["doors"] == [_door(1), _door(0)]


def test_a_door_with_two_boundaries_to_one_room_opens_to_one_room(tmp_path: Path) -> None:
    model = _row(tmp_path, 2, doors=[0, 1], doubled_boundary=(0, 0))
    assert [ref.global_id for ref in op.opens_to(model, _door(0)).value] == [_room(0)]
    assert [ref.global_id for ref in op.enclosed_by(model, _door(0)).value] == [_room(0)]
    assert ci.egress_path(model, _room(0)).value["doors"] == [_door(0)]


def test_rooms_that_only_share_a_long_facade_are_not_neighbours(tmp_path: Path) -> None:
    model = _row(tmp_path, 3, doors=[1, 2])
    answer = op.adjacent_spaces(model, _room(0))
    assert [ref.global_id for ref in answer.value] == [_room(1)]
    assert "durchlaufendes Bauteil" in answer.caveat


def test_neighbours_that_could_not_be_read_are_named(tmp_path: Path) -> None:
    model = _row(tmp_path, 3, doors=[1, 2], without_body=[1])
    answer = op.adjacent_spaces(model, _room(0))
    assert answer.value == []
    assert "„Raum 1“" in answer.caveat


@pytest.mark.parametrize("window_type", ["IfcWindow", "IfcWindowStandardCase"])
def test_a_window_lets_light_in_whatever_subtype_the_export_writes(tmp_path: Path, window_type: str) -> None:
    model = _row(tmp_path, 1, doors=[0], window_type=window_type)
    answer = op.light_entry_area(model, _room(0))
    assert gid("Window") in {entry["globalId"] for entry in answer.value["openings"]}
