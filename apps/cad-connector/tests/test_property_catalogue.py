import math

import pytest

from cad_connector.property_catalogue import Property, PropertyCatalogue
from cad_connector.wire import CallFailed


def prop(kind: str, key: str = "Türen/Wert", **more) -> Property:
    return Property(key, "0" * 8, kind, True, key, **more)


CHOICES = {"options": ("offen", "zu"), "option_names": {"open": "offen", "closed": "zu"}}


@pytest.mark.parametrize(
    ("kind", "value", "written", "text"),
    [
        ("string", "EI2 30-C", "EI2 30-C", "EI2 30-C"),
        ("boolean", "True", True, "true"),
        ("boolean", False, False, "false"),
        ("length", 1, 1.0, "1.0"),
        ("angle", 90, 90.0, "90.0"),
        ("integer", 3.0, 3, "3"),
        ("stringList", ["a", "b"], ["a", "b"], "a; b"),
        ("numberList", [1, 2.5], [1.0, 2.5], "1.0; 2.5"),
    ],
)
def test_a_value_is_written_as_tapir_reads_it(kind, value, written, text):
    subject = prop(kind)
    assert subject.written(value) == written
    assert subject.as_tapir_text(subject.written(value)) == text


@pytest.mark.parametrize(
    ("subject", "value"),
    [
        (prop("length"), "wide"),
        (prop("length"), math.inf),
        (prop("length"), True),
        (prop("integer"), 1.5),
        (prop("boolean"), "vielleicht"),
        (prop("string"), 3),
        (prop("stringList"), ["a;b"]),
        (prop("singleEnum", **CHOICES), "halb"),
        (prop("multiEnum", **CHOICES), ["offen", "halb"]),
    ],
)
def test_a_value_that_does_not_fit_is_invalid(subject, value):
    with pytest.raises(CallFailed) as refused:
        subject.written(value)
    assert refused.value.code == "invalid"


def test_an_option_is_shown_by_its_name_and_an_angle_in_degrees():
    chosen = {"type": "nonLocalizedValue", "nonLocalizedValue": "closed"}
    normal = {"status": "normal"}
    assert prop("singleEnum", **CHOICES).shown({"propertyValue": {**normal, "value": chosen}}) == "zu"
    assert prop("multiEnum", **CHOICES).shown({"propertyValue": {**normal, "value": [{"enumValueId": chosen}]}}) == [
        "zu"
    ]
    assert prop("angle").shown({"propertyValue": {**normal, "value": math.pi / 2}}) == 90
    assert prop("angle").criterion_text(180) == repr(math.pi)


@pytest.mark.parametrize("item", [{"error": {}}, {"propertyValue": {"status": "userUndefined"}}])
def test_a_missing_value_is_null(item):
    assert prop("string").shown(item) is None


def test_a_search_ignores_case_and_accents():
    catalogue = PropertyCatalogue({one.key: one for one in (prop("angle", "Türen/Öffnungswinkel"), prop("area", "A"))})
    assert [one.key for one in catalogue.search("turen offnung")] == ["Türen/Öffnungswinkel"]
    assert "Türen/Öffnungswinkel" in str(catalogue.unknown("Türen/Oeffnungswinkel"))
