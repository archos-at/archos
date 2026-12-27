from cad_connector.machine_model import device_model


def test_this_computer_is_read_without_failing():
    assert device_model() is None or 0 < len(device_model()) <= 120
