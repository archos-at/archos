import threading

from cad_simulator.archicad import FLOOR_PLAN_WINDOW, Archicad, CommandError
from cad_simulator.building import STORIES

UNDO = {"commandId": 769, "developerId": 0, "productId": 0}
REFUSED = -2130312312
RUNS_AFTER_SECONDS = 0.05
NAMES = {one.index: one.name.upper() for one in STORIES}


def _text(archicad: Archicad) -> str:
    last = archicad.undo_steps[-1] if archicad.undo_steps else None
    return f"Rückgängig {last.name} / {NAMES[last.story]}" if last else "Widerrufen"


def app_commands(archicad: Archicad, given: dict) -> dict:
    look = {"category": "Menu", "isEnabled": bool(archicad.undo_steps), "isChecked": False, "opensDialog": False}
    return {"appCommands": [{"appCommandId": UNDO, "text": _text(archicad), **look}]}


def execute_app_command(archicad: Archicad, given: dict) -> dict:
    """Undoes only what the menu names right now, and only after Archicad has answered."""
    text = _text(archicad)
    if (wanted := given.get("text", text)) != text:
        reason = f"The command's menu text is '{text}' now, not '{wanted}'."
        return {"success": False, **CommandError(reason, REFUSED).as_item()}
    if not archicad.undo_steps:
        return {"success": False, **CommandError("The command is disabled in the menu.", REFUSED).as_item()}
    later = threading.Timer(RUNS_AFTER_SECONDS, _undo, (archicad,))
    later.daemon = True
    later.start()
    return {"success": True}


def _undo(archicad: Archicad) -> None:
    with archicad.main_thread:
        story = archicad.undo_steps[-1].story
        archicad.undo()
        archicad.window, archicad.active_story = FLOOR_PLAN_WINDOW, story
