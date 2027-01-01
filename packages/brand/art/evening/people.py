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


def person(at, facing, tall, pose: Pose, look: Look):
    k, a = tall / 1.75, math.radians(facing)
    forward, side, up = Vector((math.sin(a), -math.cos(a), 0)), Vector((math.cos(a), math.sin(a), 0)), Vector((0, 0, 1))
    ground, b = Vector(at), look.build
    child = tall < 1.35

    def there(p):
        return ground + (side * p[0] + forward * p[1] + up * p[2]) * k

    lean, sway = math.radians(pose.lean), math.radians(pose.sway)
    spine = (up * math.cos(lean) + forward * math.sin(lean)).normalized()
    spine = (spine * math.cos(sway) + side * math.sin(sway)).normalized()
    across = (side - spine * side.dot(spine)).normalized()
    hips = there((0, 0, pose.hips))

    def at_spine(high):
        return hips + spine * high * k

    if not look.dress:
        tube(
            [at_spine(-0.05), at_spine(0.02), at_spine(0.09)],
            [0.150 * k * b, 0.162 * k * b, 0.146 * k * b],
            [0.100 * k * b, 0.110 * k * b, 0.102 * k * b],
            across,
            look.legs,
        )
    tube(
        [at_spine(0.07), at_spine(0.12), at_spine(0.24), at_spine(0.40), at_spine(0.50)],
        [0.155 * k * b, 0.140 * k * b, 0.140 * k * b, 0.175 * k * b, 0.120 * k * b],
        [0.105 * k * b, 0.10 * k * b, 0.098 * k * b, 0.108 * k * b, 0.075 * k * b],
        across,
        look.top,
    )
    # head
    nod, tilt, turn = math.radians(pose.nod), math.radians(pose.tilt), math.radians(pose.look)
    face = forward * math.cos(turn) + side * math.sin(turn)
    crown = (spine * math.cos(nod) + face * math.sin(nod)).normalized()
    ear = (crown.cross(face)).normalized() * -1
    crown = (crown * math.cos(tilt) + ear * math.sin(tilt)).normalized()
    nose = ear.cross(crown) * -1
    nose = nose if nose.dot(face) > 0 else -nose
    grow = 1.22 if child else 1.0
    neck = at_spine(0.53)
    head = neck + crown * 0.165 * k * (1.1 if child else 1)
    tube([at_spine(0.49), head], [0.05 * k, 0.048 * k], [0.052 * k, 0.05 * k], across, look.skin)
    blob(head, (0.076 * k * grow, 0.094 * k * grow, 0.115 * k * grow), (ear, nose, crown), look.skin)
    back, r = head - nose * 0.022 * k * grow + crown * 0.022 * k * grow, k * grow
    if look.hair_cut != "bald":
        blob(back, (0.086 * r, 0.096 * r, 0.112 * r), (ear, nose, crown), look.hair)
    if look.hair_cut == "bun":
        blob(head + crown * 0.125 * r - nose * 0.06 * r, (0.05 * r, 0.05 * r, 0.05 * r), (ear, nose, crown), look.hair)
    if look.hair_cut == "long":
        tube(
            [back, back - crown * 0.13 * r - nose * 0.03 * r, back - crown * 0.25 * r - nose * 0.03 * r],
            [0.088 * r, 0.10 * r, 0.085 * r],
            [0.07 * r, 0.06 * r, 0.04 * r],
            ear,
            look.hair,
        )
    if look.hair_cut == "tail":
        tube(
            [
                back - nose * 0.09 * r + crown * 0.03 * r,
                back - nose * 0.15 * r - crown * 0.05 * r,
                back - nose * 0.12 * r - crown * 0.20 * r,
            ],
            [0.03 * r, 0.04 * r, 0.018 * r],
            [0.03 * r, 0.04 * r, 0.018 * r],
            ear,
            look.hair,
        )
    # arms
    for i, sign in enumerate((-1, 1)):
        shoulder = at_spine(0.445) + across * sign * 0.178 * k * b
        hint = side * pose.elbows[i][0] + forward * pose.elbows[i][1] + up * pose.elbows[i][2]
        elbow, hand = bend(shoulder, there(pose.hands[i]), 0.29 * k, 0.265 * k, hint)
        tube([shoulder, elbow], [0.052 * k * b, 0.042 * k * b], [0.052 * k * b, 0.042 * k * b], across, look.top)
        tube(
            [elbow, hand],
            [0.041 * k * b, 0.030 * k],
            [0.041 * k * b, 0.030 * k],
            across,
            look.top if look.sleeves else look.skin,
        )
        reach = (hand - elbow).normalized()
        blob(
            hand + reach * 0.045 * k,
            (0.032 * k, 0.032 * k, 0.055 * k),
            (reach.orthogonal().normalized(), reach.cross(reach.orthogonal().normalized()), reach),
            look.skin,
        )
    # legs
    ends = []
    for i, sign in enumerate((-1, 1)):
        root = hips + side * sign * 0.082 * k * b
        knee, foot = bend(root, there(pose.feet[i]) + up * 0.03 * k, 0.43 * k, 0.43 * k, forward + side * sign * 0.15)
        ends.append((knee, foot))
        tube(
            [root, knee],
            [0.082 * k * b, 0.056 * k * b],
            [0.085 * k * b, 0.058 * k * b],
            side,
            look.skin if look.dress else look.legs,
        )
        tube(
            [knee, foot],
            [0.055 * k * b, 0.038 * k],
            [0.058 * k * b, 0.038 * k],
            side,
            look.skin if look.dress else look.legs,
        )
        toe = (forward + side * sign * 0.2).normalized()
        blob(
            foot + toe * 0.06 * k - up * 0.03 * k,
            (0.042 * k, 0.12 * k, 0.045 * k),
            (toe.cross(up), toe, up),
            look.shoes,
        )
    if look.dress:
        middle = (ends[0][0] + ends[1][0]) / 2
        tube(
            [at_spine(0.10), hips, hips.lerp(middle, 0.6), middle],
            [0.13 * k, 0.17 * k, 0.215 * k, 0.24 * k],
            [0.10 * k, 0.13 * k, 0.17 * k, 0.19 * k],
            side,
            look.top,
        )
    return head
