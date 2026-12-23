import threading

from cad_simulator.archicad import FLOOR_PLAN_WINDOW, Archicad, CommandError, UndoStep
from cad_simulator.building import STORIES

UNDO, REDO = ({"commandId": one, "developerId": 0, "productId": 0} for one in (769, 770))
REFUSED = -2130312312
RUNS_AFTER_SECONDS = 0.05
NAMES = {one.index: one.name.upper() for one in STORIES}


def _last(archicad: Archicad, command: dict) -> UndoStep | None:
    steps = archicad.undo_steps if command == UNDO else [step for step, _ in archicad.undone]
    return steps[-1] if steps else None


def _text(archicad: Archicad, command: dict) -> str:
    runs, disabled = ("Rückgängig", "Widerrufen") if command == UNDO else ("Erneut ausführen", "Wiederausführen")
    last = _last(archicad, command)
    return f"{runs} {last.name} / {NAMES[last.story]}" if last else disabled


def app_commands(archicad: Archicad, given: dict) -> dict:
    look = {"category": "Menu", "isChecked": False, "opensDialog": False}
    return {
        "appCommands": [
            {"appCommandId": one, "text": _text(archicad, one), "isEnabled": bool(_last(archicad, one)), **look}
            for one in (UNDO, REDO)
        ]
    }


def execute_app_command(archicad: Archicad, given: dict) -> dict:
    """Runs only what the menu names right now, and only after Archicad has answered."""
    command = given["appCommandId"]
    text = _text(archicad, command)
    if (wanted := given.get("text", text)) != text:
        reason = f"The command's menu text is '{text}' now, not '{wanted}'."
        return {"success": False, **CommandError(reason, REFUSED).as_item()}
    if not _last(archicad, command):
        return {"success": False, **CommandError("The command is disabled in the menu.", REFUSED).as_item()}
    later = threading.Timer(RUNS_AFTER_SECONDS, _run, (archicad, command))
    later.daemon = True
    later.start()
    return {"success": True}


def _run(archicad: Archicad, command: dict) -> None:
    with archicad.main_thread:
        step = archicad.undo() if command == UNDO else archicad.redo()
        archicad.window, archicad.active_story = FLOOR_PLAN_WINDOW, step.story
