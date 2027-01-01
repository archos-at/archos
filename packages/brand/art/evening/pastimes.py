from __future__ import annotations

import math

from furnishing import AMBER
from furnishing import SOFT
from furnishing import TAU
from furnishing import WARM
from furnishing import D
from furnishing import dressed
from furnishing import glow
from furnishing import wave
from people import Pose
from people import sitting


def painter(r, t):
    r.light(SOFT, 95)
    r.picture(0.3, 1.5, 0.5, 0.6, "rose")
    r.picture(0.9, 1.35, 0.4, 0.8, "teal")
    for dx in (-0.3, 0.3):
        r.stick((0.95 + dx, 0.95, 0), (0.95 + dx * 0.3, 1.0, 2.05), 0.017, "oak")
    r.box((0.42, 0.88, 0.85), (1.48, 0.92, 1.9), "white")
    for x0, z0, x1, z1, of in (
        (0.5, 0.95, 0.95, 1.5, "brick"),
        (0.98, 1.15, 1.4, 1.78, "mustard"),
        (0.7, 1.45, 1.1, 1.8, "sky"),
    ):
        r.box((x0, 0.865, z0), (x1, 0.885, z1), of, 0)
    x, z = 0.20 + 0.10 * wave(t), 1.42 + 0.13 * wave(t, 2)
    r.who(
        1.95,
        0.72,
        -78,
        1.70,
        Pose(hands=((-0.16, 0.25, 1.05), (0.02, 0.34 + x * 0.6, z)), lean=3),
        dressed("brown", "dark", "cream", "denim", "bun"),
    )
    r.plant(2.75, 1.2, 1.1)


def yoga(r, t):
    r.wall("sage")
    r.light(SOFT, 78)
    r.plant(0.4, 1.0, 1.3)
    r.rug(0.9, 2.5, 0.2, 1.3, "rose")
    u = 0.5 - 0.5 * math.cos(TAU * t)
    out, up = 0.62 * math.sin(math.pi * (0.25 + 0.75 * u)) + 0.04, 1.43 - 0.50 * math.cos(math.pi * (0.25 + 0.75 * u))
    r.who(
        1.7,
        0.45,
        0,
        1.70,
        Pose(
            hands=((-out, 0.04, up), (out, 0.04, up)),
            elbows=((-1, 0, -0.4), (1, 0, -0.4)),
            feet=((-0.11, 0, 0.05), (0.03, 0.12, 0.62)),
        ),
        dressed("deep", "dark", "mustard", "black", "bun", sleeves=False),
    )


def reader(r, t):
    r.light(AMBER, 62)
    r.shelf(1.5, 3.0)
    r.floor_lamp(0.38, 1.25, 1.55)
    r.sofa(0.65, 1.35, 0.75, "brick")
    r.who(
        1.0,
        1.05,
        12,
        1.72,
        sitting(0.5, hands=((-0.12, 0.30, 1.0), (0.12, 0.30, 1.0)), nod=20 + 7 * wave(t, 1, 0.3), lean=-6),
        dressed("fair", "silver", "cream", "navy"),
    )
    if r.lit:
        r.box((0.82, 0.58, 1.02), (1.15, 0.62, 1.27), "teal")
    r.cat(2.2, -1.40, 1.04, t)


def piano(r, t):
    r.wall("rose")
    r.light(WARM, 82)
    r.box((1.75, 0.55, 0), (2.25, 1.95, 1.28), "black")
    r.box((1.5, 0.6, 0.66), (1.8, 1.9, 0.76), "black")
    r.box((1.5, 0.66, 0.76), (1.68, 1.84, 0.775), "white", 0)
    r.stick((1.1, 1.2, 0), (1.1, 1.2, 0.46), 0.03, "black")
    r.box((0.88, 0.98, 0.45), (1.3, 1.42, 0.52), "brick", 0.02)
    a, b = 0.06 * wave(t, 2), 0.06 * wave(t, 2, 0.3)
    r.who(
        1.08,
        0.95,
        82,
        1.74,
        sitting(
            0.50,
            hands=(
                (-0.20 + a, 0.50, 0.86 + 0.05 * abs(wave(t, 4))),
                (0.20 + b, 0.50, 0.86 + 0.05 * abs(wave(t, 4, 0.25))),
            ),
            lean=7 + 5 * wave(t),
            nod=8 + 6 * wave(t, 2),
        ),
        dressed("brown", "dark", "white", "black"),
    )
    r.picture(0.35, 1.35, 0.6, 0.8, "navy")
    r.plant(2.8, 1.0, 0.9)
    r.box((1.85, 0.9, 1.28), (1.98, 1.3, 1.52), "cream")


