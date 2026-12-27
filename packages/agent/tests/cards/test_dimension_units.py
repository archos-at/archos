from __future__ import annotations

from typing import Any

from agent.cards.models import answer_card_adapter

REF = {"document": "OIB-Richtlinie 2", "section": "Pkt. 5"}


def _check(label: str, value: float, **given: str) -> dict[str, Any]:
    return {"label": label, "value": value, "status": "pass", **given}


def _card(**fields: Any) -> dict[str, Any]:
    return answer_card_adapter.validate_python({"title": "Prüfung", "reference": REF, **fields}).model_dump()


def _egress(total: dict[str, Any]) -> dict[str, Any]:
    return _card(type="egress_diagram", segments=[{"label": "Gang", "length_m": 38}], total_length=total)


def test_an_escape_route_without_a_unit_is_in_metres():
    assert _egress(_check("Gehweglänge", 38))["total_length"]["unit"] == "m"


def test_a_unit_the_model_gave_is_kept():
    assert _egress(_check("Gehweglänge", 3800, unit="cm"))["total_length"]["unit"] == "cm"


def test_a_glass_area_without_a_unit_is_in_square_metres():
    card = _card(type="daylight_incidence", glass_area=_check("Lichteintrittsfläche", 2.6))
    assert card["glass_area"]["unit"] == "m²"


def test_a_guardrail_mixes_a_fall_in_metres_with_measures_in_centimetres():
    card = _card(
        type="guardrail_check",
        context="balcony",
        fall_height=_check("Absturzhöhe", 13.5),
        rail_height=_check("Geländerhöhe", 110),
        max_opening=_check("Öffnungsweite", 11),
    )
    assert [card[name]["unit"] for name in ("fall_height", "rail_height", "max_opening")] == ["m", "cm", "cm"]


def test_a_fire_access_plan_without_units_is_in_metres():
    card = _card(
        type="fire_access_plan",
        parcel_width_m=20,
        parcel_depth_m=30,
        building_width_m=10,
        building_depth_m=12,
        route_width=_check("Zufahrt", 3.5),
        gate_clearance_height=_check("Durchfahrt", 4),
        staging_area={
            "width": _check("Breite", 5),
            "length": _check("Länge", 12),
            "distance_to_facade": _check("Abstand zur Fassade", 6),
        },
        walk_distance_to_entrance=_check("Gehweg", 60),
    )
    checks = [
        card["route_width"],
        card["gate_clearance_height"],
        card["walk_distance_to_entrance"],
        *card["staging_area"].values(),
    ]
    assert [check["unit"] for check in checks] == ["m"] * 6
