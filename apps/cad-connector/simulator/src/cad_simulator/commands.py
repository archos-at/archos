import time

from cad_simulator import (
    alone,
    classifying,
    composites,
    drawing,
    layer_states,
    layout_book,
    library_settings,
    model_facts,
    office_files,
    project_settings,
    reading,
    sections,
    undo_list,
    viewing,
    windows,
    zones,
)
from cad_simulator.archicad import Archicad, ArchicadQuit, CommandError
from cad_simulator.batch import BATCHABLE, Handler, execute_commands
from cad_simulator.schema_check import available_since, input_problem, output_problem

TAPIR: dict[str, Handler] = {
    **BATCHABLE,
    "ActivateLayerCombination": alone.activate_layers,
    "CaptureElementState": viewing.capture_state,
    "ChangeSelectionOfElements": viewing.change_selection,
    "ChangeWindow": viewing.change_window,
    "CreateAssociativeDimensions": drawing.create_dimensions,
    "CreateComposites": composites.create_composites,
    "DeleteAttributes": composites.delete_attributes,
    "CopyElements": alone.copy_elements,
    "ModifyColumns": alone.modify_columns,
    "ModifyDoors": alone.modify_doors,
    "SetGDLParametersOfElements": library_settings.set_parameters,
    "SaveProject": alone.save_project,
    "SetProjectInfoField": alone.set_project_info,
    "ModifyStory": project_settings.modify_story,
    "GetProjectNotes": project_settings.project_notes,
    "SetProjectNotes": project_settings.set_project_notes,
    "GetViewSettings": project_settings.view_settings,
    "SetViewSettings": project_settings.set_view_settings,
    "SetLayoutSettings": project_settings.set_layout_settings,
    "SetSuspendGroupsMode": alone.suspend_groups,
    "CreateCircles": windows.create_circles,
    "CreateHatches": windows.create_hatches,
    "CreateLabels": windows.create_labels,
    "CreateLineElements": windows.create_lines,
    "CreatePolylines": windows.create_polylines,
    "CreateTexts": windows.create_texts,
    "DeselectAll": viewing.deselect_all,
    "ExecuteAppCommand": undo_list.execute_app_command,
    "ExecuteCommands": execute_commands,
    "FilterElements": viewing.filter_elements,
    "Get3DGeometryOfElements": model_facts.geometry,
    "GetBodyMaterialsOfElements": model_facts.body_materials,
    "GetCalculationUnits": reading.calculation_units,
    "GetGDLParametersOfElements": library_settings.read_parameters,
    "GetClassificationsOfElements": classifying.of_elements,
    "GetGeoLocation": model_facts.geo_location,
    "GetIFCAttributesOfElements": model_facts.ifc_attributes,
    "GetIFCPropertiesOfElements": model_facts.ifc_properties,
    "GetIFCSpatialStructure": model_facts.spatial_structure,
    "GetIFCTypeOfElements": model_facts.ifc_types,
    "GetQuantitiesOfElements": model_facts.quantities,
    "GetSurfaces": model_facts.surfaces,
    "GetSuspendGroupsMode": lambda archicad, given: {"suspendGroups": archicad.suspends_groups},
    "Get2DBoundingBoxes": reading.bounding_boxes,
    "Get3DBoundingBoxes": reading.solid_boxes,
    "Get3DCutawayStatus": viewing.cutaway,
    "Get3DProjectionSettings": viewing.projection,
    "RebuildView": viewing.rebuild,
    "Set3DProjectionSettings": viewing.set_projection,
    "SetZoom": viewing.set_zoom,
    "SplitElements": alone.split_elements,
    "GetAddOnVersion": lambda archicad, given: {"version": archicad.tapir_version},
    "GetAllElements": sections.all_elements,
    "GetAllProperties": reading.all_properties,
    "GetAppCommands": undo_list.app_commands,
    "GetArchicadLocation": lambda archicad, given: {
        "archicadLocation": f"C:\\Program Files\\GRAPHISOFT\\Archicad {archicad.version}\\Archicad.exe"
    },
    "GetAttributesByType": reading.attributes_by_type,
    "GetConnectedElements": reading.connected_elements,
    "GetContainingDatabases": viewing.containing_databases,
    "GetCurrentViewImage": viewing.view_image,
    "GetCurrentWindowDrawingScale": drawing.drawing_scale,
    "GetCurrentWindowType": viewing.current_window,
    "GetCutPolygonsOfElements": sections.cut_polygons,
    "GetGridElements": sections.axis_lines,
    "GetSectionsAndElevationsDetails": sections.section_details,
    "GetDatabases": windows.databases,
    "GetDatabaseIdFromNavigatorItemId": layout_book.databases_of_items,
    "GetDetailsOfElements": windows.details,
    "GetDimensionData": drawing.dimension_data,
    "GetElementChangesSince": viewing.changes_since,
    "GetElementPreviewImage": viewing.element_preview,
    "GetElementTable": reading.element_table,
    "GetElementsByCriteria": sections.by_criteria,
    "GetElementsByIFCIds": reading.elements_by_ifc_ids,
    "GetElementsByType": reading.elements_by_type,
    "GetFavoritesByType": drawing.favorites_by_type,
    "GetIFCExportTranslators": viewing.translators,
    "GetLayoutSettings": layout_book.layout_settings,
    "GetModelSummary": reading.model_summary,
    "GetNavigatorItemTree": layout_book.item_tree,
    "GetProjectInfo": reading.project_info,
    "GetSelectedElements": viewing.selected_elements,
    "GetStories": reading.stories,
    "GetTypedPropertyValuesOfElements": reading.typed_property_values,
    "GetView2DTransformations": viewing.plan_views,
    "HighlightElements": viewing.highlight,
    "IFCFileOperation": viewing.ifc_file,
    "ModifyAssociativeDimensions": drawing.modify_dimensions,
    "ModifyHatches": windows.modify_hatches,
    "ModifyLabels": windows.modify_labels,
    "ModifyPolylines": windows.modify_polylines,
    "ReleaseElementState": viewing.release_state,
    "RenameNavigatorItem": layout_book.rename_item,
    "SaveCurrentWindowAsImage": viewing.save_window,
    "CreateHotlinkNodes": office_files.create_hotlinks,
    "GetHotlinks": office_files.hotlinks,
    "GetLibraryPartDetails": office_files.part_details,
    "GetPublisherSets": office_files.publisher_sets,
    "ImportFavorites": office_files.import_favorites,
    "PhotoRender": office_files.photo_render,
    "PublishPublisherSet": office_files.publish,
    "SetLibraryPartScripts": office_files.set_scripts,
    "UpdateHotlinks": office_files.update_hotlinks,
    "UpdateZones": zones.update_zones,
    "ZoomToElements": viewing.zoom,
}
OFFICIAL: dict[str, Handler] = {
    "API.GetAllPropertyNames": reading.property_names,
    "API.GetProductInfo": lambda archicad, given: {
        "version": archicad.version,
        "buildNumber": 4000 + archicad.version,
        "languageCode": "AUT",
    },
    "API.CreateViewMapFolder": alone.create_view_folder,
    "API.GetCompositeAttributes": composites.composite_attributes,
    "API.GetLayerAttributes": layer_states.read_layers,
    "API.GetAllClassificationSystems": classifying.systems,
    "API.GetDetailsOfClassificationItems": classifying.items,
    "API.GetPropertyIds": reading.property_ids,
    "API.GetAllPropertyIdsOfElements": reading.property_ids_of_elements,
    "API.IsAlive": lambda archicad, given: {"isAlive": True},
}
WRONG_MOMENT = 4001
ANSWERED_WHILE_DRAWING = ("API.IsAlive", "API.GetProductInfo")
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
    if archicad.drawing and name not in ANSWERED_WHILE_DRAWING:
        return _refused(WRONG_MOMENT, "Invalid program status (ongoing user input)")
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
    if archicad.tapir_version is None or command not in TAPIR:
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
    time.sleep(archicad.seconds_per_command)
    plan = archicad.interruption
    if plan is None or plan.command != name or given.get("dryRun"):
        return _handled(archicad, handler, given)
    archicad.interruption = None
    response = _handled(archicad, handler, given) if plan.after_running else None
    if plan.kind == "quit":
        archicad.quit()
        raise ArchicadQuit(name)
    archicad.open_dialog()
    archicad.no_dialog.wait()
    return response or _handled(archicad, handler, given)


def _handled(archicad: Archicad, handler: Handler, given: dict) -> dict:
    before = archicad.elements
    response = handler(archicad, given)
    if handler is not execute_commands:
        archicad.ask_about_hidden_stories(before)
    return response


def _refused(code: int, message: str) -> dict:
    return {"succeeded": False, "error": {"code": code, "message": message}}
