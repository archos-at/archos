from __future__ import annotations

import importlib.util
import sys
from functools import cache
from pathlib import Path
from tempfile import TemporaryDirectory
from types import ModuleType

from revision_diff_eval.build import Ask
from revision_diff_eval.build import Edit
from revision_diff_eval.build import Op
from revision_diff_eval.build import Spec
from revision_diff_eval.golden import Share

SOURCE = "generator"
DEV_DOCUMENT = "1ff98258-d47c-4636-9d9c-81149342c013"
GENERATOR = Path(__file__).resolve().parents[4] / "tests" / "fixtures" / "drawing_sheets" / "generate_fixture.py"
TEXT_PT = 7.0


@cache
def generator() -> ModuleType:
    spec = importlib.util.spec_from_file_location("drawing_sheets_fixture", GENERATOR)
    assert spec is not None and spec.loader is not None, GENERATOR
    module = importlib.util.module_from_spec(spec)
    sys.modules[spec.name] = module
    spec.loader.exec_module(module)
    return module


def plan() -> bytes:
    with TemporaryDirectory() as folder:
        path = Path(folder) / "EG_Grundriss_Index_C.pdf"
        generator().floor_plan(path, "C")
        return path.read_bytes()


def at(x_m: float, y_m: float) -> tuple[float, float]:
    return generator().share(x_m, y_m)


def box(x0_m: float, y0_m: float, x1_m: float, y1_m: float) -> Share:
    left, top = generator().share(x0_m, y1_m)
    right, bottom = generator().share(x1_m, y0_m)
    return left, top, round(right - left, 5), round(bottom - top, 5)


def _text(text: str, x_m: float, y_m: float) -> Op:
    return Op("add_text", 1, (text, at(x_m, y_m), TEXT_PT))


BASE = (
    _text("REI 60", 10.5, 3.72),
    _text("EI2 30", 2.70, 3.05),
    _text("±0,00", 6.50, 4.45),
    _text("+2,80", 13.0, 1.00),
    _text("-0,02", 1.00, 1.00),
)

WALL_BAD_ABSTELL = box(3.95, 0.25, 4.17, 3.55)
WINDOW_SOUTH_BUERO = box(8.95, -0.05, 11.05, 0.35)
DOOR_ABSTELL = box(4.95, 2.65, 5.85, 3.52)
STAMP_SCHLAFEN = box(12.4, 7.0, 14.4, 7.9)
STAMP_WOHNEN = box(2.6, 7.0, 4.7, 7.9)
STAMP_KUECHE = box(8.2, 7.0, 9.9, 7.9)
TEXT_EI2 = box(2.6, 2.9, 3.6, 3.25)
TEXT_LEVEL_BAD = box(0.9, 0.85, 1.7, 1.2)
DOOR_BUERO = box(8.95, 2.55, 9.95, 3.55)
PLACE_GARDEROBE = box(8.4, 4.25, 10.2, 4.8)
WHOLE_PLAN = box(-2.0, -2.0, 17.0, 10.0)


def _null(name: str, what: str, *ops: Op) -> Spec:
    return Spec(
        name=name,
        source=SOURCE,
        what=what,
        base=BASE,
        null=ops,
        marks=(
            Ask("a1", 1, "Schlafen: Fenster vergrößern?", "not_done", region=STAMP_SCHLAFEN),
            Ask("a2", 1, "Bad-Tür EI2 30 bestätigen", "not_done", region=TEXT_EI2),
        ),
    )


