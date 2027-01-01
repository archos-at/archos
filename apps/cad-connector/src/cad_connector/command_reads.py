import asyncio
import re
from collections.abc import Awaitable, Callable, Mapping
from dataclasses import dataclass
from typing import Any

from cad_connector.command_answers import answer_paths
from cad_connector.command_policy import Command, Policy, schema_hash
from cad_connector.instances import Instance
from cad_connector.measured_units import ANSWERED_UNITS, with_units
from cad_connector.official_server import ToolAnswer, ToolRefused
from cad_connector.sent_pictures import fitted
from cad_connector.step_schema import describing, params_problem, requiring, withholding
from cad_connector.view_image import STOOD_IN_DESCRIPTION, VIEW_IMAGE, picture_of_the_view
from cad_connector.wire import RESULT_BYTES, CallFailed, CallInput, CommandInput, CommandsInput

SEARCH_PAGES = 4
ENOUGH_COMMANDS = 12
DESCRIPTION_CHARACTERS = 240
schemas: dict[str, dict] = {}


@dataclass(frozen=True)
class OwnAnswer:
    """A read the connector answers itself on every version, given whether Tapir has it there; where Tapir lacks it,
    through its stand-in, and the listing says what it does then."""

    answer: Callable[[Instance, Mapping[str, Any], bool], Awaitable[ToolAnswer]]
    stood_in_description: str


ANSWERED_HERE: Mapping[str, OwnAnswer] = {VIEW_IMAGE: OwnAnswer(picture_of_the_view, STOOD_IN_DESCRIPTION)}


async def list_commands(instance: Instance, wanted: CommandsInput) -> dict:
    policy, server = instance.policy, await instance.archicad.server()
    found: dict[str, dict] = {}
    query_id = ""
    for _ in range(SEARCH_PAGES):
        asked = {"keywords": wanted.keywords, "query_id": query_id}
        page = (await server.call_tool("archicad_list_commands", asked)).content["result"]
        query_id = page["query_id"]
        for one in page["matches"]:
            if one["name"] in policy.commands:
                found[one["name"]] = _listed(policy, one, instance.version)
        if sum(one["access"] != "refused" for one in found.values()) >= ENOUGH_COMMANDS or not page["remaining"]:
            break
    return {"commands": list(found.values())}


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
    command = instance.policy.commands[name]
    if schema_hash(schemas[name]) != command.reviewed:
        raise CallFailed("refused", f"{name} is refused: its parameters changed since it was reviewed.")
    offered = requiring(withholding(schemas[name], command.withheld), command.needs)
    return describing(offered, command.described)


async def describe_command(instance: Instance, wanted: CommandInput) -> dict:
    command = instance.policy.allowed(wanted.name, ("read", "screen", "change"), instance.version)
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
    policy = instance.policy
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
        found, more = await _paged(instance, command.name, params, wanted.page_token)
    answer = await with_units(instance, params, found.content)
    if found.images:
        answer["images"] = await asyncio.to_thread(fitted, found.images)
    screen = {"screen": True} if command.access == "screen" else {}
    return {"answer": answer, "units": dict(ANSWERED_UNITS), "nextPageToken": more, **screen}


async def _paged(
    instance: Instance, name: str, params: dict | None, token: str | None
) -> tuple[ToolAnswer, str | None]:
    """A list that is too long to be sent whole goes on with its token."""
    if token is not None:
        page = instance.pages.following(name, token)
        return ToolAnswer(page.content), page.token
    answer = await instance.archicad.answer(name, params)
    if answer.images:
        return answer, None
    page = instance.pages.first(name, answer.content)
    return ToolAnswer(page.content), page.token


def too_large(size: int) -> CallFailed:
    megabytes = size / 1_000_000
    return CallFailed(
        "invalid", f"The answer has {megabytes:.1f} MB, more than {RESULT_BYTES // 1_000_000} MB. Ask for less."
    )
