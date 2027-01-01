from __future__ import annotations

import math
import random

import bpy
from building import BAY
from building import HALF
from building import LOGGIA
from building import STOREY
from building import box
from building import look
from building import material
from building import place
from mathutils import Vector
from people import Look
from people import Pose
from people import blob
from people import person
from people import sitting
from people import tube

W, D, H = BAY - 0.28, 4.0, STOREY - 0.32
TAU = 2 * math.pi


def wave(t, times=1, shift=0.0):
    return math.sin(TAU * (times * t + shift))


def flat(name, colour, rough=0.85):
    return bpy.data.materials.get(name) or material(name, colour, rough)


def glow(name, colour, strength):
    found = bpy.data.materials.get(name)
    if found:
        return found
    made = material(name, colour, 0.85)
    s = made.node_tree.nodes["Principled BSDF"]
    s.inputs["Emission Color"].default_value = (*colour, 1)
    s.inputs["Emission Strength"].default_value = strength
    return made


COLOURS = {
    "cream": (0.80, 0.72, 0.58),
    "mustard": (0.70, 0.40, 0.06),
    "brick": (0.50, 0.11, 0.05),
    "teal": (0.03, 0.22, 0.24),
    "navy": (0.03, 0.05, 0.14),
    "sage": (0.25, 0.33, 0.20),
    "rose": (0.66, 0.27, 0.24),
    "black": (0.02, 0.02, 0.022),
    "white": (0.85, 0.83, 0.78),
    "grey": (0.22, 0.22, 0.23),
    "denim": (0.08, 0.15, 0.28),
    "sand": (0.50, 0.37, 0.23),
    "oak": (0.42, 0.24, 0.11),
    "walnut": (0.14, 0.07, 0.035),
    "leaf": (0.06, 0.14, 0.05),
    "sky": (0.20, 0.38, 0.55),
    "red": (0.65, 0.05, 0.03),
    "plum": (0.20, 0.05, 0.12),
}
SKINS = {
    "light": (0.72, 0.42, 0.29),
    "fair": (0.80, 0.51, 0.38),
    "tan": (0.46, 0.24, 0.13),
    "brown": (0.23, 0.105, 0.055),
    "deep": (0.10, 0.045, 0.027),
}
HAIRS = {
    "dark": (0.018, 0.012, 0.01),
    "chestnut": (0.11, 0.045, 0.02),
    "blond": (0.55, 0.34, 0.13),
    "silver": (0.55, 0.54, 0.52),
    "ginger": (0.35, 0.10, 0.025),
}


def paint(name):
    return flat(name, COLOURS[name])


def dressed(skin, hair, top, legs="denim", style="short", dress=False, build=1.0, sleeves=True):
    return Look(
        flat("skin " + skin, SKINS[skin], 0.6),
        flat("hair " + hair, HAIRS[hair], 0.5),
        paint(top),
        paint(legs),
        paint("black"),
        style,
        dress,
        sleeves,
        build,
    )


