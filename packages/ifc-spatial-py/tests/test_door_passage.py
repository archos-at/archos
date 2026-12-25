from __future__ import annotations

from pathlib import Path
from typing import Any

import pytest
from ifc_spatial import accessibility as acc
from ifc_spatial import clearance as cl
from ifc_spatial import door_passage as dp
from ifc_spatial import tools_measure as measure_tools
from ifc_spatial.model import SpatialModel
from ifc_writer import Writer
from ifc_writer import gid

SAMPLE_HOUSE = Path(__file__).parent / "fixtures" / "Ifc4_SampleHouse.ifc"
ROOMS = Path(__file__).parent / "fixtures" / "house-with-rooms.ifc"
SAMPLE_INTERNAL_DOOR = "3cUkl32yn9qRSPvBJVyWaG"
ROOMS_DOOR = "2Haus0Raeume00Door0001"

OPENING = 0.885
DOORS: dict[str, dict[str, Any]] = {
    "Lined": {"operation": "SINGLE_SWING_RIGHT", "lining": 0.05},
    "Double": {"operation": "DOUBLE_DOOR_SINGLE_SWING", "lining": 0.05},
    "Unlined": {"operation": "SINGLE_SWING_LEFT"},
    "Sliding": {"operation": "SLIDING_TO_LEFT", "lining": 0.05},
    "Undefined": {"operation": "NOTDEFINED", "lining": 0.05},
    "Published": {"operation": "SLIDING_TO_LEFT", "published": 0.77},
    "FullPanel": {"operation": "SINGLE_SWING_LEFT", "lining": 0.05, "panels": [("SWINGING", 1.0)]},
    "PartLeaf": {"operation": "SINGLE_SWING_LEFT", "lining": 0.05, "panels": [("SWINGING", 0.6)]},
    "Sidelight": {
        "operation": "SINGLE_SWING_LEFT",
        "lining": 0.05,
        "panels": [("SWINGING", 0.7), ("FIXEDPANEL", 0.3)],
    },
    "HiddenFix": {
        "operation": "SINGLE_SWING_LEFT",
        "lining": 0.05,
        "panels": [("SWINGING", None), ("FIXEDPANEL", None)],
    },
    "NoWidth": {"operation": "SINGLE_SWING_LEFT", "lining": 0.05, "nominal": None},
    "Exact": {"operation": "SINGLE_SWING_LEFT", "lining": 0.075, "nominal": 0.95},
}


@pytest.fixture(scope="module")
def doors(tmp_path_factory: pytest.TempPathFactory) -> SpatialModel:
    writer = Writer("doors")
    f = writer.file
    for index, (tag, spec) in enumerate(DOORS.items()):
        x = index * 2.0
        door = f.create_entity(
            "IfcDoor",
            GlobalId=gid(tag),
            Name=tag,
            OverallWidth=spec.get("nominal", OPENING),
            ObjectPlacement=writer.placement,
            Representation=writer.box(tag, (x, x + OPENING, 0.0, 0.1, 0.0, 2.0)),
        )
        sets = []
        if "lining" in spec:
            sets.append(
                f.create_entity("IfcDoorLiningProperties", GlobalId=gid(tag + "L"), LiningThickness=spec["lining"])
            )
        for number, (operation, ratio) in enumerate(spec.get("panels", [])):
            sets.append(
                f.create_entity(
                    "IfcDoorPanelProperties",
                    GlobalId=gid(f"{tag}P{number}"),
                    PanelOperation=operation,
                    PanelWidth=ratio,
                    PanelPosition="NOTDEFINED",
                )
            )
        kind = f.create_entity(
            "IfcDoorType",
            GlobalId=gid(tag + "T"),
            PredefinedType="DOOR",
            OperationType=spec["operation"],
            ParameterTakesPrecedence=False,
            HasPropertySets=sets or None,
        )
        f.create_entity("IfcRelDefinesByType", GlobalId=gid(tag + "R"), RelatedObjects=[door], RelatingType=kind)
        if "published" in spec:
            value = f.create_entity("IfcQuantityLength", Name="ClearWidth", LengthValue=spec["published"])
            quantities = f.create_entity(
                "IfcElementQuantity", GlobalId=gid(tag + "Q"), Name="Qto_DoorBaseQuantities", Quantities=[value]
            )
            f.create_entity(
                "IfcRelDefinesByProperties",
                GlobalId=gid(tag + "D"),
                RelatedObjects=[door],
                RelatingPropertyDefinition=quantities,
            )
    path = tmp_path_factory.mktemp("doors") / "doors.ifc"
    writer.file.write(str(path))
    return SpatialModel(str(path))


