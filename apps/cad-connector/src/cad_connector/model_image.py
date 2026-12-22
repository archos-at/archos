import asyncio
import base64
import io
import shutil
import tempfile
from pathlib import Path

from PIL import Image

from cad_connector.instances import Instance
from cad_connector.wire import RESULT_BYTES, CallFailed, ImageInput

VIEW_IMAGE_SINCE = 30
WINDOW_3D = "3DModel"
PREVIEW_SHAPE = 3 / 4
JPEG_QUALITIES = (85, 60, 35)
IMAGE_BYTES = RESULT_BYTES * 3 // 4 - 1000


async def read_image(instance: Instance, wanted: ImageInput) -> dict:
    if wanted.guid is not None:
        data = await _element_preview(instance, wanted.guid, wanted.width)
    elif instance.version >= VIEW_IMAGE_SINCE:
        data = await _view_image(instance)
    else:
        data = await _saved_window(instance)
    return await asyncio.to_thread(_fitted, data, wanted.width)


async def _element_preview(instance: Instance, guid: str, width: int) -> bytes:
    asked = {"elementId": {"guid": guid}, "imageType": "3D", "width": width, "height": round(width * PREVIEW_SHAPE)}
    return _only_image(await instance.archicad.answer("elements_get_element_preview_image", asked))


async def _view_image(instance: Instance) -> bytes:
    return _only_image(await instance.archicad.answer("project_get_current_view_image", {"source": "3DWindow"}))


def _only_image(answer) -> bytes:
    if not answer.images:
        raise CallFailed("archicad", "Archicad returned no image.")
    return base64.b64decode(answer.images[0]["base64"])


async def _saved_window(instance: Instance) -> bytes:
    window = await instance.archicad.call("app_get_current_window_type")
    if window["currentWindowType"] != WINDOW_3D:
        raise CallFailed(
            "archicad", f"Archicad {instance.version} only shows its front window. Open the 3D window there first."
        )
    folder = Path(await asyncio.to_thread(tempfile.mkdtemp, prefix="cad-image-"))
    try:
        path = folder / "window.png"
        await instance.archicad.call("project_save_current_window_as_image", {"imageFilePath": str(path)})
        return await asyncio.to_thread(path.read_bytes)
    finally:
        await asyncio.to_thread(shutil.rmtree, folder, ignore_errors=True)


def _fitted(data: bytes, width: int) -> dict:
    with Image.open(io.BytesIO(data)) as opened:
        image = opened.convert("RGB")
    if image.width > width:
        image = image.resize((width, max(1, round(image.height * width / image.width))), Image.Resampling.LANCZOS)
    encoded, mime_type = _encoded(image, "PNG"), "image/png"
    for quality in JPEG_QUALITIES:
        if len(encoded) <= IMAGE_BYTES:
            break
        encoded, mime_type = _encoded(image, "JPEG", quality=quality), "image/jpeg"
    if len(encoded) > IMAGE_BYTES:
        raise CallFailed("invalid", "The image is too large. Ask for a smaller width.")
    return {
        "mimeType": mime_type,
        "base64": base64.b64encode(encoded).decode(),
        "width": image.width,
        "height": image.height,
    }


def _encoded(image: Image.Image, kind: str, **options: int) -> bytes:
    target = io.BytesIO()
    image.save(target, kind, **options)
    return target.getvalue()
