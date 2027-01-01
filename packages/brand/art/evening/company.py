from __future__ import annotations

import math

from furnishing import AMBER
from furnishing import GOLD
from furnishing import TAU
from furnishing import WARM
from furnishing import dressed
from furnishing import glow
from furnishing import paint
from furnishing import wave
from people import Pose
from people import sitting
from people import tube


def toast(r, t):
    r.light(GOLD, 82)
    r.shelf(0.15, 1.3)
    r.pendant(2.3, 1.6, 1.9, "brick")
    lift = 0.20 * max(0, wave(t))
    r.who(
        1.02,
        -0.95,
        58,
        1.80,
        Pose(hands=((-0.20, 0.30, 1.02), (0.10, 0.36, 1.24 + lift)), lean=3),
        dressed("tan", "dark", "navy", "grey"),
    )
    r.who(
        1.92,
        -0.95,
        -58,
        1.68,
        Pose(hands=((-0.10, 0.36, 1.26 + lift), (0.20, 0.30, 1.00)), nod=4 + 5 * wave(t), tilt=5),
        dressed("light", "ginger", "teal", "teal", "long", True),
    )


def ladder(r, t):
    r.light(WARM, 92)
    r.wall("cream")
    for dx in (-0.2, 0.2):
        r.stick((1.55 + dx, 1.05, 0), (1.55 + dx * 0.7, 1.45, 1.5), 0.02, "oak")
        r.stick((1.55 + dx, 1.95, 0), (1.55 + dx * 0.7, 1.5, 1.5), 0.02, "oak")
    for i in range(4):
        r.stick(
            (1.36 + i * 0.01, 1.12 + i * 0.08, 0.28 + i * 0.3),
            (1.74 - i * 0.01, 1.12 + i * 0.08, 0.28 + i * 0.3),
            0.016,
            "oak",
        )
    s = 0.07 * wave(t)
    r.who(
        1.55,
        1.1,
        180,
        1.72,
        Pose(hands=((-0.34, 0.25, 1.52 + s), (0.34, 0.25, 1.52 - s)), nod=-8, tilt=8 * wave(t)),
        dressed("tan", "dark", "sky", "denim", "tail"),
        z=0.72,
    )
    if r.lit:
        tube(
            [r.at(1.17, 1.38, 2.25 - s), r.at(1.93, 1.38, 2.25 + s)],
            [0.32, 0.32],
            [0.015, 0.015],
            (0, 0, 1),
            paint("brick"),
            4,
        )
    r.who(
        0.62,
        0.7,
        120,
        1.78,
        Pose(hands=((-0.15, 0.30, 1.25), (0.26, 0.1, 0.95)), nod=-20, look=10, tilt=10 * wave(t)),
        dressed("fair", "chestnut", "sage", "black"),
    )


def party(r, t):
    r.wall("plum")
    r.light(GOLD, 82)
    for i in range(13):
        x = 0.1 + i * 0.245
        z = 2.45 - 0.16 * math.sin(math.pi * ((i % 6) / 6))
        r.ball((x, 0.35, z), 0.032, glow("fairy", (1, 0.75, 0.4), 14))
    for i, (x, of) in enumerate(((0.35, "mustard"), (0.55, "rose"), (2.85, "teal"))):
        z = 1.95 + 0.05 * wave(t, 1, i * 0.3)
        r.ball((x, 1.1, z), 0.15, of, (1, 1, 1.2))
        r.stick((x, 1.1, z - 0.18), (x + 0.03, 1.1, 0.9), 0.004, "white")
    for i, (x, tall, wears) in enumerate(
        (
            (0.78, 1.66, dressed("deep", "dark", "mustard", "black", "bun", True)),
            (1.56, 1.80, dressed("tan", "dark", "white", "navy")),
            (2.33, 1.69, dressed("tan", "dark", "red", "red", "long", True)),
        )
    ):
        b, q = abs(wave(t, 2, i * 0.13)), wave(t, 2, i * 0.13)
        r.who(
            x + 0.05 * q,
            0.55 + 0.15 * (i == 1),
            (18, 0, -18)[i],
            tall,
            Pose(
                hips=0.89 + 0.04 * b,
                sway=7 * q,
                tilt=6 * q,
                hands=((-0.38, 0.14, 1.52 + 0.13 * q), (0.38, 0.14, 1.52 - 0.13 * q)),
                elbows=((-1, 0, -0.6), (1, 0, -0.6)),
            ),
            wears,
        )


