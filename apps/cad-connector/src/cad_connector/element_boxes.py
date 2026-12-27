from collections.abc import Mapping, Sequence

from cad_connector.archicad_port import ArchicadPort

type Box = Mapping[str, float]


async def flat_boxes(archicad: ArchicadPort, guids: Sequence[str]) -> dict[str, Box]:
    return await _read(archicad, "elements_get2_d_bounding_boxes", guids, "boundingBoxes2D", "boundingBox2D")


async def solid_boxes(archicad: ArchicadPort, guids: Sequence[str]) -> dict[str, Box]:
    return await _read(archicad, "elements_get3_d_bounding_boxes", guids, "boundingBoxes3D", "boundingBox3D")


async def _read(archicad: ArchicadPort, command: str, guids: Sequence[str], every: str, one: str) -> dict[str, Box]:
    if not guids:
        return {}
    answer = await archicad.call(command, {"elements": [{"elementId": {"guid": guid}} for guid in guids]})
    return {guid: found[one] for guid, found in zip(guids, answer[every], strict=True) if one in found}
