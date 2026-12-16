from __future__ import annotations

from agent_testing.door_catalog import exposure_of_route
from agent_testing.door_catalog import route_input_schema


def test_the_door_offers_that_read_to_the_agent_with_its_day():
    assert exposure_of_route("project-base-get")["agent"] is True
    assert "asOf" in route_input_schema("project-base-get")["properties"]["query"]["properties"]
