import pytest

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
