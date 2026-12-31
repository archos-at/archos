import pytest

from cad_connector.elements_of_a_step import kinds_taken


@pytest.mark.parametrize(
    ("title", "kinds"),
    [
        ("ModifyMeshes", {"Mesh"}),
        ("ModifyLamps", {"Lamp"}),
        ("ModifyWindows", {"Door", "Window"}),
        ("RecreateWindows", {"Window"}),
        ("ModifyLayers", set()),
        ("ModifyPropertyValueOfElements", set()),
        ("MoveElements", set()),
    ],
)
def test_a_command_for_one_kind_of_element_is_known_by_its_name(title, kinds):
    assert kinds_taken(title) == kinds
