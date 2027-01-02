import asyncio
import json
import re
from collections.abc import Awaitable, Callable, Mapping
from dataclasses import dataclass
from typing import Any

from cad_connector.command_answers import answer_paths
from cad_connector.command_policy import Command, Policy, command_policy, schema_hash
from cad_connector.instances import Instance
from cad_connector.measured_units import ANSWERED_UNITS, with_units
from cad_connector.official_server import OfficialServer, ToolAnswer, ToolRefused
from cad_connector.sent_pictures import fitted
from cad_connector.step_schema import describing, params_problem, withholding
from cad_connector.view_image import STOOD_IN_DESCRIPTION, VIEW_IMAGE, picture_of_the_view
from cad_connector.wire import RESULT_BYTES, CallFailed, CallInput, CommandInput, CommandsInput

SEARCH_PAGES = 4
DESCRIBED_COMMANDS = 16
FITTING_ALL_KEYWORDS = 8
KEYWORD_CHARACTERS = 256
DESCRIPTION_CHARACTERS = 240
JOINED_BYTES = RESULT_BYTES * 3 // 4
schemas: dict[str, dict] = {}


@dataclass(frozen=True)
class OwnAnswer:
    """A read the connector answers itself on every version, given whether Tapir has it there; where Tapir lacks it,
    through its stand-in, and the listing says what it does then."""

    answer: Callable[[Instance, Mapping[str, Any], bool], Awaitable[ToolAnswer]]
    stood_in_description: str


ANSWERED_HERE: Mapping[str, OwnAnswer] = {VIEW_IMAGE: OwnAnswer(picture_of_the_view, STOOD_IN_DESCRIPTION)}


async def list_commands(instance: Instance, wanted: CommandsInput) -> dict:
    policy, server = command_policy(), await instance.archicad.server()
    words = [keyword.replace("_", " ") for keyword in wanted.keywords]
    together, _ = await _matches(server, [" ".join(words)[:KEYWORD_CHARACTERS]], 1)
    apart, complete = await _matches(server, words, SEARCH_PAGES)
    ranked = {one["name"]: one for one in [*together[:FITTING_ALL_KEYWORDS], *apart, *together]}
    listed = [_listed(policy, one, instance.version) for name, one in ranked.items() if name in policy.commands]
    offered = [at for at, one in enumerate(listed) if one["access"] != "refused"]
    end = offered[DESCRIBED_COMMANDS] if len(offered) > DESCRIBED_COMMANDS else len(listed)
    further = [listed[at]["name"] for at in offered[DESCRIBED_COMMANDS:]]
    told = {"further": {"names": further, "all": complete}} if further else {}
    return {"commands": listed[:end], **told}


async def _matches(server: OfficialServer, keywords: list[str], pages: int) -> tuple[list[dict], bool]:
    matches: list[dict] = []
    query_id = ""
    for _ in range(pages):
        asked = {"keywords": keywords, "query_id": query_id}
        page = (await server.call_tool("archicad_list_commands", asked)).content["result"]
        query_id = page["query_id"]
        matches += page["matches"]
        if not page["remaining"]:
            return matches, True
    return matches, False


def _listed(policy: Policy, match: dict, version: int) -> dict:
    name = match["name"]
    reason = policy.why_not_offered(name, version)
    if reason is not None:
        return {"name": name, "access": "refused", "description": reason}
    command = policy.commands[name]
    stood_in = policy.stands_in(command, version)
    description = ANSWERED_HERE[name].stood_in_description if stood_in else in_short(match["description"])
    return {"name": name, "access": command.access, "description": description, **_unrehearsed(command)}


def _unrehearsed(command: Command) -> dict:
    return {"rehearsed": False} if command.access == "change" and not command.rehearsed else {}


def in_short(description: str) -> str:
    kept = ""
    for sentence in re.split(r"(?<=[.;]) +", description):
        if kept and len(kept) + len(sentence) >= DESCRIPTION_CHARACTERS:
            break
        kept = f"{kept} {sentence}".strip()
    return kept


