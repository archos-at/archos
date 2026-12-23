import pytest

from cad_connector.machine_model import device_model, named


@pytest.mark.parametrize(
    ("maker", "product", "version", "said"),
    [
        ("LENOVO", "21CB0085GE", "ThinkPad X1 Carbon Gen 10", "Lenovo ThinkPad X1 Carbon Gen 10"),
        ("Dell Inc.", "Precision 3660", "", "Dell Precision 3660"),
        ("HP", "HP EliteBook 840 G8 Notebook PC", "", "HP EliteBook 840 G8 Notebook PC"),
        ("Microsoft Corporation", "Surface Laptop 4", "124I:00036T", "Microsoft Surface Laptop 4"),
        ("ASUSTeK COMPUTER INC.", "ROG Strix G15", "1.0", "ASUSTeK ROG Strix G15"),
        ("To Be Filled By O.E.M.", "To Be Filled By O.E.M.", "Default string", None),
        ("System manufacturer", "System Product Name", "System Version", None),
        ("", "", "", None),
    ],
)
def test_a_computer_is_called_what_its_person_calls_it(maker, product, version, said):
    assert named({"maker": maker, "product": product, "version": version}) == said


def test_this_computer_is_read_without_failing():
    assert device_model() is None or 0 < len(device_model()) <= 120
