import asyncio
from types import SimpleNamespace
from typing import cast

import pytest

from cad_connector import values_after
from cad_connector.instances import Instance
from cad_connector.property_catalogue import Property
from cad_connector.values_after import (
    Computed,
    Read,
    Shown,
    ValuesAfter,
)

WALL, WINDOW = "AAAAAAAA-0000-4000-8000-000000000001", "AAAAAAAA-0000-4000-8000-000000000002"
HEAD = Property("Öffnungen/Sturzhöhe", "11111111-0000-4000-8000-000000000001", "length", True, "Sturzhöhe", custom=True)


HEAD_BEFORE = Shown("2,300", "2,300")


def read(prop: Property = HEAD, guid: str = WINDOW, before: Shown = HEAD_BEFORE) -> Read:
    return Read(guid, prop, "2.3", before)


def test_an_answer_that_does_not_match_the_reads_gives_nothing():
    values = ValuesAfter((read(),))
    assert values.computed({"executionResults": []}) == []
    assert values.computed(None) == []


def enum(prop: Property, value: str, before: Shown, guid: str = WALL) -> Read:
    return Read(guid, prop, value, before)


REFERENCE = Property(
    "Wall_ReferenceLine", "33333333-0000-4000-8000-000000000003", "singleEnum", True, "Lage", name="Referenzlinie"
)


@pytest.mark.parametrize(
    "read_back",
    [
        enum(REFERENCE, "Zentriert", Shown("Außen", "Zentriert")),
        enum(REFERENCE, "", Shown(None, "Außen")),
        enum(REFERENCE, "Zentriert", Shown(None, "Außen")),
    ],
)
def test_a_value_the_two_reads_do_not_agree_on_is_not_told(read_back):
    assert ValuesAfter((read_back,)).identities([WALL]) == {}


def test_a_computed_value_came_true_when_the_model_shows_it_after_the_apply():
    computed = Computed(read(), "2,300", "3,000")
    assert computed.came_true(Shown("3,000", "2,300")) is True
    assert computed.came_true(Shown("2,300", "2,300")) is False
    assert computed.came_true(None) is None


@pytest.mark.parametrize(("room", "listed", "read_from"), [(10, [2, 2, 1], 5), (3, [2, 2], 3)])
def test_properties_are_listed_no_further_than_values_are_read(monkeypatch, room, listed, read_from):
    asked = []

    async def call(_command: str, params: dict) -> dict:
        asked.append(len(params["elements"]))
        one = {"propertyIdsOfElement": {"propertyIds": [{"propertyId": {"guid": HEAD.guid}}]}}
        return {"propertyIdsOfElements": [one for _ in params["elements"]]}

    async def catalogue() -> SimpleNamespace:
        return SimpleNamespace(by_key={HEAD.key: HEAD})

    async def nothing_held(_instance: Instance, _wanted: list) -> dict:
        return {}

    monkeypatch.setattr(values_after, "LISTED_AT_ONCE", 2)
    monkeypatch.setattr(values_after, "elements_that_fit", lambda sizes: min(len(sizes), room))
    monkeypatch.setattr(values_after, "read_states", nothing_held)
    instance = cast(Instance, SimpleNamespace(archicad=SimpleNamespace(call=call), catalogue=catalogue))
    _, read = asyncio.run(values_after._reads(instance, [f"WALL-{at}" for at in range(5)]))
    assert (asked, read) == (listed, read_from)
