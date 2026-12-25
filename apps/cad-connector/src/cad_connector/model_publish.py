import asyncio
import re
import shutil
import tempfile
from collections import Counter
from collections.abc import Awaitable, Callable, Sequence
from hashlib import sha256
from pathlib import Path
from uuid import UUID

from cad_connector.element_reads import elements_of
from cad_connector.instances import Instance
from cad_connector.wire import CallFailed, ElementRow, PublishInput

EXPORT_NAME = "model.ifc"
IFC_VERSIONS = ("ifc4", "ifc2x3")
NARROWED = ("view", "reduz", "reduced", "simplified")
BUILDING_TYPES = ("Wall", "Slab", "Column", "Beam", "Roof", "Shell", "Stair", "CurtainWall", "Door", "Window", "Zone")
REFUSED_BY_ARCHICAD = -2130312312
DEMO_MODE = (
    "Archicad refuses to export the entire model. It does so while it runs in demo mode: "
    "start it with a licence, then ask again. Nothing was exported."
)
TAG = re.compile(rb"'([0-9A-Fa-f]{8}(?:-[0-9A-Fa-f]{4}){3}-[0-9A-Fa-f]{12})'")
GLOBAL_ID = re.compile(rb"'([0-3][0-9A-Za-z_$]{21})'")
IFC_ALPHABET = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz_$"
SendFile = Callable[[bytes], Awaitable[None]]


async def publish(instance: Instance, wanted: PublishInput, seconds: float, send_file: SendFile) -> dict:
    translator = await export_translator(instance, wanted.translator)
    building = await elements_of(instance, BUILDING_TYPES)
    folder = Path(await asyncio.to_thread(tempfile.mkdtemp, prefix="cad-publish-"))
    try:
        data = await _exported(instance, translator, folder / EXPORT_NAME, seconds)
    finally:
        await asyncio.to_thread(shutil.rmtree, folder, ignore_errors=True)
    coverage = await asyncio.to_thread(covered, data, building)
    await send_file(data)
    return {"bytes": len(data), "sha256": sha256(data).hexdigest(), "coverage": coverage}


def covered(ifc: bytes, building: Sequence[ElementRow]) -> list[dict]:
    """An element is in the file when its Archicad GUID is there, as the tag or as the IFC id made from it."""
    tags = {one.decode().upper() for one in TAG.findall(ifc)}
    ids = {one.decode() for one in GLOBAL_ID.findall(ifc)}
    in_model = Counter(one.type for one in building)
    in_file = Counter(one.type for one in building if one.guid in tags or ifc_id(one.guid) in ids)
    return [{"type": kind, "inModel": count, "inFile": in_file[kind]} for kind, count in sorted(in_model.items())]


def ifc_id(guid: str) -> str:
    number = UUID(guid).int
    return "".join(IFC_ALPHABET[(number >> shift) & 63] for shift in range(126, -1, -6))


async def export_translator(instance: Instance, wanted: str | None) -> str:
    answer = await instance.archicad.call("ifc_get_ifc_export_translators")
    known = [one["name"] for one in answer["translators"]]
    if wanted is None and known:
        return general_translator(known)
    if wanted not in known:
        raise CallFailed("invalid", f"There is no IFC translator {wanted}. This project has: {', '.join(known)}.")
    return wanted


def general_translator(names: Sequence[str]) -> str:
    """Offices rename and add translators; the general ones carry the version and nothing about a use or a program."""

    def rank(name: str) -> tuple[int, int, int, str]:
        version = next((at for at, one in enumerate(IFC_VERSIONS) if one in name.lower()), len(IFC_VERSIONS))
        narrowed = any(one in name.lower() for one in NARROWED)
        return version, narrowed, len(name), name

    return min(names, key=rank)


async def _exported(instance: Instance, translator: str, path: Path, seconds: float) -> bytes:
    asked = {
        "method": "save",
        "ifcFilePath": str(path),
        "fileType": "ifc",
        "translatorName": translator,
        "elementsToExport": "EntireProject",
    }
    try:
        await instance.archicad.call("ifc_ifc_file_operation", asked, seconds=seconds)
    except CallFailed as error:
        if error.refusal == REFUSED_BY_ARCHICAD:
            raise CallFailed("unlicensed", DEMO_MODE) from error
        raise
    data = await asyncio.to_thread(path.read_bytes)
    if not data:
        raise CallFailed("archicad", "Archicad wrote an empty IFC file.")
    return data