def gardener(r, t):
    r.light(SOFT, 88)
    r.picture(1.7, 1.3, 1.0, 0.75, "leaf")
    for i, s in enumerate((1.15, 0.95, 1.2)):
        r.plant(0.35 + i * 0.52, -0.95, s)
    r.plant(0.5, 0.8, 1.4)
    r.plant(2.85, 0.6, 1.2)
    dip = 14 * wave(t)
    r.who(
        2.22,
        -0.9,
        -84,
        1.66,
        Pose(hands=((-0.08, 0.46, 1.16 + 0.03 * wave(t)), (0.10, 0.30, 1.02)), lean=9 + dip * 0.5, nod=12),
        dressed("light", "silver", "mustard", "sage", "bun"),
    )
    if r.lit:
        r.stick((1.80, -0.92, 1.05), (1.80, -0.92, 1.21), 0.085, "teal")
        r.stick((1.74, -0.92, 1.1), (1.50, -0.92, 1.24 - dip * 0.006), 0.014, "teal")


def architect(r, t):
    r.light(WARM, 70)
    r.picture(0.25, 1.45, 0.75, 0.6, "sky")
    r.picture(1.15, 1.45, 0.75, 0.6, "sand")
    for x in (0.7, 1.95):
        r.stick((x, 0.85, 0), (x, 0.85, 0.9), 0.025, "oak")
        r.stick((x, 1.35, 0), (x, 1.35, 1.0), 0.025, "oak")
    r.box((0.45, 0.62, 0.92), (2.2, 1.5, 0.955), "white")
    r.box((0.62, 0.72, 0.956), (1.25, 1.2, 0.962), "sky", 0)
    for i in range(5):
        off = 0.04 * (i % 2)
        r.box((1.55 + off, 0.85, 0.96 + i * 0.1), (1.95 + off, 1.15, 0.975 + i * 0.1), "oak", 0.002)
        for k in range(4):
            r.stick(
                (1.58 + off + k * 0.115, 0.87, 0.97 + i * 0.1),
                (1.58 + off + k * 0.115, 0.87, 1.06 + i * 0.1),
                0.007,
                "oak",
            )
    r.stick((2.15, 1.35, 0.95), (2.05, 1.3, 1.5), 0.012, "black")
    r.stick((2.05, 1.3, 1.5), (1.65, 1.15, 1.68), 0.012, "black")
    r.ball((1.62, 1.13, 1.63), 0.06, glow("bulb", (1, 0.72, 0.42), 9))
    u = 0.5 - 0.5 * math.cos(TAU * t)
    z = 1.47 + 0.20 * u
    r.who(
        1.02,
        1.62,
        28,
        1.74,
        Pose(lean=16, hands=((-0.18, 0.34, 1.0), (0.44, 0.44, z)), nod=14, look=10),
        dressed("light", "dark", "black", "grey", "bun"),
    )
    r.box((1.46, 1.05, z + 0.0), (1.90, 1.25, z + 0.018), "oak", 0.002)


def cello(r, t):
    r.light(AMBER, 74)
    r.wall("sand")
    r.picture(0.4, 1.4, 0.6, 0.8, "black")
    r.plant(2.8, 1.4, 1.3)
    r.chair(1.5, 0.95, 10)
    s = wave(t, 2)
    r.who(
        1.5,
        0.92,
        10,
        1.76,
        sitting(
            hands=((-0.06, 0.30, 1.28 + 0.05 * wave(t)), (0.30 + 0.16 * s, 0.44, 0.80)),
            feet=((-0.27, 0.40, 0.05), (0.27, 0.40, 0.05)),
            lean=6,
            nod=10,
            tilt=-10 + 5 * wave(t),
        ),
        dressed("fair", "dark", "black", "black", "long"),
    )
    for z, rad in ((0.42, 0.20), (0.62, 0.135), (0.80, 0.16)):
        r.ball((1.54, 0.46, z), rad, "brick", (1, 0.42, 0.85))
    r.stick((1.54, 0.46, 0.85), (1.46, 0.58, 1.48), 0.02, "walnut")
    r.stick((1.54, 0.46, 0.05), (1.54, 0.46, 0.3), 0.008, "black")
    r.stick((1.34 + 0.16 * s, 0.36, 0.70), (1.98 + 0.16 * s, 0.36, 0.64), 0.008, "cream")
    r.stick((0.72, 0.5, 0), (0.72, 0.5, 1.0), 0.012, "black")
    r.box((0.54, 0.46, 0.98), (0.9, 0.5, 1.26), "white")


