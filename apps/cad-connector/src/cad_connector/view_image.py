import asyncio
import base64
import io
import shutil
import tempfile
from collections.abc import Mapping
from pathlib import Path
from typing import Any

from PIL import Image, UnidentifiedImageError

from cad_connector.instances import Instance
from cad_connector.official_server import ToolAnswer
from cad_connector.wire import CallFailed

VIEW_IMAGE, SAVE_WINDOW = "project_get_current_view_image", "project_save_current_window_as_image"
WINDOW_TYPE = "app_get_current_window_type"
PICTURED = {"3DWindow": "3DModel", "RenderingWindow": "Rendering"}
SOURCE_NAMES = {"3DWindow": "3D window", "RenderingWindow": "PhotoRendering window"}
IN_THE_ANSWER = "returned as MCP image content #1"
REFUSED_BY_ARCHICAD = -2130312312
STOOD_IN_DESCRIPTION = (
    "Returns a png or jpg picture of the window in front, a plan, a section, a layout or the 3D window, with its size "
    "in pixels and which window it is. A source it cannot picture here is named in notHonoured."
)
NO_PICTURE = "Archicad saved no picture of its window."


async def picture_of_the_view(instance: Instance, params: Mapping[str, Any], tapir_has_it: bool) -> ToolAnswer:
    """A picture, and which window it shows beside the window in front: where Tapir has GetCurrentViewImage it
    pictures the 3D or the PhotoRendering window whatever is in front; below that, the window in front is saved."""
    in_front = (await instance.archicad.call(WINDOW_TYPE))["currentWindowType"]
    if tapir_has_it:
        found = await instance.archicad.answer(VIEW_IMAGE, dict(params))
        pictured, told = PICTURED[params.get("source", "3DWindow")], {}
    else:
        found = await _saved_window(instance, params, in_front)
        pictured, told = in_front, _not_honoured(params, in_front, instance.version)
    windows = {"picturedWindow": pictured, "windowInFront": in_front, "showsWindowInFront": pictured == in_front}
    return ToolAnswer({**found.content, **windows, **told}, found.images)


async def _saved_window(instance: Instance, params: Mapping[str, Any], in_front: str) -> ToolAnswer:
    kind = params.get("format", "png")
    folder = Path(await asyncio.to_thread(tempfile.mkdtemp, prefix="cad-picture-"))
    try:
        path = folder / f"view.{kind}"
        await _saved(instance, {"imageFilePath": str(path), "overwrite": False, "format": kind}, in_front)
        data = await asyncio.to_thread(path.read_bytes)
    finally:
        await asyncio.to_thread(shutil.rmtree, folder, ignore_errors=True)
    picture, (width, height) = _picture(data)
    return ToolAnswer({"image": IN_THE_ANSWER, "width": width, "height": height}, (picture,))


async def _saved(instance: Instance, params: dict, in_front: str) -> None:
    try:
        await instance.archicad.call(SAVE_WINDOW, params)
    except CallFailed as error:
        if error.code != "archicad":
            raise
        if error.refusal == REFUSED_BY_ARCHICAD:
            said = f"Archicad refused to save a picture of the window in front, {in_front}: there is no picture of it."
            raise CallFailed("archicad", said, refusal=error.refusal) from error
        said = f"Archicad {instance.version} pictures its view by saving the window in front, {in_front}, which failed"
        raise CallFailed("archicad", f"{said}: {error.message}", refusal=error.refusal) from error


def _picture(data: bytes) -> tuple[dict[str, str], tuple[int, int]]:
    try:
        with Image.open(io.BytesIO(data)) as opened:
            mime_type, size = opened.get_format_mimetype(), opened.size
    except UnidentifiedImageError as error:
        raise CallFailed("archicad", NO_PICTURE) from error
    return {"mimeType": mime_type, "base64": base64.b64encode(data).decode()}, size


def _not_honoured(params: Mapping[str, Any], in_front: str, version: int) -> dict[str, dict[str, str]]:
    source = params.get("source", "3DWindow")
    if PICTURED[source] == in_front:
        return {}
    only = f"Archicad {version} pictures only the window in front, here {in_front}, not the {SOURCE_NAMES[source]}."
    return {"notHonoured": {"source": only}}
