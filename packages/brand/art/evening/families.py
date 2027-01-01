from __future__ import annotations

import math

from furnishing import AMBER
from furnishing import GOLD
from furnishing import SKINS
from furnishing import SOFT
from furnishing import TAU
from furnishing import WARM
from furnishing import D
from furnishing import H
from furnishing import dressed
from furnishing import flat
from furnishing import glow
from furnishing import wave
from mathutils import Vector
from people import Pose
from people import sitting


def stars(r, t):
    r.wall("navy")
    r.light(AMBER, 80)
    r.picture(2.1, 1.3, 0.7, 0.9, "mustard")
    a = Vector((1.25, -0.95, 1.38))
    for dx, dy in ((-0.28, 0.1), (0.28, 0.1), (0, -0.25)):
        r.stick((a.x, a.y, 1.3), (a.x + dx, a.y + dy, 0), 0.016, "oak")
    r.stick((a.x + 0.34, a.y + 0.1, 1.16), (a.x - 0.52, a.y - 0.1, 1.78), 0.055, "white")
    r.who(
        1.82,
        -0.8,
        -75,
        1.24,
        Pose(lean=10, hands=((-0.1, 0.34, 1.02), (0.12, 0.34, 1.05)), nod=-6 + 7 * wave(t, 2)),
        dressed("fair", "blond", "red"),
        z=0.12,
    )
    r.who(
        2.45,
        -0.75,
        -60,
        1.82,
        Pose(hands=((-0.14, 0.38 + 0.07 * wave(t), 1.66 + 0.12 * wave(t)), (0.27, 0.05, 0.85)), nod=-16),
        dressed("fair", "chestnut", "sand", "navy"),
    )


def baby(r, t):
    r.wall("sky")
    r.light(AMBER, 62)
    for x in (2.0, 2.9):
        for z in (0.35, 0.85):
            r.stick((x, 1.3, z), (x, 2.0, z), 0.016, "white")
    for z in (0.35, 0.85):
        r.stick((2.0, 1.3, z), (2.9, 1.3, z), 0.016, "white")
    for i in range(10):
        r.stick((2.0 + i * 0.1, 1.3, 0.35), (2.0 + i * 0.1, 1.3, 0.85), 0.008, "white")
    for i, of in enumerate(("mustard", "rose", "cream", "teal")):
        a = TAU * i / 4 + 0.7 * wave(t)
        r.stick((2.45 + 0.2 * math.cos(a), 1.6 + 0.2 * math.sin(a), 1.62), (2.45, 1.6, 1.85), 0.004, "black")
        r.ball((2.45 + 0.2 * math.cos(a), 1.6 + 0.2 * math.sin(a), 1.58), 0.05, of)
    r.stick((2.45, 1.6, 1.85), (2.45, 1.6, H), 0.005, "black")
    s, x = 7 * wave(t), 1.15 + 0.07 * wave(t)
    r.who(
        x,
        0.6,
        12,
        1.70,
        Pose(
            sway=s * 0.6,
            hands=((0.06, 0.26, 1.12), (-0.02, 0.27, 1.02)),
            nod=22,
            tilt=10,
            elbows=((-0.9, 0, -1), (0.9, 0, -1)),
        ),
        dressed("light", "chestnut", "cream", "plum", "long"),
    )
    r.ball((x + 0.02, 0.28, 1.17), 0.1, "white", (1.9, 1, 1))
    r.ball((x + 0.19, 0.27, 1.24), 0.068, flat("skin fair", SKINS["fair"]))


