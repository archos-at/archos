# /// script
# requires-python = "==3.13.*"
# dependencies = ["bpy==5.3.1"]
# ///

from __future__ import annotations

import argparse
import random
from pathlib import Path

import bpy
from mathutils import Vector

REPO = Path(__file__).resolve().parents[4]
INSTALLER = REPO / "apps/archicad-addon/installer/windows/art"
WIDTH, HEIGHT, MOMENTS = 840, 1160, 14
BAYS, STOREYS, BAY, STOREY, LOGGIA = 4, 7, 3.4, 3.1, 1.5
HALF, TOP = BAYS * BAY / 2, STOREYS * STOREY
ALREADY_HOME = 2
LAMPS = [(1, 0.58, 0.26), (1, 0.66, 0.36), (1, 0.52, 0.2), (1, 0.72, 0.45)]
SKY = [
    (0, (0.10, 0.09, 0.12)),
    (0.03, (0.62, 0.36, 0.26)),
    (0.16, (0.22, 0.25, 0.42)),
    (0.6, (0.05, 0.09, 0.22)),
]


def material(name, colour, rough, bump=0.0, grain=8.0, spread=0.0, stretch=(1, 1, 1)):
    made = bpy.data.materials.new(name)
    made.use_nodes = True
    tree = made.node_tree
    surface = tree.nodes["Principled BSDF"]
    surface.inputs["Base Color"].default_value = (*colour, 1)
    surface.inputs["Roughness"].default_value = rough
    if not bump:
        return made
    place, scaled = tree.nodes.new("ShaderNodeTexCoord"), tree.nodes.new("ShaderNodeMapping")
    scaled.inputs["Scale"].default_value = stretch
    tree.links.new(place.outputs["Object"], scaled.inputs[0])

    def noise(scale, detail, roughness):
        node = tree.nodes.new("ShaderNodeTexNoise")
        node.inputs["Scale"].default_value = scale
        node.inputs["Detail"].default_value = detail
        node.inputs["Roughness"].default_value = roughness
        tree.links.new(scaled.outputs[0], node.inputs["Vector"])
        return node.outputs[0]

    relief = tree.nodes.new("ShaderNodeBump")
    relief.inputs["Strength"].default_value = bump
    relief.inputs["Distance"].default_value = 0.02
    tree.links.new(noise(grain, 8, 0.65), relief.inputs["Height"])
    tree.links.new(relief.outputs[0], surface.inputs["Normal"])
    shades = tree.nodes.new("ShaderNodeValToRGB")
    for stop, at, much in zip(shades.color_ramp.elements, (0.3, 0.7), (1 - spread, 1 + spread), strict=True):
        stop.position = at
        stop.color = (*[min(1, part * much) for part in colour], 1)
    tree.links.new(noise(grain / 6, 6, 0.5), shades.inputs[0])
    tree.links.new(shades.outputs[0], surface.inputs["Base Color"])
    return made


def place(thing, name):
    put = bpy.data.objects.new(name, thing)
    bpy.context.scene.collection.objects.link(put)
    return put


def look(put, at, to):
    put.location = at
    put.rotation_euler = (Vector(to) - Vector(at)).to_track_quat("-Z", "Y").to_euler()


def box(low, high, of, edge=0.0):
    mesh = bpy.data.meshes.new("box")
    corners = [(x, y, z) for x in (low[0], high[0]) for y in (low[1], high[1]) for z in (low[2], high[2])]
    sides = [(0, 1, 3, 2), (4, 6, 7, 5), (0, 4, 5, 1), (2, 3, 7, 6), (0, 2, 6, 4), (1, 5, 7, 3)]
    mesh.from_pydata(corners, [], sides)
    mesh.materials.append(of)
    put = place(mesh, "box")
    if edge:
        worn = put.modifiers.new("edge", "BEVEL")
        worn.width, worn.segments = edge, 2


def ball(at, radius, of, detail=1, scale=(1, 1, 1)):
    bpy.ops.mesh.primitive_ico_sphere_add(radius=radius, subdivisions=detail, location=at)
    bpy.context.object.scale = scale
    bpy.context.object.data.materials.append(of)


