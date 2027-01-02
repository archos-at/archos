import re
from collections.abc import Iterator, Mapping, Sequence
from typing import Any

from cad_connector.command_policy import Command, command_policy
from cad_connector.instances import Instance
from cad_connector.model_publish import export_translator
from cad_connector.step_schema import holds_reference, is_reference
from cad_connector.wire import CallFailed, Reach, Touched

NAMED_AT_MOST, CHARACTERS = 50, 500
FROM_DRIVE_OR_SERVER = re.compile(r"(?:[A-Za-z]:[\\/]|\\\\[^\\/?.]|/[^/])[^:]*")
OUTSIDE_THE_PROJECT = re.compile(r"[A-Za-z]:|[\\/]")
SEPARATOR = re.compile(r"[\\/]")
PICTURES = ("bmp", "gif", "jpeg", "jpg", "png", "tif", "tiff")
ENDINGS = (*PICTURES, "bcf", "bcfzip", "gsm", "ifc", "ifcxml", "ifczip", "mod", "prefs", "prf")
OPENS_A_FILE = re.compile(r"\bOPEN(?:\s|\\|![^\n]*\n)*\(|\bINITADDONSCOPE\b", re.IGNORECASE)
NAMES_A_FILE_IN_XML = re.compile(r"<!\s*(?:DOCTYPE|ENTITY)", re.IGNORECASE)
OVERWRITE = "overwrite"
HOTLINK_NODE = "hotlinkNodeId"
SAVES_IFC, TRANSLATOR = "IFCFileOperation", "translatorName"
PROJECTS_OWN_LIBRARY = re.compile(r".*[\\/]Emb_\d+[\\/]content[\\/]")
SETS, HOTLINKS, PART_DETAILS = (
    "navigator_get_publisher_sets",
    "project_get_hotlinks",
    "library_get_library_part_details",
)


async def settled(instance: Instance, command: Command, params: dict) -> dict:
    """The params with what is always sent along, such as that a file which is there stays unless they say otherwise."""
    if _merges(params):
        return params
    left_open = {name: value for name, value in command.presets.items() if params.get(name) is None}
    if command.title == SAVES_IFC:
        left_open[TRANSLATOR] = await export_translator(instance, params.get(TRANSLATOR))
    return params | left_open


def _merges(params: Mapping[str, Any]) -> bool:
    return params.get("method") == "merge"


async def touches_of(instance: Instance, command: Command, params: dict, said: str) -> tuple[Touched, ...]:
    """The files, libraries and publisher sets a step reaches, in the words of the step itself and not of its note."""
    if any(map(NAMES_A_FILE_IN_XML.search, _texts(params))):
        raise CallFailed("invalid", f"{said}: write the XML without DOCTYPE and ENTITY, which can name a file unseen.")
    if command.touches and "LibraryPart" in command.title:
        _refuse_hidden_files(params, said)
    if not isinstance(params.get(OVERWRITE, False), bool | None):
        raise CallFailed(
            "invalid", f"{said}: {OVERWRITE} must be written out as true or false, because the card says it."
        )
    found = []
    for place, reach in command.touches.items():
        *_, name = path = place.split(".")
        does = _reach(params, reach)
        given = list(_values(params, path))
        if name == HOTLINK_NODE:
            found += [Touched(does=does, what=one) for one in await _hotlink_sources(instance, given, said)]
            continue
        for value in given:
            if problem := _problem(does, name, value):
                raise CallFailed("invalid", f"{said}: {name} {problem}.")
            found.append(Touched(does=does, what=await _in_full(instance, does, value, said)))
    if len(found) > NAMED_AT_MOST:
        raise CallFailed("invalid", f"{said}: it names {len(found)} files, more than {NAMED_AT_MOST}. Split it.")
    return tuple(found)


def _reach(params: Mapping[str, Any], usually: Reach) -> Reach:
    if _merges(params):
        return "reads"
    return "replaces" if usually == "writes" and params.get(OVERWRITE) else usually


