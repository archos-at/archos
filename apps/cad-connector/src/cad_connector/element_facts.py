from collections.abc import Sequence

from cad_connector.archicad_port import WrongMoment
from cad_connector.asked_elements import as_elements
from cad_connector.element_classifications import read_classifications
from cad_connector.element_pieces import office_properties, piece_of
from cad_connector.element_reads import with_values
from cad_connector.instances import Instance
from cad_connector.wire import CallFailed, ElementRow

OPENING = "Opening"
READS = {
    "type": ("ifc_get_ifc_type_of_elements", "elementIFCTypes"),
    "attributes": ("ifc_get_ifc_attributes_of_elements", "elementIFCAttributes"),
    "properties": ("ifc_get_ifc_properties_of_elements", "elementIFCProperties"),
    "quantities": ("elements_get_quantities_of_elements", "quantitiesOfElements"),
    "geometry": ("elements_get3_d_geometry_of_elements", "geometries3D"),
}
READS_OF_NEWER_VERSIONS = {"materials": ("elements_get_body_materials_of_elements", "bodyMaterials")}
DETAILS = ("elements_get_details_of_elements", "detailsOfElements")
OPENING_DETAILS = ("elements_get_opening_details", "openings")


async def read_pieces(instance: Instance, rows: Sequence[ElementRow], *, classified: bool = True) -> list[dict]:
    """Everything the state of a model says about these elements, one piece each."""
    guids = [one.guid for one in rows]
    office = office_properties((await instance.catalogue()).by_key.values())
    valued = await with_values(instance, rows, office)
    facts = {name: await _facts(instance, read, guids) for name, read in READS.items()}
    for name, read in READS_OF_NEWER_VERSIONS.items():
        facts[name] = await _facts_if_known(instance, read, guids)
    facts["details"] = await _facts(instance, DETAILS, guids, fields=["details"])
    places = await read_classifications(instance, guids) if classified else None
    openings = [one.guid for one in rows if one.type == OPENING]
    cut = dict(zip(openings, await _facts_if_known(instance, OPENING_DETAILS, openings), strict=True))
    return [
        piece_of(
            row,
            {name: found[at] for name, found in facts.items()} | {"opening": cut.get(row.guid, {})},
            office,
            None if places is None else places[at],
        )
        for at, row in enumerate(valued)
    ]


async def _facts(instance: Instance, read: tuple[str, str], guids: Sequence[str], **asked: object) -> list[dict]:
    if not guids:
        return []
    command, field = read
    answer = await instance.archicad.everything(command, {"elements": as_elements(guids), **asked}, field)
    if len(answer[field]) != len(guids):
        raise CallFailed("archicad", f"{command} answered for {len(answer[field])} of {len(guids)} elements.")
    return answer[field]


async def _facts_if_known(instance: Instance, read: tuple[str, str], guids: Sequence[str]) -> list[dict]:
    """An older version does not know this command: its elements do without the fact."""
    try:
        return await _facts(instance, read, guids)
    except WrongMoment:
        raise
    except CallFailed as error:
        if error.code != "refused":
            raise
        return [{} for _ in guids]
