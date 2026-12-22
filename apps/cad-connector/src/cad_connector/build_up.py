from collections.abc import Iterator, Mapping

from cad_connector.wire import CallFailed

FAVORITE, STRUCTURE = "favoriteName", "structureType"
COMPOSITE, PROFILE, MATERIAL = "compositeId", "profileId", "buildingMaterialId"
STRUCTURE_OF = {COMPOSITE: "Composite", PROFILE: "Profile", MATERIAL: "Basic"}
ONLY_IN_DRAWINGS = "floorInd"
MEASURES = (("thickness",), ("width", "depth"), ("width", "height"))
BOTH_ENDS = ("begThickness", "endThickness")
TOP_STORY = "relativeTopStory"
LOOKS = ("libraryPartName", "width", "height", "depth", "sillHeight", "thickness", "layerIndex")
GUESS = "Archicad takes what is not named from the tool's last setting, which is a guess."
Fields = Mapping[str, Mapping]


def refuse_unnamed_build_up(said: str, items: Mapping[int, Mapping], fields: Fields) -> None:
    """A new construction element says what it is made of, or names a favorite that does."""
    ways = {} if ONLY_IN_DRAWINGS in fields else {one: _measures(one, fields) for one in STRUCTURE_OF if one in fields}
    for at, item in items.items():
        if not ways or item.get(FAVORITE) or any(_names(item, way, measures) for way, measures in ways.items()):
            continue
        listed = " or ".join(_way(way, measures, STRUCTURE in fields) for way, measures in ways.items())
        raise CallFailed(
            "invalid", f"{said}: item {at + 1} does not say what it is made of. Add {listed}, or a {FAVORITE}. {GUESS}"
        )


def from_tool_settings(item: Mapping, fields: Fields) -> tuple[str, ...]:
    """What the step leaves to the tool's last setting, of what decides how the new element looks."""
    if item.get(FAVORITE):
        return ()
    given = {name for name, value in item.items() if value is not None}
    if "text" in given:
        given.add("libraryPartName")
    if given & {COMPOSITE, PROFILE}:
        given |= {name for name in _measures(MATERIAL, fields)}
    if set(BOTH_ENDS) <= given:
        given.add("thickness")
    if TOP_STORY in given:
        given.add("height")
    return tuple(one for one in LOOKS if one in fields and one not in given)


def _measures(way: str, fields: Fields) -> tuple[str, ...]:
    if way != MATERIAL:
        return ()
    return next((some for some in MEASURES if all(one in fields for one in some)), ())


def _names(item: Mapping, way: str, measures: tuple[str, ...]) -> bool:
    given = {name for name, value in item.items() if value is not None}
    measured = given.issuperset(measures) or (measures == ("thickness",) and given.issuperset(BOTH_ENDS))
    return way in given and measured and item.get(STRUCTURE, STRUCTURE_OF[way]) == STRUCTURE_OF[way]


def _way(way: str, measures: tuple[str, ...], has_structure: bool) -> str:
    structure = f'{STRUCTURE} "{STRUCTURE_OF[way]}" with ' if has_structure else ""
    return structure + " and ".join([way, *measures])


def item_fields(schema: Mapping) -> dict[str, Fields]:
    """Per list of a command's params, the fields one of its items can have."""
    definitions = schema.get("$defs", {})
    params = _inside(schema.get("properties", {}).get("params", {}), definitions)
    lists = {name: _inside(one, definitions) for name, one in params.get("properties", {}).items()}
    return {
        name: _inside(one["items"], definitions).get("properties", {}) for name, one in lists.items() if "items" in one
    }


def _inside(schema: Mapping, definitions: Mapping) -> Mapping:
    while next_one := next(_references(schema, definitions), None):
        schema = next_one
    return schema


def _references(schema: Mapping, definitions: Mapping) -> Iterator[Mapping]:
    if "$ref" in schema:
        yield definitions[schema["$ref"].removeprefix("#/$defs/")]
    yield from (one for one in schema.get("anyOf", ()) if one.get("type") != "null")
