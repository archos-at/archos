import threading
from collections import deque
from dataclasses import dataclass, field, replace
from typing import Any, Literal

from cad_simulator.attributes import PLINTH, PROFILE_SIZE
from cad_simulator.building import Element, apartment_building
from cad_simulator.layer_states import shown_layers
from cad_simulator.layouts import Layout, layout_book
from cad_simulator.schema_check import TAPIR_VERSION

FIRST_VERSION, LAST_VERSION = 25, 30
FLOOR_PLAN = "D5D16DD4-093F-4674-895D-410D634D8C7E"
MODEL_3D = "F6A45617-C97C-44C8-9B98-25DBF98C35F3"
BAD_PARAMETERS, BAD_ELEMENT = -2130313215, -2130313114
FLOOR_PLAN_WINDOW = "FloorPlan"
PLACE_FIELDS = ("begCoordinate", "endCoordinate", "zCoordinate", "centerOffset", "stampPosition", "polygonOutline")


class CommandError(Exception):
    def __init__(self, message: str, code: int = BAD_PARAMETERS) -> None:
        super().__init__(message)
        self.message = message
        self.code = code

    def as_item(self) -> dict:
        return {"error": {"code": self.code, "message": self.message}}


class ArchicadQuit(Exception):
    pass


@dataclass(frozen=True)
class Project:
    name: str = "Wohnhaus Lindengasse"
    path: str = "C:\\Projekte\\Lindengasse\\Wohnhaus Lindengasse.pln"
    kind: str = "solo"


@dataclass(frozen=True)
class UndoStep:
    name: str
    before: dict[str, Element]
    story: int = 0


@dataclass(frozen=True)
class Highlight:
    colors: dict[str, tuple[int, ...]] = field(default_factory=dict)
    others: tuple[int, ...] | None = None


@dataclass(frozen=True)
class Interruption:
    command: str
    kind: Literal["quit", "dialog"]
    after_running: bool


@dataclass(frozen=True)
class WallTool:
    """What the person last set for the Wall tool; a new wall takes whatever is not named from it."""

    structure: str = "Profile"
    attribute: int = PLINTH
    thickness: float = PROFILE_SIZE[PLINTH][0]
    height: float = 2.75


PERSONS_CAMERA = {
    "cameraPosition": {"x": 60.0, "y": 5.0, "z": 2.0},
    "targetPosition": {"x": 80.0, "y": 5.0, "z": 2.0},
    "distance": 20.0,
    "azimuth": 180.0,
    "viewCone": 60.0,
    "rollAngle": 0.0,
    "isTwoPointPersp": False,
}