class Room:
    def __init__(self, bay, storey, lit=True):
        self.o = Vector((-HALF + bay * BAY + 0.14, LOGGIA, storey * STOREY + 0.16))
        self.chance = random.Random(bay * 31 + storey)
        self.lit = lit
        self.pulse = 1.0 if (bay, storey) == (2, 2) else 1.4
        self.near = {6: 0.0, 5: -0.85, 4: -0.55, 3: -0.2}.get(storey, 0.0)

    def at(self, x, y, z=0.0):
        return self.o + Vector((x, y + (self.near if -0.6 < y < 2.3 else 0), z))

    def box(self, a, b, of, edge=0.01):
        box(tuple(self.at(*a)), tuple(self.at(*b)), paint(of) if isinstance(of, str) else of, edge)

    def who(self, x, y, facing, tall, pose, look_, z=0.0):
        if self.lit:
            person(self.at(x, y, z), facing, tall, pose, look_)

    def stick(self, a, b, r, of):
        of = paint(of) if isinstance(of, str) else of
        tube([self.at(*a), self.at(*b)], [r, r], [r, r], (1, 0.01, 0.02), of, 10)

    def ball(self, at, r, of, flat_=(1, 1, 1)):
        of = paint(of) if isinstance(of, str) else of
        axes = (Vector((1, 0, 0)), Vector((0, 1, 0)), Vector((0, 0, 1)))
        blob(self.at(*at), (r * flat_[0], r * flat_[1], r * flat_[2]), axes, of)

    def wall(self, colour):
        self.box((0, D - 0.06, 0), (W, D - 0.01, H), colour, 0)

    def table(self, x0, x1, y0, y1, high=0.74, of="oak"):
        self.box((x0, y0, high - 0.045), (x1, y1, high), of)
        for x in (x0 + 0.05, x1 - 0.09):
            for y in (y0 + 0.05, y1 - 0.09):
                self.box((x, y, 0), (x + 0.045, y + 0.045, high - 0.04), of, 0.004)

    def chair(self, x, y, facing, of="walnut"):
        a = math.radians(facing)
        f, s = Vector((math.sin(a), -math.cos(a), 0)), Vector((math.cos(a), math.sin(a), 0))
        c = Vector((x, y, 0))
        for i in (-1, 1):
            back = c + s * 0.19 * i - f * 0.19
            front = c + s * 0.19 * i + f * 0.2
            self.stick(back, back + Vector((0, 0, 0.86)) - f * 0.05, 0.016, of)
            self.stick(front, front + Vector((0, 0, 0.44)), 0.016, of)
        p, q = c + Vector((0, 0, 0.45)), c - f * 0.235 + Vector((0, 0, 0.76))
        tube([self.at(*(p - f * 0.2)), self.at(*(p + f * 0.2))], [0.21, 0.21], [0.02, 0.02], s, paint(of), 12)
        tube(
            [self.at(*(q - s * 0.2)), self.at(*(q + s * 0.2))], [0.075, 0.075], [0.012, 0.012], (0, 0, 1), paint(of), 12
        )

    def sofa(self, x0, x1, y, of):
        self.box((x0, y, 0.1), (x1, y + 0.8, 0.42), of, 0.05)
        self.box((x0, y + 0.62, 0.3), (x1, y + 0.86, 0.84), of, 0.06)
        for x in (x0 - 0.1, x1 - 0.08):
            self.box((x, y, 0.1), (x + 0.18, y + 0.84, 0.6), of, 0.05)

    def shelf(self, x0, x1, top=2.1, y=D - 0.4, rows=5, of="oak"):
        self.box((x0, y + 0.3, 0), (x1, y + 0.33, top), of, 0)
        for x in (x0, x1 - 0.03):
            self.box((x, y, 0), (x + 0.03, y + 0.32, top), of, 0.003)
        step = (top - 0.06) / rows
        for row in range(rows + 1):
            z = 0.04 + row * step
            self.box((x0, y, z - 0.03), (x1, y + 0.32, z), of, 0.003)
            x = x0 + 0.05
            while row < rows and x < x1 - 0.12:
                w, h = self.chance.uniform(0.03, 0.065), self.chance.uniform(0.55, 0.85) * step
                if self.chance.random() < 0.86:
                    self.box(
                        (x, y + 0.05, z),
                        (x + w, y + 0.27, z + h),
                        self.chance.choice(
                            ["cream", "brick", "teal", "navy", "mustard", "sage", "white", "rose", "sand"]
                        ),
                        0.003,
                    )
                x += w + 0.008

    def picture(self, x, z, w, h, of, mount="white"):
        y = D - 0.1
        self.box((x, y, z), (x + w, y + 0.03, z + h), "walnut", 0.004)
        self.box((x + 0.03, y - 0.008, z + 0.03), (x + w - 0.03, y + 0.01, z + h - 0.03), mount, 0)
        self.box((x + w * 0.24, y - 0.014, z + h * 0.22), (x + w * 0.76, y + 0.01, z + h * 0.74), of, 0)

    def pendant(self, x, y, z, of="mustard", r=0.19):
        self.stick((x, y, z + 0.1), (x, y, H), 0.008, "black")
        tube(
            [self.at(x, y, z), self.at(x, y, z + 0.06), self.at(x, y, z + 0.17)],
            [r, r * 0.82, r * 0.25],
            [r, r * 0.82, r * 0.25],
            (1, 0, 0),
            paint(of),
            20,
        )
        self.ball((x, y, z - 0.02), 0.055, glow("bulb", (1, 0.72, 0.42), 9))

    def floor_lamp(self, x, y, high=1.5):
        self.stick((x, y, 0), (x, y, high), 0.012, "black")
        tube(
            [self.at(x, y, high), self.at(x, y, high + 0.24)],
            [0.17, 0.12],
            [0.17, 0.12],
            (1, 0, 0),
            glow("shade", (1, 0.70, 0.40), 2.6),
            20,
        )

    def plant(self, x, y, size=1.0, z=0.0):
        self.ball((x, y, z + 0.13 * size), 0.15 * size, "cream", (1, 1, 0.95))
        for i in range(11):
            a, out, up = (
                self.chance.uniform(0, TAU),
                self.chance.uniform(0.12, 0.34) * size,
                self.chance.uniform(0.45, 0.95) * size,
            )
            tip = (x + math.cos(a) * out, y + math.sin(a) * out, z + 0.2 * size + up)
            mid = (x + math.cos(a) * out * 0.4, y + math.sin(a) * out * 0.4, z + 0.2 * size + up * 0.6)
            tube(
                [self.at(x, y, z + 0.2 * size), self.at(*mid), self.at(*tip)],
                [0.012 * size, 0.045 * size, 0.008 * size],
                [0.006, 0.008, 0.004],
                (math.sin(a), -math.cos(a), 0),
                paint("leaf"),
                8,
            )

    def rug(self, x0, x1, y0, y1, of):
        self.box((x0, y0, 0), (x1, y1, 0.015), of, 0.004)

    def cat(self, x, y, z, t, of="black", way=1):
        self.ball((x, y, z + 0.10), 0.10, of, (1.15, 0.8, 1.05))
        self.ball((x + 0.07 * way, y - 0.02, z + 0.25), 0.062, of)
        for i in (-0.03, 0.03):
            self.stick(
                (x + 0.07 * way + i, y - 0.02, z + 0.29), (x + 0.07 * way + i * 1.4, y - 0.02, z + 0.335), 0.012, of
            )
        s = wave(t) * 0.16
        tube(
            [
                self.at(x - 0.1 * way, y, z + 0.05),
                self.at(x - 0.2 * way, y - 0.01, z - 0.06),
                self.at(x - (0.2 * way + s), y - 0.02, z - 0.24),
            ],
            [0.02, 0.018, 0.012],
            [0.02, 0.018, 0.012],
            (0, 1, 0),
            paint(of),
            10,
        )

    def light(self, colour=(1, 0.66, 0.36), watts=80, x=None):
        if not self.lit:
            return
        for y, share, size in ((2.1, 0.62, 0.7), (-0.6 if self.near < -0.5 else 0.45, 0.38, 0.5)):
            lamp = bpy.data.lights.new("lamp", "AREA")
            lamp.size, lamp.energy, lamp.color = size, watts * share * self.pulse, colour
            put = place(lamp, "lamp")
            put.visible_camera = False
            put.visible_glossy = y > 1
            under = self.o + Vector((W / 2 if x is None else x, y, 0))
            look(put, under + Vector((0, 0, H - 0.08)), under)


WARM, GOLD, AMBER, SOFT = (1, 0.62, 0.32), (1, 0.56, 0.25), (1, 0.50, 0.19), (1, 0.70, 0.42)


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
        a = TAU * (i / 4 + t / 4)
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


ROOMS = {
    (0, 6): stars,
    (1, 6): painter,
    (2, 6): toast,
    (3, 6): yoga,
    (0, 5): reader,
    (1, 5): piano,
    (2, 5): gardener,
    (3, 5): ladder,
    (0, 4): baby,
    (1, 4): party,
    (2, 4): architect,
    (3, 4): caller,
    (0, 3): dancing,
    (1, 3): dinner,
    (2, 3): jumping,
    (3, 3): cello,
    (0, 2): cook,
    (1, 2): waving,
    (2, 2): film,
    (3, 2): lifting,
    (0, 1): rocking,
    (1, 1): library,
    (2, 1): chasing,
    (3, 1): story,
    (0, 0): workshop,
    (1, 0): moving,
    (2, 0): dog,
    (3, 0): chess,
}
