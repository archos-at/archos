from __future__ import annotations

from dataclasses import dataclass

from revision_diff_eval.build import Ask
from revision_diff_eval.build import Edit
from revision_diff_eval.build import Op
from revision_diff_eval.build import Spec


@dataclass(frozen=True)
class Source:
    key: str
    dev_document: str
    file: str
    what: str


SOURCES: tuple[Source, ...] = (
    Source(
        "basement",
        "fde360e2-f34f-41ab-b0c2-bb50280f7b46",
        "basement-fde360e2.pdf",
        "A 1:50 basement on A1, one technical room; texts split into many runs",
    ),
    Source(
        "archicad",
        "b6626f46-a527-452b-82fd-157629d8e124",
        "archicad-b6626f46.pdf",
        "An ArchiCAD export, three floor plans at 1:100 on A3, filled walls, exploded dashes",
    ),
)

BASEMENT_BASE = (Op("add_text", 1, ("REI 90", (0.640, 0.303), 9.0)),)
B_LEVEL_CENTRE = (0.665, 0.415, 0.035, 0.012)
B_LEVEL_TOP = (0.800, 0.326, 0.010, 0.012)
B_DIMENSION = (0.687, 0.320, 0.008, 0.007)
B_WALL_PIECE = (0.625, 0.385, 0.015, 0.07)
B_BOILER = (0.722, 0.494, 0.022, 0.028)
B_PUMP = (0.715, 0.428, 0.032, 0.036)
B_FIRE = (0.636, 0.296, 0.03, 0.01)
B_EMPTY_WEST = (0.60, 0.48, 0.03, 0.03)
B_KANAL = (0.592, 0.537, 0.02, 0.01)

ARCHICAD_BASE = (
    Op("add_text", 1, ("EI2 30", (0.383, 0.700), 7.0)),
    Op("add_text", 1, ("REI 90", (0.515, 0.800), 7.0)),
    Op("add_text", 1, ("-2,85", (0.300, 0.800), 7.0)),
    Op("add_text", 2, ("±0,00", (0.300, 0.800), 7.0)),
)
A_PARTITION = (0.350, 0.680, 0.012, 0.162)
A_DOOR_2 = (0.391, 0.6225, 0.026, 0.0410)
A_WINDOW_2 = (0.386, 0.836, 0.038, 0.028)
A_SIZE_135 = (0.403, 0.871, 0.011, 0.020)
A_STAMP_2 = (0.393, 0.745, 0.012, 0.016)
A_STAMP_3 = (0.300, 0.745, 0.012, 0.016)
A_FIRE = (0.380, 0.690, 0.025, 0.014)
A_LEVEL = (0.296, 0.790, 0.025, 0.014)
A_EMPTY_WEST = (0.16, 0.74, 0.06, 0.06)
A_SKYLIGHT_3 = (0.674, 0.552, 0.036, 0.013)


def _nulls(source: str, base: tuple[Op, ...], pages: int, marks: tuple[Ask, ...]) -> tuple[Spec, ...]:
    every = range(1, pages + 1)
    return (
        Spec(
            f"{source}-n01-reordered",
            source,
            "Re-exported: runs of lines in reverse order",
            base=base,
            null=tuple(Op("reorder", p) for p in every),
            marks=marks,
        ),
        Spec(
            f"{source}-n02-lines-split",
            source,
            "Re-exported: every straight line as two halves",
            base=base,
            null=tuple(Op("split_lines", p) for p in every),
            marks=marks,
        ),
        Spec(
            f"{source}-n03-shifted",
            source,
            "Re-exported 3 mm right and 2 mm down",
            base=base,
            null=tuple(Op("shift", p, (3.0, 2.0)) for p in every),
            marks=marks,
        ),
        Spec(
            f"{source}-n04-recropped",
            source,
            "Re-exported with another frame: 10 mm more left, 6 mm on top",
            base=base,
            null=tuple(Op("recrop", p, (10.0, 6.0, 0.0, 0.0)) for p in every),
            marks=marks,
        ),
        Spec(
            f"{source}-n05-all-at-once",
            source,
            "Re-exported reordered, split, shifted 2.5 mm left, 1.5 mm up",
            base=base,
            null=tuple(
                op for p in every for op in (Op("reorder", p), Op("split_lines", p), Op("shift", p, (-2.5, -1.5)))
            ),
            marks=marks,
        ),
    )