def caller(r, t):
    r.wall("mustard")
    r.light(WARM, 76)
    r.sofa(0.3, 1.5, 2.4, "teal")
    r.picture(1.0, 1.4, 0.8, 0.7, "white", "navy")
    r.plant(0.3, 0.9, 1.1)
    x = 1.55 + 0.62 * wave(t)
    way = math.cos(TAU * t)
    turn = 88 * max(-1, min(1, way * 3))
    step = wave(t, 4)
    r.who(
        x,
        0.5,
        turn,
        1.79,
        Pose(
            hips=0.92,
            hands=((-0.12, 0.12, 1.55), (0.28, 0.22 + 0.10 * step, 1.08)),
            feet=(
                (-0.1, 0.20 * step, 0.05 + 0.05 * max(0, wave(t, 4, 0.25))),
                (0.1, -0.20 * step, 0.05 + 0.05 * max(0, -wave(t, 4, 0.25))),
            ),
            nod=8,
            tilt=-8,
            elbows=((-1, 0.4, -1), (0.6, -1, -0.5)),
        ),
        dressed("brown", "dark", "white", "navy"),
    )


def dancing(r, t):
    r.wall("brick")
    r.light(AMBER, 78)
    r.floor_lamp(2.8, 1.5)
    r.box((0.15, 1.7, 0), (0.85, 2.15, 0.7), "walnut")
    r.ball((0.5, 1.9, 0.82), 0.14, "black", (1.6, 1, 0.3))
    a = TAU * t
    cx, cy, s = 1.6 + 0.10 * math.sin(a), 0.7, 5 * wave(t, 2)
    for i, (tall, wears) in enumerate(
        (
            (1.84, dressed("tan", "dark", "navy", "black")),
            (1.70, dressed("light", "chestnut", "mustard", "mustard", "long", True)),
        )
    ):
        b = a + math.pi * i
        x, y = cx + 0.19 * math.cos(b), cy + 0.19 * math.sin(b)
        facing = math.degrees(b) - 90
        hold = ((-0.46, 0.20, 1.42), (0.12, 0.34, 1.20)) if i == 0 else ((-0.12, 0.28, 1.46), (0.46, 0.20, 1.50))
        r.who(
            x,
            y,
            facing,
            tall,
            Pose(
                hands=hold,
                sway=s if i == 0 else -s,
                tilt=8 * (1 - 2 * i),
                feet=((-0.1, 0.06 * wave(t, 2), 0.05), (0.1, -0.06 * wave(t, 2), 0.05)),
            ),
            wears,
        )


def film(r, t):
    r.light((0.55, 0.68, 1.0), 26 + 7 * wave(t, 3) + 6 * wave(t, 5, 0.2), 0.6)
    r.light(AMBER, 16, 2.6)
    r.wall("grey")
    r.box((0.05, 1.0, 0.0), (0.45, 2.3, 0.4), "walnut")
    r.box((0.18, 1.02, 0.5), (0.24, 2.28, 1.25), "black")
    screen = glow("screen", (0.45, 0.65, 1.0), 4)
    r.box((0.24, 1.06, 0.54), (0.25, 2.24, 1.21), screen, 0)
    r.sofa(1.45, 2.85, 1.15, "brick")
    r.who(
        1.85,
        1.45,
        -35,
        1.78,
        sitting(hands=((-0.16, 0.3, 0.72), (0.34, 0.12, 0.86)), lean=-10, tilt=5),
        dressed("brown", "dark", "sage", "black"),
    )
    u = max(0, wave(t))
    r.who(
        2.32,
        1.42,
        -35,
        1.66,
        sitting(hands=((-0.05, 0.24 - 0.02 * u, 0.80 + 0.28 * u), (0.14, 0.32, 0.72)), lean=-8, tilt=-14),
        dressed("light", "chestnut", "cream", "navy", "long"),
    )
    r.ball((2.05, 1.05, 0.72), 0.1, "white", (1, 1, 0.7))