def dinner(r, t):
    r.light(GOLD, 70)
    r.pendant(1.56, 1.1, 1.62, "brick", 0.26)
    r.picture(1.05, 1.45, 1.0, 0.7, "mustard")
    for x, y, f in ((0.5, 1.1, 90), (2.62, 1.1, -90), (1.18, 1.72, 0), (1.95, 1.72, 0)):
        r.chair(x, y, f)
    r.table(0.78, 2.34, 0.78, 1.48)
    u, v = max(0, wave(t)), max(0, wave(t, 1, 0.5))
    r.who(
        0.52,
        1.1,
        90,
        1.80,
        sitting(hands=((-0.16, 0.42, 0.80), (0.14, 0.40 - 0.10 * u, 0.82 + 0.36 * u)), lean=6, nod=6),
        dressed("brown", "dark", "cream", "denim"),
    )
    r.who(
        2.60,
        1.1,
        -90,
        1.70,
        sitting(hands=((-0.12, 0.44, 0.82), (0.14, 0.42, 0.82)), nod=4 + 6 * wave(t, 2), look=-14),
        dressed("tan", "dark", "teal", "teal", "bun"),
    )
    r.who(
        1.18,
        1.74,
        0,
        1.22,
        sitting(0.62, hands=((-0.2, 0.44, 1.02), (0.16, 0.34, 1.02 + 0.26 * v)), look=22 * wave(t)),
        dressed("brown", "dark", "red"),
    )
    r.who(
        1.95,
        1.74,
        0,
        1.08,
        sitting(
            0.70,
            hands=((-0.24, 0.42, 1.18 + 0.2 * abs(wave(t, 2))), (0.24, 0.42, 1.18 + 0.2 * abs(wave(t, 2, 0.25)))),
            tilt=8 * wave(t),
        ),
        dressed("tan", "dark", "mustard", style="tail"),
    )
    r.ball((1.55, 1.1, 0.80), 0.13, "white", (1.2, 1.2, 0.6))
    r.ball((1.55, 1.1, 0.86), 0.09, "brick", (1.2, 1.2, 0.6))
    for x, y in ((1.0, 1.1), (2.1, 1.1), (1.2, 1.32), (1.95, 1.32)):
        r.ball((x, y, 0.752), 0.1, "white", (1, 1, 0.1))


def jumping(r, t):
    r.wall("teal")
    r.light(WARM, 90)
    r.picture(0.35, 1.7, 0.5, 0.5, "red")
    r.box((0.45, 0.55, 0.12), (2.75, 1.55, 0.42), "oak", 0.02)
    r.box((0.5, 0.58, 0.40), (2.7, 1.5, 0.60), "white", 0.07)
    r.box((0.42, 0.55, 0.1), (0.5, 1.55, 1.0), "oak", 0.02)
    r.ball((0.78, 0.95, 0.68), 0.2, "rose", (0.8, 1.5, 0.5))
    for i, (x, tall, wears) in enumerate(
        (
            (1.35, 1.22, dressed("light", "ginger", "mustard", "navy", "tail")),
            (2.15, 1.05, dressed("light", "ginger", "sky", "red")),
        )
    ):
        p = (3 * t + i * 0.5) % 1
        high = 4 * p * (1 - p)
        r.who(
            x,
            1.0,
            (15, -15)[i],
            tall,
            Pose(
                hips=0.88 - 0.10 * (high < 0.25) * (1 - high * 4),
                hands=((-0.48, 0.1, 1.15 + 0.62 * high), (0.48, 0.1, 1.15 + 0.62 * high)),
                elbows=((-1, 0, -0.5), (1, 0, -0.5)),
                feet=((-0.14, -0.12 * high, 0.05 + 0.14 * high), (0.14, 0.06 * high, 0.05 + 0.12 * high)),
            ),
            wears,
            z=0.60 + 0.36 * high,
        )


