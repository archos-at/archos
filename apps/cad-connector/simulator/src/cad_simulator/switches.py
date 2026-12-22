from collections.abc import Callable

from cad_simulator.archicad import Archicad, Interruption, Project
from cad_simulator.building import FIRST_DOOR
from cad_simulator.drawing import draw_ground_floor


def _guid(archicad: Archicad, name: str) -> str:
    if name.upper() in archicad.elements:
        return name.upper()
    named = [one.guid for one in archicad.elements.values() if one.element_id == name]
    if not named:
        raise ValueError(f"No element has the guid or Element ID {name}.")
    return named[0]


def _select(archicad: Archicad, *names: str) -> None:
    archicad.person_selects(*(_guid(archicad, one) for one in names))


def _edit(archicad: Archicad, name: str = FIRST_DOOR, height: str = "2.4") -> None:
    archicad.person_edits(_guid(archicad, name), height=float(height))


def _hide(archicad: Archicad, name: str) -> None:
    archicad.person_hides(_guid(archicad, name))


def _undo(archicad: Archicad) -> None:
    archicad.undo()


def _dialog(archicad: Archicad, state: str) -> None:
    archicad.open_dialog() if state == "on" else archicad.close_dialog()


def _interrupt(archicad: Archicad, kind: str, command: str = "ExecuteCommands", moment: str = "after") -> None:
    if kind not in ("quit", "dialog") or moment not in ("before", "after"):
        raise ValueError("Say quit or dialog, the command, then before or after.")
    archicad.interruption = Interruption(command, kind, after_running=moment == "after")


def _drawing(archicad: Archicad, state: str) -> None:
    archicad.person_draws() if state == "on" else archicad.person_finishes_drawing()


def _window(archicad: Archicad, kind: str) -> None:
    archicad.window = kind


def _refuse(archicad: Archicad, *windows: str) -> None:
    archicad.refused_windows = windows


def _slow(archicad: Archicad, milliseconds: str) -> None:
    archicad.seconds_per_command = float(milliseconds) / 1000


def _story(archicad: Archicad, index: str) -> None:
    archicad.window, archicad.active_story = "FloorPlan", int(index)


def _answer(archicad: Archicad, choice: str) -> None:
    if choice not in ("continue", "undo"):
        raise ValueError("Say continue or undo.")
    archicad.person_continues() if choice == "continue" else archicad.person_takes_back()


def _tapir(archicad: Archicad, version: str) -> None:
    archicad.tapir_version = None if version == "none" else version


def _open(archicad: Archicad, name: str, kind: str = "solo") -> None:
    archicad.person_opens(Project(name, f"C:\\Projekte\\{name}.pln", kind))


def _draw(archicad: Archicad) -> None:
    with archicad.main_thread:
        draw_ground_floor(archicad)


SWITCHES: dict[str, Callable[..., None]] = {
    "answer": _answer,
    "dialog": _dialog,
    "draw": _draw,
    "drawing": _drawing,
    "edit": _edit,
    "hide": _hide,
    "interrupt": _interrupt,
    "open": _open,
    "quit": lambda archicad: archicad.quit(),
    "refuse": _refuse,
    "select": _select,
    "slow": _slow,
    "story": _story,
    "tapir": _tapir,
    "undo": _undo,
    "window": _window,
}


def turn(archicad: Archicad, name: str, arguments: list[str]) -> dict:
    if name != "state":
        if name not in SWITCHES:
            raise ValueError(f"There is no switch {name}. Known: state, {', '.join(SWITCHES)}.")
        SWITCHES[name](archicad, *arguments)
    return {
        "version": archicad.version,
        "tapirVersion": archicad.tapir_version,
        "project": archicad.project.name,
        "elements": len(archicad.elements),
        "selection": list(archicad.selection),
        "highlighted": len(archicad.highlight.colors),
        "undoSteps": [step.name for step in archicad.undo_steps],
        "dialogOpen": not archicad.no_dialog.is_set(),
        "drawing": archicad.drawing,
        "questionOpen": archicad.question_open,
        "window": archicad.window,
        "story": archicad.active_story,
        "busySeconds": archicad.busy_seconds,
        "schemaProblems": archicad.schema_problems[:20],
    }