def test_a_lined_swing_door_passes_less_than_its_opening(doors: SpatialModel) -> None:
    opening = cl.opening_width(doors, gid("Lined"))
    passage = dp.passage_width(doors, gid("Lined"))
    assert opening.value["width"] == pytest.approx(0.885)
    assert passage.decidable
    assert passage.value["width"] == pytest.approx(0.785)
    assert passage.value["openingWidth"] == pytest.approx(0.885)
    assert passage.value["source"] == "door lining"
    assert "LiningThickness" in passage.caveat


def test_a_double_door_is_undecidable_and_names_the_width_of_both_leaves(doors: SpatialModel) -> None:
    answer = dp.passage_width(doors, gid("Double"))
    assert not answer.decidable
    assert answer.value["bothLeaves"] == pytest.approx(0.785)
    assert answer.value["atMost"] == pytest.approx(0.785)
    assert "Gehflügel" in answer.missing.what


def test_a_survey_does_not_count_a_double_door_as_a_passage(doors: SpatialModel) -> None:
    surveyed = measure_tools.survey(lambda _: doors, {"measure": "passageWidth", "ifc_type": "IfcDoor"})
    answers = {r["globalId"]: r["answer"] for r in surveyed["results"]}
    assert not answers[gid("Double")]["decidable"]
    decided = [a for a in answers.values() if a["decidable"]]
    assert surveyed["summary"]["spreadOver"] == len(decided)


@pytest.mark.parametrize(("tag", "width"), [("FullPanel", 0.785), ("PartLeaf", 0.471), ("Sidelight", 0.5495)])
def test_a_leaf_beside_a_fixed_part_passes_only_its_share(doors: SpatialModel, tag: str, width: float) -> None:
    assert dp.passage_width(doors, gid(tag)).value["width"] == pytest.approx(width)


def test_a_fixed_part_of_unstated_width_leaves_the_passage_undecidable(doors: SpatialModel) -> None:
    answer = dp.passage_width(doors, gid("HiddenFix"))
    assert not answer.decidable
    assert "PanelWidth" in answer.missing.what


def test_a_door_without_overall_width_is_not_worked_out_from_the_rough_opening(doors: SpatialModel) -> None:
    answer = dp.passage_width(doors, gid("NoWidth"))
    assert not answer.decidable
    assert answer.value["atMost"] == pytest.approx(0.885)
    assert "OverallWidth" in answer.missing.what


def test_a_passage_of_exactly_the_limit_reads_as_the_limit(doors: SpatialModel) -> None:
    assert dp.passage_width(doors, gid("Exact")).value["width"] == 0.8


@pytest.mark.parametrize(
    ("tag", "reason"),
    [("Unlined", "LiningThickness"), ("Sliding", "SLIDING_TO_LEFT"), ("Undefined", "OperationType")],
)
def test_a_passage_the_model_cannot_give_is_undecidable_with_the_opening_as_bound(
    doors: SpatialModel, tag: str, reason: str
) -> None:
    answer = dp.passage_width(doors, gid(tag))
    assert not answer.decidable
    assert answer.value["atMost"] == pytest.approx(0.885)
    assert reason in answer.missing.what
    assert "höchstens 0.885 m" in answer.missing.what
    assert "nicht bestanden" in answer.missing.remedy


def test_a_published_clear_width_wins(doors: SpatialModel) -> None:
    answer = dp.passage_width(doors, gid("Published"))
    assert answer.decidable and answer.provenance == "declared"
    assert answer.value["width"] == pytest.approx(0.77)
    assert answer.value["source"] == "Qto_DoorBaseQuantities.ClearWidth"


def test_a_millimetre_model_without_lining_thickness_bounds_the_door_in_metres() -> None:
    answer = dp.passage_width(SpatialModel(str(SAMPLE_HOUSE)), SAMPLE_INTERNAL_DOOR)
    assert not answer.decidable
    assert answer.value["atMost"] == pytest.approx(0.81)


def test_a_door_without_geometry_or_lining_is_bounded_by_its_declared_width() -> None:
    answer = dp.passage_width(SpatialModel(str(ROOMS)), ROOMS_DOOR)
    assert not answer.decidable
    assert answer.value["atMost"] == pytest.approx(0.9)


def test_the_approach_strip_in_front_of_a_door_is_as_wide_as_its_passage(doors: SpatialModel) -> None:
    lined = acc.clear_approach(doors, gid("Lined")).value
    unlined = acc.clear_approach(doors, gid("Unlined")).value
    assert lined["width"] == pytest.approx(0.785) and not lined["widthIsUpperBound"]
    assert unlined["width"] == pytest.approx(0.885) and unlined["widthIsUpperBound"]