def cook(r, t):
    r.light(SOFT, 92)
    r.box((0.2, 1.5, 0), (2.95, 2.1, 0.9), "sage")
    r.box((0.17, 1.46, 0.9), (2.98, 2.12, 0.94), "white")
    r.box((0.2, D - 0.4, 1.5), (2.95, D - 0.06, 2.2), "sage")
    for i in range(3):
        r.stick((0.65 + i * 0.3, 1.9, 1.75), (0.65 + i * 0.3, 1.9, 2.0), 0.008, "black")
        r.ball((0.65 + i * 0.3, 1.9, 1.68), 0.1, ("brick", "black", "mustard")[i], (1, 0.5, 0.9))
    r.stick((0.55, 1.9, 2.0), (1.35, 1.9, 2.0), 0.01, "black")
    r.stick((2.0, 1.72, 0.95), (2.0, 1.72, 1.12), 0.15, "brick")
    a = TAU * 2 * t
    hx, hy = 0.07 * math.cos(a), 0.05 * math.sin(a)
    r.who(
        1.52,
        1.15,
        145,
        1.76,
        Pose(hands=((-0.05, 0.3, 1.02), (0.12 + hx, 0.48 + hy, 1.27)), lean=7, nod=18),
        dressed("tan", "chestnut", "white", "denim", build=1.1),
    )
    r.stick((1.98 + hx * 0.4, 1.66 + hy * 0.4, 1.1), (1.90 - hx, 1.55 - hy, 1.36), 0.012, "oak")
    r.who(
        2.62,
        1.05,
        165,
        1.16,
        Pose(hands=((-0.16, 0.36, 1.18), (0.16, 0.36, 1.18)), nod=-4, tilt=6 * wave(t)),
        dressed("tan", "dark", "red", style="tail"),
        z=0.25,
    )
    r.box((2.38, 0.85, 0), (2.88, 1.25, 0.25), "oak")


def waving(r, t):
    r.light(WARM, 90)
    r.wall("cream")
    r.shelf(2.1, 3.0, 1.7)
    r.picture(0.5, 1.4, 1.1, 0.75, "sky")
    s = wave(t, 3)
    r.who(
        1.12,
        -0.55,
        4,
        1.20,
        Pose(
            hands=((-0.30 - 0.14 * s, 0.10, 1.86), (0.24, 0.3, 1.18)),
            elbows=((-1, 0, -0.3), (0.5, -1, -0.4)),
            tilt=-5 * s,
            sway=-2 * s,
        ),
        dressed("fair", "blond", "mustard", "denim"),
        z=0.18,
    )
    r.box((0.85, -0.75, 0), (1.4, -0.35, 0.18), "oak")
    r.who(
        1.78,
        -0.35,
        -14,
        1.72,
        Pose(hands=((-0.34, 0.16, 1.05), (0.24, 0.1, 0.84)), nod=12, look=-12, tilt=4),
        dressed("fair", "blond", "teal", "navy", "long"),
    )


def lifting(r, t):
    r.light(GOLD, 86)
    r.wall("mustard")
    r.sofa(1.9, 2.9, 2.3, "navy")
    r.rug(0.5, 2.5, 0.2, 1.7, "cream")
    r.plant(0.35, 1.3, 1.3)
    u = 0.5 - 0.5 * math.cos(TAU * t)
    z = 1.42 + 0.34 * u
    r.who(
        1.25,
        0.65,
        72,
        1.84,
        Pose(hands=((-0.13, 0.34, z), (0.13, 0.34, z)), nod=-8 - 18 * u, lean=-3, elbows=((-1, 0, -1), (1, 0, -1))),
        dressed("deep", "dark", "white", "denim", build=1.08),
    )
    r.who(
        1.64,
        0.53,
        -72,
        0.98,
        Pose(
            hands=((-0.60, 0.15, 1.55), (0.60, 0.15, 1.55)),
            elbows=((-1, 0, 0), (1, 0, 0)),
            feet=((-0.16, 0.10 + 0.1 * wave(t, 2), 0.12), (0.16, 0.10 - 0.1 * wave(t, 2), 0.12)),
            nod=12,
        ),
        dressed("deep", "dark", "red", "sky", "bun"),
        z=z - 0.62,
    )


def chasing(r, t):
    r.light(SOFT, 95)
    r.wall("rose")
    r.picture(1.1, 1.4, 0.9, 0.7, "white")
    r.rug(0.2, 2.95, 0.15, 2.2, "cream")
    r.ball((1.56, 1.15, 0.30), 0.34, "teal", (1.1, 1.1, 0.7))
    for i, (tall, wears) in enumerate(
        (
            (1.24, dressed("brown", "dark", "mustard", "denim")),
            (1.12, dressed("fair", "blond", "red", "navy", "tail")),
            (0.98, dressed("light", "chestnut", "sky", "brick")),
        )
    ):
        a = TAU * (t + i / 3)
        step = wave(t, 5, i * 0.2)
        facing = math.degrees(a) + 180
        r.who(
            1.56 + 0.98 * math.cos(a),
            1.15 + 0.62 * math.sin(a),
            facing,
            tall,
            Pose(
                hips=0.90 + 0.03 * abs(step),
                lean=13,
                hands=((-0.24, 0.10 + 0.30 * step, 1.12), (0.24, 0.10 - 0.30 * step, 1.12)),
                feet=(
                    (-0.1, -0.34 * step, 0.08 + 0.12 * max(0, -step)),
                    (0.1, 0.34 * step, 0.08 + 0.12 * max(0, step)),
                ),
            ),
            wears,
        )


