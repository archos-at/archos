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

SAVE_WINDOW, WINDOW_TYPE = "project_save_current_window_as_image", "app_get_current_window_type"
MODEL_WINDOW = "3DModel"
SOURCES = {"3DWindow": "3D window", "RenderingWindow": "PhotoRendering window"}
IN_THE_ANSWER = "returned as MCP image content #1"
DESCRIPTION = (
    "Returns what the window in front shows, a plan, a section, a layout or the 3D window, as a png or jpg image with "
    "its size in pixels. A source it cannot picture here is named in notHonoured."
)
NO_PICTURE = "Archicad saved no picture of its window."


async def picture_of_the_window_in_front(instance: Instance, params: Mapping[str, Any]) -> ToolAnswer:
    """GetCurrentViewImage where Tapir lacks it: Tapir saves the window in front into a folder that only the connector
    owns, and the picture is read and removed again before it is answered."""
    window = (await instance.archicad.call(WINDOW_TYPE))["currentWindowType"]
    kind = params.get("format", "png")
    folder = Path(await asyncio.to_thread(tempfile.mkdtemp, prefix="cad-picture-"))
    try:
        path = folder / f"view.{kind}"
        await _saved(instance, {"imageFilePath": str(path), "overwrite": False, "format": kind})
        data = await asyncio.to_thread(path.read_bytes)
    finally:
        await asyncio.to_thread(shutil.rmtree, folder, ignore_errors=True)
    picture, (width, height) = _picture(data)
    answer: dict[str, Any] = {"image": IN_THE_ANSWER, "width": width, "height": height}
    if unmet := _not_honoured(params, window, instance.version):
        answer["notHonoured"] = unmet
    return ToolAnswer(answer, (picture,))


async def _saved(instance: Instance, params: dict) -> None:
    try:
        await instance.archicad.call(SAVE_WINDOW, params)
    except CallFailed as error:
        if error.code != "archicad":
            raise
        said = f"Archicad {instance.version} pictures its view by saving the window in front, and that failed: "
        raise CallFailed("archicad", said + error.message, refusal=error.refusal) from error


def _picture(data: bytes) -> tuple[dict[str, str], tuple[int, int]]:
    try:
        with Image.open(io.BytesIO(data)) as opened:
            mime_type, size = opened.get_format_mimetype(), opened.size
    except UnidentifiedImageError as error:
        raise CallFailed("archicad", NO_PICTURE) from error
    return {"mimeType": mime_type, "base64": base64.b64encode(data).decode()}, size


def _not_honoured(params: Mapping[str, Any], window: str, version: int) -> dict[str, str]:
    source = params.get("source", "3DWindow")
    if source == "3DWindow" and window == MODEL_WINDOW:
        return {}
    shown = f"Archicad {version} pictures only the window in front, here {window}, not the {SOURCES[source]}."
    return {"source": shown}