def _refuse_hidden_files(params: Mapping[str, Any], said: str) -> None:
    written = {name: one for name, one in params.items() if name != "elements"}
    if holds_reference(written) or any(map(OPENS_A_FILE.search, _texts(written))):
        raise CallFailed(
            "invalid",
            f"{said}: write a library part out in full, without resultOf and without a script that opens files (OPEN, "
            "INITADDONSCOPE), because the person would not see which. Give it what it needs as parameters.",
        )


def _values(value: Any, path: Sequence[str]) -> Iterator[Any]:
    if isinstance(value, list):
        for one in value:
            yield from _values(one, path)
    elif is_reference(value) or not path:
        if value is not None:
            yield value
    elif isinstance(value, dict):
        yield from _values(value.get(path[0]), path[1:])


def _texts(value: Any) -> Iterator[str]:
    if isinstance(value, str):
        yield value
    for one in value.values() if isinstance(value, dict) else value if isinstance(value, list) else ():
        yield from _texts(one)


def names_an_output(path: str) -> bool:
    is_folder = not SEPARATOR.split(path)[-1].rpartition(".")[0]
    return '"' not in path and _problem("writes", "pathFolder" if is_folder else "path", path) is None


def _problem(does: Reach, name: str, value: Any) -> str | None:
    if not isinstance(value, str) or not value.strip():
        return "must be written out, because the person decides on what the card names"
    if len(value) > CHARACTERS or not value.isprintable():
        return f"must be one line of at most {CHARACTERS} readable characters"
    parts = SEPARATOR.split(value)
    if any(part and not part.strip(". ") for part in parts):
        return "must name its folder outright, without . or .."
    if does in ("reads", "writes", "replaces") and not FROM_DRIVE_OR_SERVER.fullmatch(value):
        return "must be a whole path, from the drive or the server on"
    if does in ("stores", "removes") and OUTSIDE_THE_PROJECT.match(value):
        return "must be a place in the project, not a path of the computer"
    if (
        does in ("writes", "replaces")
        and not name.endswith("Folder")
        and parts[-1].rpartition(".")[2].lower() not in ENDINGS
    ):
        return f"must end like a file Archicad writes: {', '.join(ENDINGS)}"
    return None


async def _in_full(instance: Instance, does: Reach, name: str, said: str) -> str:
    if does == "publishes":
        return await _publisher_set(instance, name, said)
    if does == "changes" and command_policy().commands[PART_DETAILS].runs_in(instance.version):
        asked = {"libraryParts": [{"name": name}]}
        (found,) = (await instance.archicad.call(PART_DETAILS, asked))["libraryParts"]
        return PROJECTS_OWN_LIBRARY.sub("", found.get("path") or name)
    return name


async def _publisher_set(instance: Instance, name: str, said: str) -> str:
    sets = {one["name"]: one for one in (await instance.archicad.call(SETS))["publisherSets"]}
    if name not in sets:
        known = ", ".join(sets) or "none"
        raise CallFailed("invalid", f"{said}: there is no publisher set {name}. There are: {known}.")
    places = (sets[name].get(one) for one in ("twFileServerPath", "host", "dirName", "path"))
    return " → ".join([name, *dict.fromkeys(filter(None, places))])


async def _hotlink_sources(instance: Instance, nodes: Sequence[Any], said: str) -> list[str]:
    """The files of the nodes the project has. One that an earlier step makes is on the card with that step."""
    wanted = [one["guid"].upper() for one in nodes if not is_reference(one)]
    if not wanted:
        return []
    listed = (await instance.archicad.everything(HOTLINKS, {}, "hotlinks"))["hotlinks"]
    sources = dict(_sources(listed))
    if unknown := [one for one in wanted if one not in sources]:
        raise CallFailed("invalid", f"{said}: {', '.join(unknown)} is no hotlink of this project.")
    return list(dict.fromkeys(sources[one] for one in wanted))


def _sources(nodes: Sequence[Mapping[str, Any]]) -> Iterator[tuple[str, str]]:
    for one in nodes:
        if HOTLINK_NODE in one:
            yield one[HOTLINK_NODE]["guid"].upper(), one["location"]
        yield from _sources(one.get("children", ()))
