from __future__ import annotations

import json
from dataclasses import replace

import pytest
from agent_testing.cadastre import bev_partial_dxf
from shapely.geometry import Point
from shapely.geometry import Polygon

from agent.drawings.dxf_source import read_dxf
from agent.drawings.site import Site
from agent.drawings.site import build_site
from agent.drawings.site_plan import plan_of


@pytest.fixture(scope="module")
def site() -> Site:
    return build_site(read_dxf(bev_partial_dxf()))


def _numbers(plan: dict) -> set[str]:
    return {parcel["number"] for parcel in plan["parcels"]}


def test_a_parcel_is_drawn_north_up_with_its_neighbours_around_it(site: Site) -> None:
    plan = plan_of(site, "parcel", "123/4")
    assert plan["subject"]["number"] == "123/4"
    assert plan["subject"]["areaM2"] == 800.0
    assert {"123/4", "123/5"} <= _numbers(plan)
    at = {parcel["number"]: parcel["seat"] for parcel in plan["parcels"]}
    assert at["123/4"][1] < at["1288"][1]
    assert all(0 <= x <= plan["width"] and 0 <= y <= plan["height"] for x, y in at.values())


def test_a_setback_is_the_line_between_its_two_points(site: Site) -> None:
    subject = plan_of(site, "setbacks", "123/4")["subject"]
    gap = next(gap for gap in subject["setbacks"] if gap["neighbour"] == "123/5")
    (x0, y0), (x1, y1) = gap["from"], gap["to"]
    assert gap["metres"] == 5.0
    assert ((x1 - x0) ** 2 + (y1 - y0) ** 2) ** 0.5 == pytest.approx(5.0, abs=0.02)


def test_what_remains_buildable_follows_the_setbacks_given(site: Site) -> None:
    plan = plan_of(site, "buildable", "123/4", setback_m=3.0, coverage_limit=40, density_limit=1.2)
    assert plan["buildable"]["areaM2"] == 476.0
    assert len(plan["buildable"]["rings"]) == 1
    assert plan["buildable"]["footprintLimitM2"] == 320.0
    assert plan["buildable"]["floorLimitM2"] == 960.0
    assert plan_of(site, "buildable", "123/4", coverage_limit=0.4)["buildable"]["areaM2"] is None


def test_a_distance_is_drawn_between_the_two_things_it_names(site: Site) -> None:
    plan = plan_of(site, "distance", between=["building 1", "building 2"])
    assert plan["distance"]["metres"] == 8.0
    assert plan["subject"] is None


def test_the_whole_extract_is_drawn_and_stays_small(site: Site) -> None:
    plan = plan_of(site, "parcels")
    assert len(plan["parcels"]) == 8
    assert len(plan["buildings"]) == 5
    assert len(json.dumps(plan)) < 5_000


def test_an_unknown_parcel_draws_nothing(site: Site) -> None:
    assert plan_of(site, "parcel", "999") is None


def test_the_number_drawn_finds_the_parcel_again_also_where_two_communities_share_it(site: Site) -> None:
    twin = replace(site.parcel("124"), community="01004")
    both = replace(site, parcels=(*site.parcels, twin))
    numbers = [parcel["number"] for parcel in plan_of(both, "parcels")["parcels"]]
    assert len(set(numbers)) == 9
    assert all(both.parcel(number) is not None for number in numbers)


def test_a_number_stands_clear_of_the_buildings(site: Site) -> None:
    plan = plan_of(site, "parcels")
    houses = [Polygon(ring) for building in plan["buildings"] for ring in building["rings"]]
    assert not any(house.contains(Point(parcel["seat"])) for house in houses for parcel in plan["parcels"])
