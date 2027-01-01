from __future__ import annotations

import math
from dataclasses import dataclass

import bpy
from mathutils import Vector


def mesh(name, points, faces, of):
    made = bpy.data.meshes.new(name)
    made.from_pydata(points, [], faces)
    made.polygons.foreach_set("use_smooth", [True] * len(faces))
    made.materials.append(of)
    put = bpy.data.objects.new(name, made)
    bpy.context.scene.collection.objects.link(put)
    return put


def tube(path, widths, depths, side, of, sides=14):
    """A body along a path: each ring is an ellipse, as wide along `side` as its width says, with round ends."""
    path = [Vector(p) for p in path]
    start, end = (path[0] - path[1]).normalized(), (path[-1] - path[-2]).normalized()
    rings = []
    for turn in (80, 55, 28):
        a = math.radians(turn)
        rings.append(
            (
                path[0] + start * math.sin(a) * min(widths[0], depths[0]),
                widths[0] * math.cos(a),
                depths[0] * math.cos(a),
                -start,
            )
        )
    for i, p in enumerate(path):
        along = (path[min(i + 1, len(path) - 1)] - path[max(i - 1, 0)]).normalized()
        rings.append((p, widths[i], depths[i], along))
    for turn in (28, 55, 80):
        a = math.radians(turn)
        rings.append(
            (
                path[-1] + end * math.sin(a) * min(widths[-1], depths[-1]),
                widths[-1] * math.cos(a),
                depths[-1] * math.cos(a),
                end,
            )
        )
    points, faces = [], []
    for centre, wide, deep, along in rings:
        u = Vector(side) - along * Vector(side).dot(along)
        u = u.normalized() if u.length > 1e-3 else along.orthogonal().normalized()
        w = along.cross(u)
        for k in range(sides):
            a = 2 * math.pi * k / sides
            points.append(centre + u * math.cos(a) * wide + w * math.sin(a) * deep)
    for r in range(len(rings) - 1):
        for k in range(sides):
            a, b = r * sides + k, r * sides + (k + 1) % sides
            faces.append((a, b, b + sides, a + sides))
    faces += [tuple(range(sides))[::-1], tuple(range(len(points) - sides, len(points)))]
    return mesh("limb", points, faces, of)


def blob(at, radii, axes, of):
    points, faces, n, m = [], [], 16, 10
    for i in range(m + 1):
        a = math.pi * i / m
        for k in range(n):
            b = 2 * math.pi * k / n
            local = (math.sin(a) * math.cos(b) * radii[0], math.sin(a) * math.sin(b) * radii[1], math.cos(a) * radii[2])
            points.append(Vector(at) + axes[0] * local[0] + axes[1] * local[1] + axes[2] * local[2])
    for i in range(m):
        for k in range(n):
            a, b = i * n + k, i * n + (k + 1) % n
            faces.append((a, b, b + n, a + n))
    return mesh("blob", points, faces, of)


def bend(root, goal, upper, lower, hint):
    """Where the elbow or the knee is, for a hand or foot that reaches as far as it can towards its goal."""
    way = goal - root
    far = min(max(way.length, abs(upper - lower) + 0.01), (upper + lower) * 0.999)
    way.normalize()
    along = (upper**2 - lower**2 + far**2) / (2 * far)
    out = math.sqrt(max(upper**2 - along**2, 0))
    hint = hint - way * hint.dot(way)
    hint = hint.normalized() if hint.length > 1e-4 else way.orthogonal().normalized()
    return root + way * along + hint * out, root + way * far


@dataclass
class Pose:
    """In metres for somebody 1.75 tall. Places are (to the side, forward, up) from the ground below the hips."""

    hips: float = 0.93
    lean: float = 0.0
    sway: float = 0.0
    nod: float = 0.0
    tilt: float = 0.0
    look: float = 0.0
    hands: tuple = ((-0.27, 0.05, 0.80), (0.27, 0.05, 0.80))
    feet: tuple = ((-0.11, 0.0, 0.05), (0.11, 0.0, 0.05))
    elbows: tuple = ((-0.5, -1.0, -0.4), (0.5, -1.0, -0.4))


@dataclass
class Look:
    skin: object
    hair: object
    top: object
    legs: object
    shoes: object
    hair_cut: str = "short"
    dress: bool = False
    sleeves: bool = True
    build: float = 1.0


def sitting(seat=0.46, **more):
    return Pose(
        **{
            "hips": seat + 0.10,
            "feet": ((-0.11, 0.42, 0.05), (0.11, 0.42, 0.05)),
            "hands": ((-0.13, 0.36, seat + 0.2), (0.13, 0.36, seat + 0.2)),
            **more,
        }
    )


UP = Vector((0, 0, 1))
SIDES = (-1, 1)