async def reviewed_schema(instance: Instance, name: str) -> dict:
    if name not in schemas:
        server = await instance.archicad.server()
        try:
            answer = await server.call_tool("archicad_get_command_schema", {"command_name": name})
        except ToolRefused as error:
            raise CallFailed("refused", str(error)) from error
        schemas[name] = answer.content["input_schema"]
    command = command_policy().commands[name]
    if schema_hash(schemas[name]) != command.reviewed:
        raise CallFailed("refused", f"{name} is refused: its parameters changed since it was reviewed.")
    return describing(withholding(schemas[name], command.withheld), command.described)


async def describe_command(instance: Instance, wanted: CommandInput) -> dict:
    command = command_policy().allowed(wanted.name, ("read", "screen", "change"), instance.version)
    whole = await reviewed_schema(instance, wanted.name)
    params = whole["properties"].get("params", {"type": "object", "properties": {}, "additionalProperties": False})
    schema = {**_resolved(params, whole), "$defs": whole["$defs"]} if "$defs" in whole else params
    answers = answer_paths(command.title, command.official) if command.access == "change" else None
    told = {"answers": answers} if answers else {}
    return {"name": command.name, "access": command.access, **_unrehearsed(command), "schema": schema, **told}


def _resolved(params: dict, whole: dict) -> dict:
    reference = params.get("$ref", "")
    return whole["$defs"][reference.removeprefix("#/$defs/")] if reference else params


async def call_command(instance: Instance, wanted: CallInput) -> dict:
    policy = command_policy()
    command = policy.allowed(wanted.name, ("read", "screen"), instance.version)
    schema = await reviewed_schema(instance, wanted.name)
    params = wanted.params if "params" in schema["properties"] else None
    if params is None and wanted.params:
        raise CallFailed("invalid", f"{wanted.name} takes no parameters.")
    stood_in = policy.stands_in(command, instance.version)
    if (command.withheld or stood_in) and (problem := params_problem(schema, wanted.params)):
        raise CallFailed("invalid", f"{wanted.name}: {problem}.")
    if (own := ANSWERED_HERE.get(command.name)) is not None:
        found, more = await own.answer(instance, wanted.params, not stood_in), None
    else:
        found, more = await _joined(instance, command, params, wanted.page_token)
    answer = await with_units(instance, params, found.content)
    if found.images:
        answer["images"] = await asyncio.to_thread(fitted, found.images)
    screen = {"screen": True} if command.access == "screen" else {}
    return {"answer": answer, "units": dict(ANSWERED_UNITS), "nextPageToken": more, **screen}


async def _joined(
    instance: Instance, command: Command, params: dict | None, token: str | None
) -> tuple[ToolAnswer, str | None]:
    """The official server answers a list in short pages: here they are one list, as long as it can be sent."""
    first = await instance.archicad.answer(command.name, params, token)
    whole, token = dict(first.content), first.content.get("next_page_token")
    size = _bytes(whole)
    while token and not first.images:
        page = (await instance.archicad.answer(command.name, params, token)).content
        size += _bytes(page)
        if size > JOINED_BYTES:
            break
        whole[command.pages] = [*whole[command.pages], *page[command.pages]]
        token = page.get("next_page_token")
    whole.pop("next_page_token", None)
    if "pagination" in whole:
        returned = len(whole[command.pages])
        whole["pagination"] = {**whole["pagination"], "returned": returned, "truncated": token is not None}
    return ToolAnswer(whole, first.images), token


def _bytes(content: Mapping[str, Any]) -> int:
    return len(json.dumps(content, ensure_ascii=False).encode())


def too_large(size: int) -> CallFailed:
    megabytes = size / 1_000_000
    return CallFailed(
        "invalid", f"The answer has {megabytes:.1f} MB, more than {RESULT_BYTES // 1_000_000} MB. Ask for less."
    )
