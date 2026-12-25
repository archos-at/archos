from collections.abc import Iterable, Mapping, Sequence

from cad_connector.attribute_names import COMPOSITE, COMPOSITE_KEY, PARTS
from cad_connector.composite_builds import CompositeBuild, Layer
from cad_connector.element_details import exists, leaves_of, read_details
from cad_connector.element_reads import named_properties
from cad_connector.instances import Instance
from cad_connector.property_catalogue import folded
from cad_connector.story_plans import read_builds
from cad_connector.wire import CallFailed, PropertyValue

THICKNESS_KEY = "General_Thickness"
OFFERED = 5
SAME_THICKNESS = 0.0005
BY_COMPOSITE = (
    f"{THICKNESS_KEY} cannot be typed on an element with a composite: it is the sum of the layers. "
    f"Set {COMPOSITE_KEY} instead, and tell the person the thickness it really gets, never the one they asked for."
)
EXACTLY = "A step of attributes_create_composites makes one that is. {name!r} has, from the outside in:"
BY_STEP = f"{THICKNESS_KEY} cannot be typed as a property. Give `thickness` in a step of elements_modify_walls."


async def refuse_typed_thickness(instance: Instance, wanted: Sequence[PropertyValue]) -> None:
    """A thickness follows from the build-up, so the refusal names the build-ups that come closest to it."""
    properties = await named_properties(instance, [one.property for one in wanted])
    asked = {one.guid: one.value for one in wanted if properties[one.property].key == THICKNESS_KEY}
    if not asked:
        return
    details = await read_details(instance, asked)
    built = {guid: (details[guid]["type"], leaves_of(details[guid])) for guid in asked if exists(details.get(guid))}
    composites = {guid: one for guid, one in built.items() if _is_layered(one[1])}
    if not composites:
        raise CallFailed("invalid", BY_STEP)
    known = [one.guid for one in (await instance.attributes(COMPOSITE)).attributes]
    builds = await read_builds(instance, known)
    wishes = {(kind, builds.get(leaves.get("compositeId")), asked[guid]) for guid, (kind, leaves) in composites.items()}
    said = [
        _offer(kind, now, target, builds) for kind, now, target in wishes if now and isinstance(target, int | float)
    ]
    raise CallFailed("invalid", " ".join([BY_COMPOSITE, *sorted(said)]))


def _is_layered(leaves: Mapping[str, object]) -> bool:
    return leaves.get("structureType", "Composite") == "Composite" and "compositeId" in leaves


def _offer(kind: str, now: CompositeBuild, target: float, builds: Mapping[str, CompositeBuild]) -> str:
    fits = [one for one in builds.values() if kind in one.used_with and one.name != now.name]
    words = _words(now.name)
    fits.sort(key=lambda one: (round(abs(one.thickness - target), 3), -len(words & _words(one.name)), one.name))
    exact = any(abs(one.thickness - target) < SAME_THICKNESS for one in fits)
    named = ", ".join(f"{one.name!r} {one.thickness:g} m" for one in fits[:OFFERED])
    made = "" if exact else f" {EXACTLY.format(name=now.name)} {_said(now.layers)}."
    return (
        f"{now.name!r} is {now.thickness:g} m thick; {target:g} m "
        f"{'has a composite' if exact else 'has no composite'}. The closest for a {kind}: {named or 'none'}.{made}"
    )


def _said(layers: Iterable[Layer]) -> str:
    return ", ".join(f"{one.name!r} {one.thickness:g} m" for one in layers)


def _words(name: str) -> set[str]:
    return set(PARTS.findall(folded(name)))