def rocking(r, t):
    r.light(AMBER, 66)
    r.wall("sage")
    r.floor_lamp(2.5, 1.2, 1.5)
    r.picture(0.6, 1.35, 0.45, 0.55, "sand")
    r.picture(1.2, 1.5, 0.35, 0.4, "rose")
    r.rug(0.5, 2.7, 0.2, 1.7, "brick")
    a = 7 * wave(t)
    s = math.radians(a)
    for y in (0.62, 1.08):
        r.stick(
            (1.1 - 0.04 * a / 7, y, 0.05 + 0.03 * max(0, -a / 7)),
            (2.0 - 0.04 * a / 7, y, 0.05 + 0.03 * max(0, a / 7)),
            0.02,
            "walnut",
        )
        r.stick((1.75 + s * 0.3, y, 0.08), (1.86 + s * 1.1, y, 1.22), 0.02, "walnut")
        r.stick((1.25, y, 0.08), (1.25 + s * 0.3, y, 0.62), 0.016, "walnut")
    r.box((1.22 + s * 0.4, 0.62, 0.42), (1.78 + s * 0.4, 1.08, 0.47), "walnut")
    r.who(
        1.58 + s * 0.45,
        0.85,
        -72,
        1.62,
        sitting(
            0.47,
            lean=-10 - a,
            nod=22,
            hands=((-0.07 + 0.02 * wave(t, 6), 0.27, 0.86), (0.07 - 0.02 * wave(t, 6), 0.27, 0.86)),
        ),
        dressed("fair", "silver", "plum", "grey", "bun", True),
    )
    r.ball((1.28, 0.78, 0.68), 0.1, "red", (1, 1.2, 1.1))
    r.ball((0.75, 0.6, 0.1), 0.1, "red")
    r.cat(0.85, 1.15, 0.0, 0, "sand")


def library(r, t):
    r.light(WARM, 78)
    r.shelf(0.1, 3.02, 2.45, 1.75, 6)
    u = 0.5 - 0.5 * math.cos(TAU * t)
    r.who(
        1.15,
        1.2,
        168,
        1.68,
        Pose(hands=((-0.2, 0.28, 1.1), (0.22 + 0.2 * u, 0.36, 1.86)), nod=-22, look=12 * u),
        dressed("tan", "dark", "brick", "cream", "tail"),
    )
    r.box((0.9 + 0.0, 0.98, 1.06), (1.2, 1.1, 1.14), "navy")
    r.chair(2.35, 0.85, -30, "oak")
    r.cat(2.35, 0.8, 0.47, 0, "white")


def workshop(r, t):
    r.light(SOFT, 90)
    r.wall("sand")
    for i in range(6):
        r.stick(
            (0.5 + i * 0.3, D - 0.1, 1.6),
            (0.5 + i * 0.3, D - 0.1, 1.95 + 0.08 * (i % 3)),
            0.02,
            ("black", "oak", "brick")[i % 3],
        )
    r.table(0.35, 2.3, 0.75, 1.4, 0.86)
    s = 0.15 * wave(t, 2)
    r.box((1.1, 0.95, 0.86), (2.6, 1.12, 0.91), "cream")
    r.who(
        1.15 + s * 0.35,
        0.60,
        82,
        1.78,
        Pose(
            hands=((-0.28, 0.42, 0.96), (0.02, 0.46 + s, 1.06)),
            lean=20 + 4 * wave(t, 2),
            nod=12,
            feet=((-0.1, 0.18, 0.05), (0.1, -0.2, 0.05)),
        ),
        dressed("fair", "silver", "denim", "sand", build=1.08),
    )
    r.box((1.66 + s, 0.66, 0.90), (2.06 + s, 0.70, 1.02), "grey", 0.004)
    r.stick((2.75, 0.8, 0), (2.75, 0.8, 1.9), 0.03, "cream")
    r.stick((2.88, 0.95, 0), (2.8, 0.95, 2.1), 0.03, "oak")