BASEMENT: tuple[Spec, ...] = (
    Spec(
        "basement-b01-dimension",
        "basement",
        "Dimension 4.74 → 4.99",
        base=BASEMENT_BASE,
        edits=(
            Edit("c1", "value_changed", "dimension", "Maß 4.74 → 4.99", Op("retext", 1, (".74", ".99", B_DIMENSION))),
        ),
        marks=(
            Ask("a1", 1, "Raumbreite 4.99 einhalten", "done", on="c1"),
            Ask("a2", 1, "Boiler-Standort klären", "not_done", region=B_BOILER),
        ),
    ),
    Spec(
        "basement-b02-level",
        "basement",
        "Floor level -2.65 → -2.80",
        base=BASEMENT_BASE,
        edits=(
            Edit("c1", "value_changed", "level", "Kote -2.65 → -2.80", Op("retext", 1, (".65", ".80", B_LEVEL_CENTRE))),
        ),
        marks=(Ask("a1", 1, "Bodenkote auf -2.80 absenken", "done", on="c1"),),
    ),
    Spec(
        "basement-b03-level-turned",
        "basement",
        "A turned level, OK Br. -0.75 → -0.60",
        base=BASEMENT_BASE,
        edits=(
            Edit("c1", "value_changed", "level", "OK Br. -0.75 → -0.60", Op("retext", 1, (".75", ".60", B_LEVEL_TOP))),
        ),
        marks=(
            Ask("a1", 1, "Brüstung höher setzen, -0.60", "done", on="c1"),
            Ask("a2", 1, "Wärmepumpe: Schallschutz?", "not_done", region=B_PUMP),
        ),
    ),
    Spec(
        "basement-b04-fire-rating",
        "basement",
        "Fire rating REI 90 → REI 60",
        base=BASEMENT_BASE,
        edits=(
            Edit(
                "c1", "value_changed", "fire_rating", "REI 90 → REI 60", Op("retext", 1, ("REI 90", "REI 60", B_FIRE))
            ),
        ),
        marks=(Ask("a1", 1, "Nordwand REI 60 reicht", "done", on="c1"),),
    ),
    Spec(
        "basement-b05-wall-moved",
        "basement",
        "A free-standing wall piece moved 10 cm (2 mm)",
        base=BASEMENT_BASE,
        edits=(Edit("c1", "moved", None, "Wandscheibe 10 cm nach Osten", Op("move", 1, (B_WALL_PIECE, 2.0, 0.0))),),
        marks=(
            Ask("a1", 1, "Wandscheibe 10 cm verschieben", "done", on="c1"),
            Ask("a2", 1, "Boiler-Standort klären", "not_done", region=B_BOILER),
        ),
    ),
    Spec(
        "basement-b06-equipment-removed",
        "basement",
        "The boiler and its label were taken out",
        base=BASEMENT_BASE,
        edits=(Edit("c1", "removed", None, "Boiler entfernt", Op("remove", 1, (B_BOILER, (1, 2)))),),
        marks=(Ask("a1", 1, "Boiler entfällt", "done", on="c1"),),
    ),
    Spec(
        "basement-b07-equipment-moved",
        "basement",
        "The heat pump moved 30 cm down the sheet (6 mm)",
        base=BASEMENT_BASE,
        edits=(Edit("c1", "moved", None, "Wärmepumpe 30 cm verschoben", Op("move", 1, (B_PUMP, 0.0, 6.0, (1, 2)))),),
        marks=(Ask("a1", 1, "Wärmepumpe Richtung Boiler rücken", "done", on="c1"),),
    ),
    Spec(
        "basement-b08-room-stamp",
        "basement",
        "A room stamp was added",
        base=BASEMENT_BASE,
        edits=(
            Edit(
                "c1",
                "added",
                None,
                "Raumstempel Technik",
                Op("add_stamp", 1, (("Technik", "ZF: 9.8m2"), (0.605, 0.495), 9.0)),
            ),
        ),
        marks=(Ask("a1", 1, "Bereich als Technik bezeichnen", "done", region=B_EMPTY_WEST),),
    ),
    Spec(
        "basement-b09-door-swing-added",
        "basement",
        "A door leaf and swing were drawn in",
        base=BASEMENT_BASE,
        edits=(Edit("c1", "added", None, "Tür ergänzt", Op("add_swing", 1, ((0.600, 0.545), 18.0, 0.0))),),
        marks=(Ask("a1", 1, "Kanalisation: Revisionsöffnung?", "look", region=B_KANAL),),
    ),
    *_nulls("basement", BASEMENT_BASE, 1, (Ask("a1", 1, "Boiler-Standort klären", "not_done", region=B_BOILER),)),
)

