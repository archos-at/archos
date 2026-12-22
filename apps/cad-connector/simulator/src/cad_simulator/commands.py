import time

from cad_simulator import reading, viewing
from cad_simulator.archicad import Archicad, ArchicadQuit, CommandError
from cad_simulator.batch import BATCHABLE, Handler, execute_commands
from cad_simulator.schema_check import available_since, input_problem, is_known, output_problem

TAPIR: dict[str, Handler] = {
    **BATCHABLE,
    "CaptureElementState": viewing.capture_state,
    "ChangeSelectionOfElements": viewing.change_selection,
    "DeselectAll": viewing.deselect_all,
    "ExecuteCommands": execute_commands,
    "GetAddOnVersion": lambda archicad, given: {"version": archicad.tapir_version},
    "GetAllProperties": reading.all_properties,
    "GetArchicadLocation": lambda archicad, given: {
        "archicadLocation": f"C:\\Program Files\\GRAPHISOFT\\Archicad {archicad.version}\\Archicad.exe"
    },
    "GetAttributesByType": reading.attributes_by_type,
    "GetConnectedElements": reading.connected_elements,
    "GetCurrentViewImage": viewing.view_image,
    "GetCurrentWindowType": viewing.current_window,
    "GetDetailsOfElements": reading.details_of_elements,
    "GetElementChangesSince": viewing.changes_since,
    "GetElementPreviewImage": viewing.element_preview,
    "GetElementTable": reading.element_table,
    "GetElementsByIFCIds": reading.elements_by_ifc_ids,
    "GetElementsByType": reading.elements_by_type,
    "GetIFCExportTranslators": viewing.translators,
    "GetModelSummary": reading.model_summary,
    "GetProjectInfo": reading.project_info,
    "GetSelectedElements": viewing.selected_elements,
    "GetStories": reading.stories,
    "GetTypedPropertyValuesOfElements": reading.typed_property_values,
    "HighlightElements": viewing.highlight,
    "IFCFileOperation": viewing.ifc_file,
    "ReleaseElementState": viewing.release_state,
    "SaveCurrentWindowAsImage": viewing.save_window,
    "ZoomToElements": viewing.zoom,
}
OFFICIAL: dict[str, Handler] = {
    "API.GetAllPropertyNames": reading.property_names,
    "API.GetProductInfo": lambda archicad, given: {
        "version": archicad.version,
        "buildNumber": 4000 + archicad.version,
        "languageCode": "AUT",
    },
    "API.GetCompositeAttributes": reading.composite_attributes,
    "API.GetPropertyIds": reading.property_ids,
    "API.IsAlive": lambda archicad, given: {"isAlive": True},
}
UNKNOWN_COMMAND, UNKNOWN_ADD_ON_COMMAND, BAD_ADD_ON_PARAMETERS = 2002, 4010, 4002


def answer(archicad: Archicad, request: dict) -> dict:
    archicad.no_dialog.wait()
    with archicad.main_thread:
        started = time.perf_counter()
        try:
            return _answer(archicad, request)
        finally:
            archicad.busy_seconds += time.perf_counter() - started


def _answer(archicad: Archicad, request: dict) -> dict:
    name, parameters = request["command"], request.get("parameters") or {}
    if name != "API.ExecuteAddOnCommand":
        if name not in OFFICIAL:
            return _refused(UNKNOWN_COMMAND, f"Unknown command: {name}")
        return {"succeeded": True, "result": _run(archicad, name, OFFICIAL[name], parameters)}
    command = parameters["addOnCommandId"]["commandName"]
    given = parameters.get("addOnCommandParameters") or {}
    if not _is_registered(archicad, command):
        return _refused(UNKNOWN_ADD_ON_COMMAND, f"The add-on command '{command}' is not registered.")
    problem = input_problem(command, given)
    if problem:
        return _refused(BAD_ADD_ON_PARAMETERS, f"The parameters of '{command}' do not match its schema: {problem}")
    return {"succeeded": True, "result": {"addOnCommandResponse": _tapir(archicad, command, given)}}


def _is_registered(archicad: Archicad, command: str) -> bool:
    if archicad.tapir_version is None or not is_known(command):
        return False
    return archicad.version >= available_since(command)


def _tapir(archicad: Archicad, command: str, given: dict) -> dict:
    try:
        response = _run(archicad, command, TAPIR[command], given)
    except CommandError as error:
        return error.as_item()
    if archicad.checks_schemas and (problem := output_problem(command, given, response)):
        archicad.schema_problems.append(f"{command}: {problem}")
    return response


def _run(archicad: Archicad, name: str, handler: Handler, given: dict) -> dict:
    archicad.commands_run.append(name)
    plan = archicad.interruption
    if plan is None or plan.command != name or given.get("dryRun"):
        return handler(archicad, given)
    archicad.interruption = None
    response = handler(archicad, given) if plan.after_running else None
    if plan.kind == "quit":
        archicad.quit()
        raise ArchicadQuit(name)
    archicad.open_dialog()
    archicad.no_dialog.wait()
    return response or handler(archicad, given)


def _refused(code: int, message: str) -> dict:
    return {"succeeded": False, "error": {"code": code, "message": message}}