def moving(r, t):
    r.light(WARM, 92)
    for x, y, z, s, of in (
        (0.15, 1.5, 0, 0.55, "sand"),
        (0.72, 1.6, 0, 0.5, "oak"),
        (0.25, 1.55, 0.55, 0.45, "oak"),
        (2.45, 1.3, 0, 0.55, "sand"),
    ):
        r.box((x, y, z), (x + s, y + s, z + s * 0.9), of)
        r.box((x + s * 0.42, y - 0.005, z), (x + s * 0.58, y + s, z + s * 0.9 + 0.005), "cream", 0)
    r.plant(2.72, 1.55, 0.8, 0.5)
    step, x = wave(t, 3), 0.06 * wave(t)
    bob = 0.02 * abs(step)
    r.box((1.20 + x, 0.35, 0.92 + bob), (1.98 + x, 0.85, 1.30 + bob), "sand")
    r.box((1.52 + x, 0.345, 0.92 + bob), (1.66 + x, 0.85, 1.305 + bob), "cream", 0)
    r.who(
        0.90 + x,
        0.6,
        88,
        1.82,
        Pose(
            hands=((-0.20, 0.36, 0.98 + bob), (0.20, 0.36, 0.98 + bob)),
            lean=-4,
            feet=((-0.1, 0.14 * step, 0.05), (0.1, -0.14 * step, 0.05)),
        ),
        dressed("tan", "dark", "brick", "denim"),
    )
    r.who(
        2.28 + x,
        0.6,
        -88,
        1.70,
        Pose(
            hands=((-0.20, 0.36, 1.03 + bob), (0.20, 0.36, 1.03 + bob)),
            lean=-4,
            feet=((-0.1, -0.14 * step, 0.05), (0.1, 0.14 * step, 0.05)),
        ),
        dressed("light", "blond", "white", "sage", "tail"),
    )


def dog(r, t):
    r.light(GOLD, 86)
    r.wall("sky")
    r.rug(0.4, 2.8, 0.2, 1.6, "mustard")
    r.sofa(0.3, 1.5, 2.3, "brick")
    r.plant(2.85, 1.7, 1.2)
    if not r.lit:
        return
    p = (3 * t) % 1
    hop = 4 * p * (1 - p)
    z, x, y = 0.10 * hop, 2.0, 0.55
    fur = paint("sand")
    tube(
        [r.at(x + 0.28, y, 0.40 + z * 0.4), r.at(x, y, 0.42 + z), r.at(x - 0.20, y, 0.50 + z * 1.6)],
        [0.11, 0.12, 0.13],
        [0.12, 0.12, 0.13],
        (0, 1, 0),
        fur,
    )
    r.ball((x - 0.34, y, 0.74 + z * 1.7), 0.115, fur)
    r.ball((x - 0.45, y, 0.71 + z * 1.7), 0.065, fur, (1.3, 1, 0.9))
    r.ball((x - 0.525, y, 0.72 + z * 1.7), 0.022, "black")
    for s in (-0.075, 0.075):
        r.ball((x - 0.29, y + s * 1.3, 0.72 + z * 1.7), 0.05, "oak", (0.7, 0.5, 1.5))
        r.stick((x - 0.20, y + s, 0.42 + z * 1.5), (x - 0.23, y + s, 0.03 + z * 1.6), 0.032, fur)
        r.stick((x + 0.28, y + s, 0.38), (x + 0.30, y + s, 0.03), 0.034, fur)
    tube(
        [
            r.at(x + 0.36, y, 0.46),
            r.at(x + 0.48, y + 0.04 * wave(t, 6), 0.60),
            r.at(x + 0.50, y + 0.16 * wave(t, 6), 0.76),
        ],
        [0.03, 0.03, 0.018],
        [0.03, 0.03, 0.018],
        (0, 1, 0),
        fur,
        10,
    )
    r.who(
        0.98,
        0.65,
        78,
        1.70,
        Pose(hands=((-0.24, 0.16, 0.98), (0.1, 0.42, 1.34 + 0.06 * wave(t, 2))), nod=16, lean=5),
        dressed("deep", "dark", "teal", "black", "bun"),
    )
    r.ball((1.44, 0.60, 1.42 + 0.06 * wave(t, 2)), 0.05, "red")
