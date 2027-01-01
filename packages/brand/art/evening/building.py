from __future__ import annotations

import random

import bpy
from mathutils import Vector

BAYS, STOREYS, BAY, STOREY, LOGGIA = 4, 7, 3.4, 3.1, 1.5
HALF, TOP = BAYS * BAY / 2, STOREYS * STOREY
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


def opening(bay, storey, of):
    left, floor = -HALF + bay * BAY + 0.14, storey * STOREY + 0.16
    right, ceiling, glass = left + BAY - 0.28, floor + STOREY - 0.32, LOGGIA
    box((left, glass + 4, floor), (right, glass + 4.1, ceiling), of["plaster"])
    box((left, glass, floor), (right, glass + 0.08, floor + 0.06), of["wood"], 0.004)
    box((left, glass, ceiling - 0.1), (right, glass + 0.08, ceiling), of["wood"], 0.004)
    for x in (left, right - 0.06):
        box((x, glass, floor), (x + 0.06, glass + 0.08, ceiling), of["wood"], 0.004)
    for bar in range(17):
        x = left + (right - left) * (bar + 0.5) / 17
        box((x - 0.009, 0.08, floor), (x + 0.009, 0.1, floor + 1), of["steel"])
    box((left, 0.07, floor + 1), (right, 0.115, floor + 1.035), of["steel"])


def shore(chance):
    water = material("water", (0.05, 0.05, 0.055), 0.12, 0.06, 3, 0.3)
    woods = material("woods", (0.02, 0.025, 0.035), 1)
    box((-300, -60, -0.3), (300, 400, 0), water)
    for _ in range(90):
        x, high = chance.uniform(-60, 60), chance.uniform(2.2, 5.2)
        ball((x, chance.uniform(60, 80), high * 0.5), 1, woods, 3, (chance.uniform(2, 5), 2, high))


def building():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    sky()
    of = {
        "concrete": material("concrete", (0.42, 0.39, 0.37), 0.85, 0.25, 14, 0.12),
        "steel": material("steel", (0.05, 0.045, 0.045), 0.5),
        "wood": material("wood", (0.30, 0.17, 0.09), 0.6, 0.1, 6, 0.25, (8, 8, 0.6)),
        "plaster": material("plaster", (0.7, 0.66, 0.6), 0.9),
    }
    frame(of["concrete"])
    for bay in range(BAYS):
        for storey in range(STOREYS):
            opening(bay, storey, of)
    shore(random.Random(4))
    eye = bpy.data.cameras.new("eye")
    eye.lens, eye.sensor_fit, eye.sensor_height, eye.shift_y = 52, "VERTICAL", 36, 0.115
    put = place(eye, "eye")
    look(put, (0, -38, 6.5), (0, 0, 6.5))
    bpy.context.scene.camera = put
