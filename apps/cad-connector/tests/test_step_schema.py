import pytest

from cad_connector.step_schema import params_problem

CIRCLE = {"type": "object", "additionalProperties": False, "required": ["radius"]}
SCHEMA = {
    "$defs": {
        "Id": {
            "type": "object",
            "additionalProperties": False,
            "required": ["guid"],
            "properties": {"guid": {"type": "string", "format": "uuid"}},
        },
        "Circle": {**CIRCLE, "properties": {"radius": {"type": "number", "exclusiveMinimum": 0}}},
        "Box": {**CIRCLE, "required": ["width"], "properties": {"width": {"type": "number", "minimum": 1}}},
        "Params": {
            "type": "object",
            "additionalProperties": False,
            "required": ["items"],
            "properties": {
                "items": {
                    "type": "array",
                    "minItems": 1,
                    "items": {
                        "type": "object",
                        "additionalProperties": False,
                        "properties": {
                            "elementId": {"$ref": "#/$defs/Id"},
                            "floor": {"anyOf": [{"type": "integer"}, {"type": "null"}]},
                            "shape": {"anyOf": [{"$ref": "#/$defs/Circle"}, {"$ref": "#/$defs/Box"}]},
                            "side": {"enum": ["Inside", "Outside"], "type": "string"},
                        },
                    },
                }
            },
        },
    },
    "properties": {"port": {"type": "integer"}, "params": {"$ref": "#/$defs/Params"}},
}
GUID = "a1b2c3d4-0000-4000-8000-000000000001"


@pytest.mark.parametrize(
    "item",
    [
        {"elementId": {"guid": GUID}, "floor": 2, "shape": {"width": 1}, "side": "Inside"},
        {"elementId": {"resultOf": {"commandIndex": 0, "path": "elements[0].elementId"}}, "floor": 2.0},
        {"shape": {"radius": 0.5}},
    ],
)
def test_params_that_fit_pass(item):
    assert params_problem(SCHEMA, {"items": [item]}) is None


@pytest.mark.parametrize(
    ("item", "said"),
    [
        ({"flor": 2}, "items[0].flor is not a field here. Did you mean floor? Allowed: elementId, floor, shape, side"),
        ({"floor": 2.5}, "items[0].floor must be a whole number"),
        ({"floor": True}, "items[0].floor must be a whole number"),
        ({"elementId": {"guid": "W-01"}}, "items[0].elementId.guid must be a GUID"),
        ({"elementId": {}}, "items[0].elementId.guid is missing"),
        ({"shape": {"width": 0}}, "items[0].shape.width must be at least 1"),
        ({"shape": {"radius": 0}}, "items[0].shape.radius must be more than 0"),
        ({"side": "Left"}, "items[0].side must be one of Inside, Outside"),
    ],
)
def test_the_wrong_field_is_named(item, said):
    assert params_problem(SCHEMA, {"items": [item]}) == said


def test_what_is_missing_or_too_much_as_a_whole_is_named():
    assert params_problem(SCHEMA, {}) == "items is missing"
    assert params_problem(SCHEMA, {"items": []}) == "items needs at least 1 entries"
    assert params_problem({"properties": {}}, {"x": 1}) == "it takes no parameters, but was given x"
