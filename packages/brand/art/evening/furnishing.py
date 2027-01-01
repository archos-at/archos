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
from people import blob
from people import person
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