def sky():
    world = bpy.data.worlds.new("sky")
    bpy.context.scene.world = world
    world.use_nodes = True
    tree = world.node_tree
    where, parts = tree.nodes.new("ShaderNodeTexCoord"), tree.nodes.new("ShaderNodeSeparateXYZ")
    ramp = tree.nodes.new("ShaderNodeValToRGB")
    tree.links.new(where.outputs["Generated"], parts.inputs[0])
    tree.links.new(parts.outputs[2], ramp.inputs[0])
    tree.links.new(ramp.outputs[0], tree.nodes["Background"].inputs[0])
    tree.nodes["Background"].inputs[1].default_value = 0.55
    stops = ramp.color_ramp.elements
    while len(stops) < len(SKY):
        stops.new(0.5)
    for stop, (height, colour) in zip(stops, SKY, strict=True):
        stop.position, stop.color = height, (*colour, 1)


def frame(concrete):
    for storey in range(STOREYS + 1):
        level = storey * STOREY
        box((-HALF - 0.15, 0, level - 0.16), (HALF + 0.15, 12, level + 0.16), concrete, 0.015)
    for bay in range(BAYS + 1):
        x = -HALF + bay * BAY
        box((x - 0.14, 0.03, 0.05), (x + 0.14, 11.9, TOP), concrete)
    box((-HALF - 0.15, 0, TOP + 0.16), (HALF + 0.15, 0.25, TOP + 0.9), concrete, 0.015)


def home(bay, storey, lit, of):
    chance = random.Random(bay * 31 + storey)
    left, floor = -HALF + bay * BAY + 0.14, storey * STOREY + 0.16
    right, ceiling, glass = left + BAY - 0.28, floor + STOREY - 0.32, LOGGIA
    wide = right - left
    box((left, glass + 4, floor), (right, glass + 4.1, ceiling), of["plaster"])
    split = left + wide * chance.choice([0.34, 0.5, 0.66])
    box((left, glass, floor), (right, glass + 0.08, floor + 0.12), of["wood"], 0.004)
    box((left, glass, ceiling - 0.1), (right, glass + 0.08, ceiling), of["wood"], 0.004)
    for x in (left, split - 0.04, right - 0.08):
        box((x, glass, floor), (x + 0.08, glass + 0.08, ceiling), of["wood"], 0.004)
    if chance.random() < 0.45:
        start, folds, drawn = (left + 0.1 if chance.random() < 0.5 else right - 0.1 - wide * 0.28), 14, wide * 0.28
        for fold in range(folds):
            x, y = start + drawn * fold / folds, glass + 0.25 + 0.05 * (fold % 2)
            box((x, y, floor + 0.04), (x + drawn / folds * 0.9, y + 0.04, ceiling - 0.05), of["curtain"], 0.01)
    if chance.random() < 0.6:
        size = (chance.uniform(0.8, 1.5), chance.uniform(0.8, 2.1))
        box((left + 0.6, glass + 3.2, floor), (left + 0.6 + size[0], glass + 3.9, floor + size[1]), of["wood"], 0.01)
    if chance.random() < 0.4:
        x = left + chance.uniform(0.9, 1.9)
        box((x, glass + 1.8, floor + 0.7), (x + 1, glass + 2.5, floor + 0.75), of["steel"], 0.005)
    for bar in range(23):
        x = left + wide * (bar + 0.5) / 23
        box((x - 0.012, 0.08, floor), (x + 0.012, 0.104, floor + 1), of["steel"])
    box((left, 0.07, floor + 1), (right, 0.115, floor + 1.04), of["steel"])
    if chance.random() < 0.35:
        for _ in range(26):
            radius = chance.uniform(0.06, 0.16)
            x, y, z = chance.gauss(0, 0.18), chance.gauss(0, 0.15), chance.gauss(0, 0.22)
            at = (left + 0.5 + x, 0.65 + y, floor + 0.75 + z)
            ball(at, radius, of["leaf"])
        box((left + 0.32, 0.47, floor), (left + 0.68, 0.83, floor + 0.42), of["concrete"], 0.01)
    if lit:
        middle = (left + right) / 2
        lamp = bpy.data.lights.new("lamp", "AREA")
        lamp.size = 0.7
        at = (middle + chance.uniform(-0.5, 0.5), glass + 2.1, ceiling - 0.25)
        lamp.energy = chance.uniform(55, 105)
        lamp.color = chance.choice(LAMPS)
        look(place(lamp, "lamp"), at, (middle, glass + 2.1, floor))