ARCHICAD: tuple[Spec, ...] = (
    Spec(
        "archicad-a01-partition-moved",
        "archicad",
        "The partition between rooms 3 and 2 moved 50 cm (5 mm)",
        base=ARCHICAD_BASE,
        edits=(Edit("c1", "moved", None, "Trennwand 3/2 50 cm nach Osten", Op("move", 1, (A_PARTITION, 5.0, 0.0))),),
        marks=(
            Ask("a1", 1, "Raum 2 schmaler, Wand versetzen", "done", on="c1"),
            Ask("a2", 1, "Raum 3: Nutzung klären", "not_done", region=A_STAMP_3),
        ),
    ),
    Spec(
        "archicad-a02-door-swing-removed",
        "archicad",
        "Room 2's door lost its leaf and swing",
        base=ARCHICAD_BASE,
        edits=(Edit("c1", "removed", None, "Türblatt Raum 2 entfernt", Op("remove", 1, (A_DOOR_2,))),),
        marks=(Ask("a1", 1, "Raum 2 ohne Türblatt", "done", on="c1"),),
    ),
    Spec(
        "archicad-a03-window-moved",
        "archicad",
        "Room 2's window moved 40 cm east (4 mm)",
        base=ARCHICAD_BASE,
        edits=(
            Edit("c1", "moved", None, "Fenster Raum 2 40 cm nach Osten", Op("move_points", 1, (A_WINDOW_2, 4.0, 0.0))),
        ),
        marks=(Ask("a1", 1, "Fenster mittig setzen", "done", on="c1"),),
    ),
    Spec(
        "archicad-a04-window-size",
        "archicad",
        "A window's size label 135 → 150",
        base=ARCHICAD_BASE,
        edits=(
            Edit(
                "c1", "value_changed", "dimension", "Fensterhöhe 135 → 150", Op("retext", 1, ("135", "150", A_SIZE_135))
            ),
        ),
        marks=(
            Ask("a1", 1, "Fenster Raum 2 höher, 150", "done", on="c1"),
            Ask("a2", 1, "Raum 3: Nutzung klären", "not_done", region=A_STAMP_3),
        ),
    ),
    Spec(
        "archicad-a05-fire-rating",
        "archicad",
        "Room 2's door rating EI2 30 → EI2 60",
        base=ARCHICAD_BASE,
        edits=(
            Edit(
                "c1", "value_changed", "fire_rating", "EI2 30 → EI2 60", Op("retext", 1, ("EI2 30", "EI2 60", A_FIRE))
            ),
        ),
        marks=(
            Ask("a1", 1, "Tür Raum 2: EI2 60 verlangt", "done", on="c1"),
            Ask("a2", 1, "Stiegenhaus REI 90 bestätigen", "not_done", region=(0.510, 0.79, 0.03, 0.014)),
        ),
    ),
    Spec(
        "archicad-a06-level",
        "archicad",
        "A level -2,85 → -2,70",
        base=ARCHICAD_BASE,
        edits=(
            Edit("c1", "value_changed", "level", "Kote -2,85 → -2,70", Op("retext", 1, ("-2,85", "-2,70", A_LEVEL))),
        ),
        marks=(Ask("a1", 1, "Fußbodenkote auf -2,70 heben", "done", on="c1"),),
    ),
    Spec(
        "archicad-a07-room-stamp",
        "archicad",
        "A room number and name were added",
        base=ARCHICAD_BASE,
        edits=(
            Edit(
                "c1", "added", None, "Raumstempel 15 Archiv", Op("add_stamp", 1, (("15", "Archiv"), (0.18, 0.77), 9.0))
            ),
        ),
        marks=(Ask("a1", 1, "Fläche als Archiv ausweisen", "done", region=A_EMPTY_WEST),),
    ),
    Spec(
        "archicad-a08-door-swing-added",
        "archicad",
        "A door leaf and swing drawn at the stair head",
        base=ARCHICAD_BASE,
        edits=(
            Edit("c1", "added", None, "Tür am Stiegenkopf ergänzt", Op("add_swing", 1, ((0.4905, 0.622), 9.0, 0.0))),
        ),
        marks=(Ask("a1", 1, "Raum 2: Fenster prüfen", "not_done", region=A_WINDOW_2),),
    ),
    Spec(
        "archicad-a09-label-page-3",
        "archicad",
        "On page 3, a label Oberlicht → Lichtband",
        base=ARCHICAD_BASE,
        edits=(
            Edit(
                "c1",
                "value_changed",
                None,
                "Oberlicht → Lichtband",
                Op("retext", 3, ("Oberlicht", "Lichtband", A_SKYLIGHT_3)),
            ),
        ),
        marks=(Ask("a1", 3, "Oberlicht als Lichtband ausführen", "done", on="c1"),),
    ),
    *_nulls("archicad", ARCHICAD_BASE, 3, (Ask("a1", 1, "Raum 3: Nutzung klären", "not_done", region=A_STAMP_3),)),
)

SPECS: tuple[Spec, ...] = (*BASEMENT, *ARCHICAD)
