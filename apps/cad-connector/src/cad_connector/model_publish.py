import asyncio
import shutil
import tempfile
from collections.abc import Awaitable, Callable
from hashlib import sha256
from pathlib import Path

from cad_connector.instances import Instance
from cad_connector.wire import CallFailed, PublishInput

EXPORT_NAME = "model.ifc"
SendFile = Callable[[bytes], Awaitable[None]]


async def publish(instance: Instance, wanted: PublishInput, seconds: float, send_file: SendFile) -> dict:
    if wanted.translator is not None:
        await _check_translator(instance, wanted.translator)
    folder = Path(await asyncio.to_thread(tempfile.mkdtemp, prefix="cad-publish-"))
    try:
        data = await _exported(instance, wanted, folder / EXPORT_NAME, seconds)
    finally:
        await asyncio.to_thread(shutil.rmtree, folder, ignore_errors=True)
    await send_file(data)
    return {"bytes": len(data), "sha256": sha256(data).hexdigest()}


async def _check_translator(instance: Instance, name: str) -> None:
    answer = await instance.archicad.call("ifc_get_ifc_export_translators")
    known = [one["name"] for one in answer["translators"]]
    if name not in known:
        raise CallFailed("invalid", f"There is no IFC translator {name}. This project has: {', '.join(known)}.")


async def _exported(instance: Instance, wanted: PublishInput, path: Path, seconds: float) -> bytes:
    asked = {"method": "save", "ifcFilePath": str(path), "fileType": "ifc"}
    if wanted.translator is not None:
        asked["translatorName"] = wanted.translator
    result = await instance.archicad.call("ifc_ifc_file_operation", asked, seconds=seconds)
    if not result["success"]:
        raise CallFailed("archicad", result["error"]["message"])
    data = await asyncio.to_thread(path.read_bytes)
    if not data:
        raise CallFailed("archicad", "Archicad wrote an empty IFC file.")
    return data