def shore(chance):
    water = material("water", (0.05, 0.05, 0.055), 0.12, 0.06, 3, 0.3)
    woods = material("woods", (0.02, 0.025, 0.035), 1)
    box((-300, -60, -0.3), (300, 400, 0), water)
    for _ in range(90):
        x, high = chance.uniform(-60, 60), chance.uniform(2.2, 5.2)
        ball((x, chance.uniform(60, 80), high * 0.5), 1, woods, 3, (chance.uniform(2, 5), 2, high))


def scene(moment):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    sky()
    chance = random.Random(4)
    of = {
        "concrete": material("concrete", (0.42, 0.39, 0.37), 0.85, 0.25, 14, 0.12),
        "steel": material("steel", (0.05, 0.045, 0.045), 0.5),
        "wood": material("wood", (0.30, 0.17, 0.09), 0.6, 0.1, 6, 0.25, (8, 8, 0.6)),
        "plaster": material("plaster", (0.7, 0.66, 0.6), 0.9),
        "curtain": material("curtain", (0.75, 0.68, 0.58), 0.9),
        "leaf": material("leaf", (0.05, 0.08, 0.04), 0.9),
    }
    frame(of["concrete"])
    homes = [(bay, storey) for bay in range(BAYS) for storey in range(STOREYS)]
    order = homes[:]
    chance.shuffle(order)
    lit = order[: round(ALREADY_HOME + moment / (MOMENTS - 1) * (len(homes) - ALREADY_HOME))]
    for bay, storey in homes:
        home(bay, storey, (bay, storey) in lit, of)
    shore(chance)
    eye = bpy.data.cameras.new("eye")
    eye.lens, eye.sensor_fit, eye.sensor_height, eye.shift_y = 52, "VERTICAL", 36, 0.115
    put = place(eye, "eye")
    look(put, (0, -38, 6.5), (0, 0, 6.5))
    bpy.context.scene.camera = put


def render(moment, percent, samples, to):
    scene(moment)
    here = bpy.context.scene
    here.render.engine = "CYCLES"
    here.cycles.samples, here.cycles.seed, here.cycles.max_bounces = samples, 1, 8
    here.cycles.use_adaptive_sampling, here.cycles.adaptive_threshold = True, 0.02
    here.cycles.use_denoising, here.cycles.denoiser = True, "OPENIMAGEDENOISE"
    here.view_settings.view_transform, here.view_settings.exposure = "AgX", 0.55
    here.render.resolution_x, here.render.resolution_y = WIDTH, HEIGHT
    here.render.resolution_percentage = percent
    here.render.image_settings.file_format, here.render.image_settings.quality = "JPEG", 88
    here.render.filepath = str(to / f"evening-{moment}.jpg")
    bpy.ops.render.render(write_still=True)


def main():
    options = argparse.ArgumentParser(
        description="Renders the Windows installer's picture: a house at dusk whose windows light up one after another."
    )
    options.add_argument("--proof", type=Path, help="write the pictures into this folder instead of the installer's")
    options.add_argument("--moment", type=int, choices=range(MOMENTS), help="only this one of them")
    options.add_argument("--percent", type=int, default=100)
    options.add_argument("--samples", type=int, default=48)
    chosen = options.parse_args()
    for moment in range(MOMENTS) if chosen.moment is None else [chosen.moment]:
        render(moment, chosen.percent, chosen.samples, (chosen.proof or INSTALLER).resolve())


if __name__ == "__main__":
    main()
