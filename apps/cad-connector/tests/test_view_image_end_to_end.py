import base64
import io
from collections.abc import Iterator
from contextlib import contextmanager
from pathlib import Path

import pytest
from PIL import Image

from cad_connector.view_image import STOOD_IN_DESCRIPTION

pytestmark = pytest.mark.e2e
LOOK = "project_get_current_view_image"
TAPIR_HAS_IT = 30


@contextmanager
def in_front(office, window: str, demo_mode: bool = False) -> Iterator[None]:
    office.archicad.window, office.archicad.demo_mode = window, demo_mode
    try:
        yield
    finally:
        office.archicad.window, office.archicad.demo_mode = "3DModel", False


def looked(office, params: dict) -> dict:
    return office.workspace.ask("call", {"name": LOOK, "params": params})


def windows_of(answer: dict) -> tuple[str, str, bool]:
    return answer["picturedWindow"], answer["windowInFront"], answer["showsWindowInFront"]


def assert_no_file_stays(office) -> None:
    written = office.archicad.image_files
    assert (written != []) == (office.archicad.version < TAPIR_HAS_IT)
    assert [one for one in written if Path(one).exists() or Path(one).parent.exists()] == []


def test_the_picture_of_the_view_arrives_on_every_archicad(office_of_each_version):
    office = office_of_each_version
    answer = looked(office, {"source": "3DWindow"})["result"]["answer"]
    [picture] = answer["images"]
    with Image.open(io.BytesIO(base64.b64decode(picture["base64"]))) as seen:
        assert (seen.format, seen.size) == ("PNG", (answer["width"], answer["height"]))
    assert picture["mimeType"] == "image/png"
    assert windows_of(answer) == ("3DModel", "3DModel", True)
    assert "notHonoured" not in answer
    assert_no_file_stays(office)


def test_the_read_is_listed_as_a_read_on_every_archicad(office_of_each_version):
    listed = office_of_each_version.workspace.result("commands", {"keywords": ["view", "image"]})["commands"]
    [found] = [one for one in listed if one["name"] == LOOK]
    assert found["access"] == "read"
    assert (found["description"] == STOOD_IN_DESCRIPTION) == (office_of_each_version.archicad.version < TAPIR_HAS_IT)


def test_a_plan_in_front_is_told_beside_the_picture(office_of_each_version):
    office = office_of_each_version
    with in_front(office, "FloorPlan"):
        answer = looked(office, {"format": "png"})["result"]["answer"]
    assert len(answer["images"]) == 1
    if office.archicad.version == TAPIR_HAS_IT:
        assert windows_of(answer) == ("3DModel", "FloorPlan", False)
        assert "notHonoured" not in answer
        return
    assert windows_of(answer) == ("FloorPlan", "FloorPlan", True)
    assert answer["notHonoured"].keys() == {"source"}
    assert "here FloorPlan, not the 3D window" in answer["notHonoured"]["source"]
    assert_no_file_stays(office)


def test_the_rendering_window_is_named_as_what_was_asked_for(office_of_each_version):
    office = office_of_each_version
    answer = looked(office, {"source": "RenderingWindow"})["result"]["answer"]
    if office.archicad.version == TAPIR_HAS_IT:
        assert windows_of(answer) == ("Rendering", "3DModel", False)
        return
    assert windows_of(answer) == ("3DModel", "3DModel", True)
    assert "not the PhotoRendering window" in answer["notHonoured"]["source"]


def test_an_input_off_the_schema_is_refused_on_every_archicad(office_of_each_version):
    error = looked(office_of_each_version, {"source": "Sketch"})["error"]
    assert error["code"] == "invalid"
    assert "source" in error["message"]


def test_a_save_that_archicad_refuses_is_told_as_refused(office_of_each_version):
    office = office_of_each_version
    with in_front(office, "FloorPlan", demo_mode=True):
        outcome = looked(office, {})
    if office.archicad.version == TAPIR_HAS_IT:
        assert windows_of(outcome["result"]["answer"]) == ("3DModel", "FloorPlan", False)
        return
    error = outcome["error"]
    assert error == {
        "code": "archicad",
        "message": "Archicad refused to save a picture of the window in front, FloorPlan: there is no picture of it.",
        "changed": "none",
    }
    assert_no_file_stays(office)


def test_a_save_that_fails_otherwise_is_told_with_archicad_s_reason(office_of_each_version):
    office = office_of_each_version
    with in_front(office, "MasterLayout"):
        outcome = looked(office, {})
    if office.archicad.version == TAPIR_HAS_IT:
        assert windows_of(outcome["result"]["answer"]) == ("3DModel", "MasterLayout", False)
        return
    assert outcome["error"]["code"] == "archicad"
    assert "by saving the window in front, MasterLayout, which failed: " in outcome["error"]["message"]
    assert "master layout" in outcome["error"]["message"]
    assert outcome["error"]["changed"] == "none"
    assert_no_file_stays(office)
