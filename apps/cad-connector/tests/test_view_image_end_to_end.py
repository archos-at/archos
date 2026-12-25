import base64
import io
from pathlib import Path

import pytest
from PIL import Image

pytestmark = pytest.mark.e2e
LOOK = "project_get_current_view_image"
TAPIR_HAS_IT = 30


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
