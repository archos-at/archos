import re
from collections.abc import Callable
from typing import Any

from cad_simulator import layer_states, windows, writing, zones
from cad_simulator.archicad import Archicad, CommandError
from cad_simulator.schema_check import input_problem, output_problem

Handler = Callable[[Archicad, dict], dict]
BATCHABLE: dict[str, Handler] = {
    "CreateDoors": writing.create_doors,
    "CreateHatches": writing.create_hatches,
    "CreateWalls": writing.create_walls,
    "CreateWindows": writing.create_windows,
    "CreateZones": zones.create_zones,
    "DeleteElements": writing.delete_elements,
    "ModifyLayers": layer_states.modify_layers,
    "ModifySlabs": writing.modify_slabs,
    "ModifyTexts": windows.modify_texts,
    "ModifyWalls": writing.modify_walls,
    "ModifyZones": writing.modify_zones,
    "MoveElements": writing.move_elements,
    "RotateElements": writing.rotate_elements,
    "SetDetailsOfElements": writing.set_details,
    "SetPropertyValuesOfElements": writing.set_property_values,
}


def execute_commands(archicad: Archicad, given: dict) -> dict:
    commands, dry_run = given["commands"], given.get("dryRun", False)
    for index, one in enumerate(commands):
        reason = _refusal(archicad, one)
        if reason:
            return _answer([], dry_run, failure=_failure(index, one["command"], reason), rolled_back=False)
    before, steps = archicad.elements, len(archicad.undo_steps)
    selected = archicad.selection
    results, failure = _run(archicad, commands)
    archicad.ask_about_hidden_stories(before)
    del archicad.undo_steps[steps:]
    if failure or dry_run:
        archicad.elements, archicad.selection = before, selected
        return _answer(results, dry_run, failure, rolled_back=True)
    archicad.undoable(given.get("undoName", "Execute Commands"), before)
    return _answer(results, dry_run, None, rolled_back=None)


def _refusal(archicad: Archicad, command: dict) -> str | None:
    name, parameters = command["command"], command.get("parameters", {})
    if name not in BATCHABLE:
        return f"The command '{name}' is not registered in this simulator, so nothing was run."
    if "databaseId" in parameters:
        return "databaseId is not accepted in a batch yet, so nothing was run."
    if _has_reference(parameters):
        return None
    problem = input_problem(name, parameters, archicad.schemas)
    return f"The parameters of '{name}' were refused, so nothing was run: {problem}" if problem else None


def _run(archicad: Archicad, commands: list[dict]) -> tuple[list[dict], dict | None]:
    results: list[dict] = []
    for index, command in enumerate(commands):
        name = command["command"]
        try:
            parameters = _resolved(command.get("parameters", {}), results)
        except (LookupError, ValueError, TypeError) as error:
            return results, _failure(index, name, f"The parameters of '{name}' were refused ({error}).")
        problem = input_problem(name, parameters, archicad.schemas)
        if problem:
            return results, _failure(index, name, f"The parameters of '{name}' were refused ({problem}).")
        response = _response(archicad, name, parameters)
        results.append({"command": name, "response": response})
        reason = _find_failure(response)
        if reason:
            return results, _failure(index, name, f"'{name}' failed ({reason}), so Archicad rolled back everything.")
    return results, None


def _response(archicad: Archicad, name: str, parameters: dict) -> dict:
    try:
        response = BATCHABLE[name](archicad, parameters)
    except CommandError as error:
        return error.as_item()
    problem = output_problem(name, parameters, response, archicad.schemas)
    if problem:
        archicad.schema_problems.append(f"{name}: {problem}")
    return response


def _find_failure(node: Any) -> str | None:
    if isinstance(node, list):
        return next((reason for reason in map(_find_failure, node) if reason), None)
    if not isinstance(node, dict):
        return None
    if "error" in node:
        return node["error"]["message"]
    if node.get("success") is False:
        return "an execution result is not successful"
    return _find_failure(list(node.values()))


def _is_reference(node: Any) -> bool:
    return isinstance(node, dict) and list(node) == ["resultOf"]


def _has_reference(node: Any) -> bool:
    if _is_reference(node):
        return True
    children = node.values() if isinstance(node, dict) else node if isinstance(node, list) else ()
    return any(_has_reference(one) for one in children)


def _resolved(node: Any, results: list[dict]) -> Any:
    if _is_reference(node):
        found: Any = results[node["resultOf"]["commandIndex"]]["response"]
        for key, position in re.findall(r"([^.\[\]]+)|\[(\d+)\]", node["resultOf"]["path"]):
            found = found[int(position)] if position else found[key]
        return found
    if isinstance(node, dict):
        return {key: _resolved(value, results) for key, value in node.items()}
    return [_resolved(one, results) for one in node] if isinstance(node, list) else node


def _failure(index: int, command: str, message: str) -> dict:
    return {"commandIndex": index, "command": command, "message": message}


def _answer(results: list[dict], dry_run: bool, failure: dict | None, rolled_back: bool | None) -> dict:
    answer: dict = {"success": failure is None, "results": results}
    if failure:
        answer["failure"] = failure
    if rolled_back is not None:
        answer["rolledBack"] = rolled_back
    if dry_run:
        answer["dryRun"] = True
    return answer