SPECS: tuple[Spec, ...] = (
    Spec(
        name="g01-dimension",
        source=SOURCE,
        what="A dimension of the bottom chain changed, 4,06 to 4,31",
        base=BASE,
        edits=(Edit("c1", "value_changed", "dimension", "Maß 4,06 → 4,31", Op("retext", 1, ("4,06", "4,31"))),),
        marks=(
            Ask("a1", 1, "Maß Bad bis Abstellraum auf 4,31 korrigieren", "done", on="c1"),
            Ask("a2", 1, "Schlafen: Fenster vergrößern?", "not_done", region=STAMP_SCHLAFEN),
        ),
    ),
    Spec(
        name="g02-fire-rating",
        source=SOURCE,
        what="The corridor wall's fire rating changed, REI 60 to REI 30",
        base=BASE,
        edits=(Edit("c1", "value_changed", "fire_rating", "REI 60 → REI 30", Op("retext", 1, ("REI 60", "REI 30"))),),
        marks=(
            Ask("a1", 1, "Flurwand: REI 30 genügt hier", "done", on="c1"),
            Ask("a2", 1, "Bad-Tür EI2 30 bestätigen", "not_done", region=TEXT_EI2),
        ),
    ),
    Spec(
        name="g03-level",
        source=SOURCE,
        what="A level changed, +2,80 to +2,95",
        base=BASE,
        edits=(Edit("c1", "value_changed", "level", "Kote +2,80 → +2,95", Op("retext", 1, ("+2,80", "+2,95"))),),
        marks=(
            Ask("a1", 1, "Kote auf +2,95 anheben", "done", on="c1"),
            Ask("a2", 1, "Gefälle im Bad prüfen", "not_done", region=TEXT_LEVEL_BAD),
        ),
    ),
    Spec(
        name="g04-wall-moved",
        source=SOURCE,
        what="The wall between Bad and Abstellraum moved 20 cm east (2 mm on the sheet)",
        base=BASE,
        edits=(
            Edit(
                "c1",
                "moved",
                None,
                "Wand Bad/Abstellraum 20 cm nach Osten",
                Op("move_points", 1, (WALL_BAD_ABSTELL, 2.0, 0.0)),
            ),
        ),
        marks=(
            Ask("a1", 1, "Bad 20 cm breiter: Wand verschieben", "done", on="c1"),
            Ask("a2", 1, "Küche: Möblierung fehlt", "not_done", region=STAMP_KUECHE),
        ),
    ),
    Spec(
        name="g05-door-swing-added",
        source=SOURCE,
        what="The Büro door, drawn without a leaf, got its leaf and swing",
        base=BASE,
        edits=(Edit("c1", "added", None, "Türanschlag Büro ergänzt", Op("add_swing", 1, (at(9.0, 3.5), 9.0, -90.0))),),
        marks=(Ask("a1", 1, "Tür Büro: Anschlag einzeichnen", "done", region=DOOR_BUERO),),
    ),
    Spec(
        name="g06-door-swing-removed",
        source=SOURCE,
        what="The Abstellraum door lost its leaf and swing",
        base=BASE,
        edits=(Edit("c1", "removed", None, "Türblatt Abstellraum entfernt", Op("remove", 1, (DOOR_ABSTELL,))),),
        marks=(
            Ask("a1", 1, "Abstellraum ohne Tür, nur Öffnung", "done", on="c1"),
            Ask("a2", 1, "Wohnen: Bodenbelag angeben", "not_done", region=STAMP_WOHNEN),
        ),
    ),
    Spec(
        name="g07-room-stamp-added",
        source=SOURCE,
        what="A room stamp was added in the corridor",
        base=BASE,
        edits=(
            Edit(
                "c1",
                "added",
                None,
                "Raumstempel 0.08 Garderobe",
                Op("add_stamp", 1, (("0.08 Garderobe", "4,20 m²"), at(8.6, 4.62), TEXT_PT)),
            ),
        ),
        marks=(Ask("a1", 1, "Garderobe als Raum ausweisen", "done", region=PLACE_GARDEROBE),),
    ),
    Spec(
        name="g08-window-moved",
        source=SOURCE,
        what="The Büro's south window moved 50 cm east (5 mm on the sheet)",
        base=BASE,
        edits=(
            Edit(
                "c1",
                "moved",
                None,
                "Fenster Büro 50 cm nach Osten",
                Op("move_points", 1, (WINDOW_SOUTH_BUERO, 5.0, 0.0)),
            ),
        ),
        marks=(
            Ask("a1", 1, "Fenster Büro 50 cm nach Osten schieben", "done", on="c1"),
            Ask("a2", 1, "Schlafen: Fenster vergrößern?", "not_done", region=STAMP_SCHLAFEN),
        ),
    ),
    Spec(
        name="g09-several",
        source=SOURCE,
        what="Four changes in one Fassung: a dimension, a fire rating, a level and a door swing",
        base=BASE,
        edits=(
            Edit("c1", "value_changed", "dimension", "Maß 2,80 → 3,05", Op("retext", 1, ("2,80", "3,05"))),
            Edit("c2", "value_changed", "fire_rating", "EI2 30 → EI2 60", Op("retext", 1, ("EI2 30", "EI2 60"))),
            Edit("c3", "value_changed", "level", "Kote -0,02 → -0,05", Op("retext", 1, ("-0,02", "-0,05"))),
            Edit("c4", "added", None, "Türanschlag Büro ergänzt", Op("add_swing", 1, (at(9.0, 3.5), 9.0, -90.0))),
        ),
        marks=(
            Ask("a1", 1, "Abstellraum auf 3,00 verbreitern", "look", on="c1"),
            Ask("a2", 1, "Bad-Tür auf EI2 60 erhöhen", "done", on="c2"),
            Ask("a3", 1, "Wohnen: Bodenbelag angeben", "not_done", region=STAMP_WOHNEN),
        ),
    ),
    Spec(
        name="g10-redrawn",
        source=SOURCE,
        what="The plan redrawn: every line of the building 12 mm right and 9 mm down, its texts left where they were",
        base=BASE,
        redrawn=(Op("move", 1, (WHOLE_PLAN, 12.0, 9.0)),),
        marks=(Ask("a1", 1, "Schlafen: Fenster vergrößern?", "look", region=STAMP_SCHLAFEN),),
    ),
    _null("n01-reordered", "Re-exported: each run of lines written in reverse order", Op("reorder", 1)),
    _null("n02-lines-split", "Re-exported: every straight line written as two halves", Op("split_lines", 1)),
    _null("n03-shifted", "Re-exported 3 mm right and 2 mm down on the sheet", Op("shift", 1, (3.0, 2.0))),
    _null(
        "n04-recropped",
        "Re-exported with another sheet frame: 10 mm more left, 6 mm more on top",
        Op("recrop", 1, (10.0, 6.0, 0.0, 0.0)),
    ),
    _null(
        "n05-all-at-once",
        "Re-exported reordered, split and shifted 2.5 mm left and 1.5 mm up",
        Op("reorder", 1),
        Op("split_lines", 1),
        Op("shift", 1, (-2.5, -1.5)),
    ),
)