class Figure:
    def __init__(self, at, facing, tall, pose: Pose, look: Look):
        a = math.radians(facing)
        self.pose, self.look = pose, look
        self.k, self.b = tall / 1.75, look.build
        self.child = tall < 1.35
        self.forward, self.side = Vector((math.sin(a), -math.cos(a), 0)), Vector((math.cos(a), math.sin(a), 0))
        self.ground = Vector(at)
        lean, sway = math.radians(pose.lean), math.radians(pose.sway)
        spine = (UP * math.cos(lean) + self.forward * math.sin(lean)).normalized()
        self.spine = (spine * math.cos(sway) + self.side * math.sin(sway)).normalized()
        self.across = (self.side - self.spine * self.side.dot(self.spine)).normalized()
        self.hips = self.there((0, 0, pose.hips))

    def there(self, p):
        return self.ground + (self.side * p[0] + self.forward * p[1] + UP * p[2]) * self.k

    def at_spine(self, high):
        return self.hips + self.spine * high * self.k

    def along_spine(self, highs, widths, depths, of):
        full = self.k * self.b
        tube([self.at_spine(h) for h in highs], [w * full for w in widths], [d * full for d in depths], self.across, of)

    def torso(self):
        if not self.look.dress:
            self.along_spine((-0.05, 0.02, 0.09), (0.150, 0.162, 0.146), (0.100, 0.110, 0.102), self.look.legs)
        self.along_spine(
            (0.07, 0.12, 0.24, 0.40, 0.50),
            (0.155, 0.140, 0.140, 0.175, 0.120),
            (0.105, 0.10, 0.098, 0.108, 0.075),
            self.look.top,
        )

    def head_axes(self):
        nod, tilt, turn = (math.radians(d) for d in (self.pose.nod, self.pose.tilt, self.pose.look))
        face = self.forward * math.cos(turn) + self.side * math.sin(turn)
        crown = (self.spine * math.cos(nod) + face * math.sin(nod)).normalized()
        ear = crown.cross(face).normalized() * -1
        crown = (crown * math.cos(tilt) + ear * math.sin(tilt)).normalized()
        nose = ear.cross(crown) * -1
        return ear, nose if nose.dot(face) > 0 else -nose, crown

    def head(self):
        k, skin, axes = self.k, self.look.skin, self.head_axes()
        r = k * (1.22 if self.child else 1.0)
        middle = self.at_spine(0.53) + axes[2] * 0.165 * k * (1.1 if self.child else 1)
        tube([self.at_spine(0.49), middle], [0.05 * k, 0.048 * k], [0.052 * k, 0.05 * k], self.across, skin)
        blob(middle, (0.076 * r, 0.094 * r, 0.115 * r), axes, skin)
        self.hair(middle, axes, r)

    def hair(self, head, axes, r):
        ear, nose, crown = axes
        cut, of = self.look.hair_cut, self.look.hair
        back = head - nose * 0.022 * r + crown * 0.022 * r

        def lock(places, widths, depths):
            path = [back + nose * n * r + crown * c * r for n, c in places]
            tube(path, [w * r for w in widths], [d * r for d in depths], ear, of)

        blob(back, (0.086 * r, 0.096 * r, 0.112 * r), axes, of)
        if cut == "bun":
            blob(head + crown * 0.125 * r - nose * 0.06 * r, (0.05 * r, 0.05 * r, 0.05 * r), axes, of)
        if cut == "long":
            lock(((0, 0), (-0.03, -0.13), (-0.03, -0.25)), (0.088, 0.10, 0.085), (0.07, 0.06, 0.04))
        if cut == "tail":
            lock(((-0.09, 0.03), (-0.15, -0.05), (-0.12, -0.20)), (0.03, 0.04, 0.018), (0.03, 0.04, 0.018))

    def arm(self, i):
        k, b, look = self.k, self.b, self.look
        shoulder = self.at_spine(0.445) + self.across * SIDES[i] * 0.178 * k * b
        out, ahead, high = self.pose.elbows[i]
        hint = self.side * out + self.forward * ahead + UP * high
        elbow, hand = bend(shoulder, self.there(self.pose.hands[i]), 0.29 * k, 0.265 * k, hint)
        upper, lower = [0.052 * k * b, 0.042 * k * b], [0.041 * k * b, 0.030 * k]
        tube([shoulder, elbow], upper, upper, self.across, look.top)
        tube([elbow, hand], lower, lower, self.across, look.top if look.sleeves else look.skin)
        reach = (hand - elbow).normalized()
        palm = reach.orthogonal().normalized()
        blob(hand + reach * 0.045 * k, (0.032 * k, 0.032 * k, 0.055 * k), (palm, reach.cross(palm), reach), look.skin)

    def leg(self, i):
        k, b, look = self.k, self.b, self.look
        outwards = self.side * SIDES[i]
        root = self.hips + outwards * 0.082 * k * b
        goal = self.there(self.pose.feet[i]) + UP * 0.03 * k
        knee, foot = bend(root, goal, 0.43 * k, 0.43 * k, self.forward + outwards * 0.15)
        of = look.skin if look.dress else look.legs
        tube([root, knee], [0.082 * k * b, 0.056 * k * b], [0.085 * k * b, 0.058 * k * b], self.side, of)
        tube([knee, foot], [0.055 * k * b, 0.038 * k], [0.058 * k * b, 0.038 * k], self.side, of)
        toe = (self.forward + outwards * 0.2).normalized()
        sole = foot + toe * 0.06 * k - UP * 0.03 * k
        blob(sole, (0.042 * k, 0.12 * k, 0.045 * k), (toe.cross(UP), toe, UP), look.shoes)
        return knee

    def skirt(self, knees):
        k, hem = self.k, (knees[0] + knees[1]) / 2
        tube(
            [self.at_spine(0.10), self.hips, self.hips.lerp(hem, 0.6), hem],
            [0.13 * k, 0.17 * k, 0.215 * k, 0.24 * k],
            [0.10 * k, 0.13 * k, 0.17 * k, 0.19 * k],
            self.side,
            self.look.top,
        )


def person(at, facing, tall, pose: Pose, look: Look):
    figure = Figure(at, facing, tall, pose, look)
    figure.torso()
    figure.head()
    knees = []
    for i in range(len(SIDES)):
        figure.arm(i)
        knees.append(figure.leg(i))
    if look.dress:
        figure.skirt(knees)