def story(r, t):
    r.light(AMBER, 50)
    r.wall("navy")
    r.box((1.25, 0.6, 0.15), (3.0, 1.5, 0.42), "oak", 0.02)
    r.box((1.28, 0.62, 0.40), (2.98, 1.46, 0.56), "white", 0.06)
    r.box((1.28, 0.6, 0.50), (2.25, 1.47, 0.64), "mustard", 0.06)
    for i in range(9):
        r.ball((0.3 + (i * 0.67) % 2.6, D - 0.12, 1.45 + (i * 0.43) % 1.1), 0.028, glow("star", (1, 0.85, 0.55), 5))
    r.ball((2.72, 1.05, 0.70), 0.2, "white", (0.8, 1.4, 0.6))
    r.who(
        2.42,
        1.05,
        -80,
        1.14,
        sitting(
            0.56,
            feet=((-0.1, 0.75, 0.68), (0.1, 0.75, 0.68)),
            hands=((-0.2, 0.34, 0.86), (0.2, 0.34, 0.86)),
            lean=-18,
            nod=14,
        ),
        dressed("light", "ginger", "sky"),
    )
    u = max(0, wave(t))
    r.chair(0.88, 0.95, 78, "oak")
    r.who(
        0.9,
        0.95,
        72,
        1.76,
        sitting(hands=((-0.14, 0.34, 0.98), (0.16 - 0.16 * u, 0.34, 0.98 + 0.22 * u)), nod=18 + 5 * wave(t), lean=5),
        dressed("light", "ginger", "sage", "denim"),
    )
    r.floor_lamp(0.3, 1.4, 1.5)
    if r.lit:
        r.box((1.22, 0.78, 0.98), (1.27, 1.14, 1.24), "red")


def chess(r, t):
    r.light(AMBER, 76)
    r.wall("brick")
    r.pendant(1.56, 1.0, 1.66, "cream", 0.22)
    r.shelf(0.1, 0.9, 1.9)
    r.chair(0.78, 0.95, 90)
    r.chair(2.36, 0.95, -90)
    r.table(1.12, 2.02, 0.62, 1.3)
    for i in range(6):
        for k in range(6):
            r.box(
                (1.34 + i * 0.075, 0.74 + k * 0.075, 0.742),
                (1.415 + i * 0.075, 0.815 + k * 0.075, 0.756),
                ("cream", "walnut")[(i + k) % 2],
                0,
            )
    for i, (x, y) in enumerate(((1.38, 0.78), (1.38, 0.93), (1.53, 0.85), (1.68, 1.0), (1.75, 0.78), (1.75, 1.08))):
        r.stick((x, y, 0.76), (x, y, 0.84), 0.018, ("white", "black")[i > 2])
        r.ball((x, y, 0.86), 0.022, ("white", "black")[i > 2])
    u = max(0, wave(t))
    r.who(
        0.80,
        0.95,
        90,
        1.74,
        sitting(hands=((-0.16, 0.34, 0.80), (0.05, 0.36 + 0.24 * u, 0.86 + 0.10 * u)), lean=13, nod=14),
        dressed("light", "silver", "sage", "grey", build=1.1),
    )
    r.who(
        2.34,
        0.95,
        -90,
        1.30,
        sitting(
            0.50,
            hands=((-0.05, 0.28, 1.13), (0.20, 0.42, 0.98)),
            lean=10,
            nod=16 + 4 * wave(t),
            elbows=((-0.3, 0.6, -1), (0.5, -1, -0.4)),
        ),
        dressed("fair", "chestnut", "red"),
    )