@dataclass
class Archicad:
    version: int = LAST_VERSION
    tapir_version: str | None = TAPIR_VERSION
    project: Project = field(default_factory=Project)
    elements: dict[str, Element] = field(default_factory=apartment_building)
    layouts: dict[str, Layout] = field(default_factory=layout_book)
    windows: dict[str, Any] = field(default_factory=dict)
    axes: dict[str, tuple] = field(default_factory=dict)
    selection: tuple[str, ...] = ()
    highlight: Highlight = field(default_factory=Highlight)
    window: str = "3DModel"
    wall_tool: WallTool = field(default_factory=WallTool)
    active_story: int = 0
    keeps_its_window: bool = False
    refused_windows: tuple[str, ...] = ()
    seconds_per_command: float = 0.0
    cut_away: frozenset[str] = frozenset()
    drawing: bool = False
    question_open: bool = False
    questions_asked: int = 0
    made_composites: dict[str, dict] = field(default_factory=dict)
    gdl_parameters: dict[str, dict] = field(default_factory=dict)
    project_info: dict[str, str] = field(default_factory=dict)
    view_folders: dict[str, str] = field(default_factory=dict)
    story_changes: dict[int, dict] = field(default_factory=dict)
    layout_changes: dict[str, dict] = field(default_factory=dict)
    view_settings: dict[str, dict] = field(default_factory=dict)
    project_notes: dict[str, str] = field(default_factory=dict)
    layer_combination: str | None = None
    office_files: Any = None
    undo_steps: list[UndoStep] = field(default_factory=list)
    undone: list[tuple[UndoStep, dict[str, Element]]] = field(default_factory=list)
    zone_updates: list[tuple[str, ...]] = field(default_factory=list)
    saves: list[str] = field(default_factory=list)
    areas_kept: dict[str, float] = field(default_factory=dict)
    captured: dict[str, dict[str, int]] = field(default_factory=dict)
    restless: set[str] = field(default_factory=set)
    groups: list[set[str]] = field(default_factory=list)
    suspends_groups: bool = True
    layer_states: dict[int, dict] = field(default_factory=shown_layers)
    layers_after_renaming: dict[int, dict] = field(default_factory=dict)
    zoomed_to: tuple[str, ...] = ()
    image_files: list[str] = field(default_factory=list)
    areas: dict[str, dict[str, float]] = field(default_factory=dict)
    camera: dict[str, Any] = field(default_factory=lambda: dict(PERSONS_CAMERA))
    drawn_camera: dict[str, Any] = field(default_factory=lambda: dict(PERSONS_CAMERA))
    is_perspective: bool = True
    checks_schemas: bool = True
    demo_mode: bool = False
    running: bool = True
    interruption: Interruption | None = None
    commands_run: deque[str] = field(default_factory=lambda: deque(maxlen=5000))
    busy_seconds: float = 0.0
    schema_problems: list[str] = field(default_factory=list)
    main_thread: Any = field(default_factory=threading.RLock)
    no_dialog: threading.Event = field(default_factory=threading.Event)

    def __post_init__(self) -> None:
        self.no_dialog.set()

    def element(self, guid: str) -> Element:
        found = self.elements.get(guid.upper())
        if found is None:
            raise CommandError("The element does not exist in the project.", BAD_ELEMENT)
        return found

    def element_here(self, guid: str) -> Element:
        found = self.element(guid)
        if found.window not in (FLOOR_PLAN_WINDOW, self.window):
            raise CommandError("The element is in another database than the current one. Activate its window first.")
        return found

    @property
    def plan_area(self) -> dict[str, float] | None:
        return self.areas.get(FLOOR_PLAN_WINDOW)

    @plan_area.setter
    def plan_area(self, area: dict[str, float] | None) -> None:
        self.areas = {} if area is None else {**self.areas, FLOOR_PLAN_WINDOW: area}

    def put(self, element: Element) -> None:
        self.elements = {**self.elements, element.guid: element}

    def remove_all(self, guids: set[str]) -> None:
        self.elements = {guid: one for guid, one in self.elements.items() if guid not in guids}
        self.selection = tuple(guid for guid in self.selection if guid not in guids)

    def undoable(self, name: str, before: dict[str, Element]) -> None:
        if before is not self.elements:
            self.undo_steps.append(UndoStep(name, before, self.active_story))
            self.undone = []

    def undo(self) -> UndoStep:
        step = self.undo_steps.pop()
        self.undone.append((step, self.elements))
        given_back = [guid for guid, one in step.before.items() if self.elements.get(guid) != one]
        self.elements, self.selection = step.before, tuple(given_back)
        return step

    def redo(self) -> UndoStep:
        step, self.elements = self.undone.pop()
        self.undo_steps.append(step)
        return step

    def person_edits(self, guid: str, **details: Any) -> None:
        with self.main_thread:
            before = self.elements
            self.put(self.element(guid).with_details(**details))
            self.undoable("Person", before)

    def person_sets(self, guid: str, property_guid: str, value: Any) -> None:
        with self.main_thread:
            before = self.elements
            self.put(self.element(guid).with_value(property_guid, value))
            self.undoable("Person", before)

    def person_selects(self, *guids: str) -> None:
        with self.main_thread:
            self.selection = tuple(guid.upper() for guid in guids if guid.upper() in self.elements)

    def person_hides(self, guid: str) -> None:
        with self.main_thread:
            self.put(replace(self.element(guid), hidden=True))

    def person_draws(self) -> None:
        with self.main_thread:
            self.drawing = True

    def person_finishes_drawing(self) -> None:
        self.drawing = False

    def person_opens(self, project: Project) -> None:
        with self.main_thread:
            self.project = project
            self.elements, self.layouts = apartment_building(), layout_book()
            self.selection, self.captured, self.undo_steps = (), {}, []

    def open_dialog(self) -> None:
        self.no_dialog.clear()

    def ask_about_hidden_stories(self, before: dict[str, Element]) -> None:
        """Elements put on a story the floor plan does not show: [Undo] [Continue], and no answer until then."""
        hidden = (one for one in self.elements.values() if one.story != self.active_story)
        if self.window != FLOOR_PLAN_WINDOW or all(_place(one) == _place(before.get(one.guid)) for one in hidden):
            return
        self.open_dialog()
        self.question_open, self.questions_asked = True, self.questions_asked + 1
        self.no_dialog.wait()
        if self.question_open:
            self.elements, self.question_open = before, False
            self.undo_steps = [one for one in self.undo_steps if one.before is not before]

    def person_continues(self) -> None:
        self.question_open = False
        self.no_dialog.set()

    def person_takes_back(self) -> None:
        self.no_dialog.set()

    def close_dialog(self) -> None:
        self.person_continues()

    def quit(self) -> None:
        self.running = False
        self.no_dialog.set()


def _place(element: Element | None) -> tuple | None:
    if element is None:
        return None
    return element.story, *(element.details.get(name) for name in PLACE_FIELDS)
