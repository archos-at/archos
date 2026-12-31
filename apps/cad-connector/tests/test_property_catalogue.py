import math

import pytest

from cad_connector.property_catalogue import Property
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
        ("lengthList", [0.00001], [0.00001], "0.00001"),
        ("integerList", ["1", 2.0], [1, 2], "1; 2"),
        ("booleanList", ["true", "False"], [True, False], "1; 0"),
        ("number", 4.9e-17, 4.9e-17, "0.000000000000000049"),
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
        (prop("integerList"), ["1", "1.5"]),
        (prop("booleanList"), ["true", "vielleicht"]),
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


POSITION = prop("singleEnum", "Category_Position", options=("Außen", "Innen", "Nicht definiert"))


@pytest.mark.parametrize(("operator", "value"), [("eq", "Exterior"), ("ne", "Exterior"), ("contains", "xterior")])
def test_a_filter_with_an_unknown_option_is_refused_with_the_valid_ones(operator, value):
    with pytest.raises(CallFailed, match="Außen, Innen, Nicht definiert"):
        POSITION.chosen_text(operator, value)
