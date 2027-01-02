# /// script
# requires-python = "==3.13.*"
# dependencies = ["bpy==5.3.1"]
# ///

from __future__ import annotations

import argparse
from pathlib import Path

import bpy
from building import building
from furnishing import Room
from rooms import ROOMS

REPO = Path(__file__).resolve().parents[4]
INSTALLER = REPO / "apps/archicad-addon/installer/windows/art/evening"
ONBOARDING = REPO / "apps/workspace/ui/features/onboarding/assets"
WIDTH, HEIGHT, MOMENTS = 840, 1160, 48
ONBOARDING_WIDTH, ONBOARDING_PERCENT = 1276, 150
HOUSE = {"left": 114, "right": 726, "top": 43, "bottom": 1000}


def furnish(moment, lit=True):
    for (bay, storey), happens in ROOMS.items():
        happens(Room(bay, storey, lit), moment / MOMENTS)
    if not lit:
        for lamp in ("bulb", "shade", "fairy", "star", "screen"):
            bpy.data.materials[lamp].node_tree.nodes["Principled BSDF"].inputs["Emission Strength"].default_value = 0


def clear(bare):
    for thing in list(bpy.data.objects):
        if thing not in bare:
            bpy.data.objects.remove(thing)
    bpy.data.orphans_purge(do_local_ids=True)


def expose(percent, samples):
    here = bpy.context.scene
    here.render.engine = "CYCLES"
    here.cycles.samples, here.cycles.seed, here.cycles.max_bounces = samples, 1, 8
    here.cycles.use_adaptive_sampling, here.cycles.adaptive_threshold = True, 0.02
    here.cycles.use_denoising, here.cycles.denoiser = True, "OPENIMAGEDENOISE"
    here.view_settings.view_transform, here.view_settings.exposure = "AgX", 0.55
    here.render.resolution_x, here.render.resolution_y = WIDTH, HEIGHT
    here.render.resolution_percentage = percent
    here.render.use_persistent_data = True
    here.render.image_settings.file_format, here.render.image_settings.quality = "JPEG", 88


def take(name, to, only_house=False):
    into = bpy.context.scene.render
    into.use_border = into.use_crop_to_border = only_house
    into.border_min_x, into.border_max_x = HOUSE["left"] / WIDTH, HOUSE["right"] / WIDTH
    into.border_min_y, into.border_max_y = 1 - HOUSE["bottom"] / HEIGHT, 1 - HOUSE["top"] / HEIGHT
    into.filepath = str(to / name) + into.file_extension
    bpy.ops.render.render(write_still=True)


def onboarding(to):
    into = bpy.context.scene.render
    into.resolution_x, into.resolution_percentage = ONBOARDING_WIDTH, ONBOARDING_PERCENT
    into.image_settings.file_format, into.image_settings.quality = "WEBP", 84
    furnish(0)
    take("evening-house", to)


def main():
    options = argparse.ArgumentParser(
        description="Renders the Windows installer's picture: a house at dusk and a round of its evening."
    )
    options.add_argument("--proof", type=Path, help="write the pictures into this folder instead of the installer's")
    options.add_argument("--moments", type=int, nargs="*", help="these of the round; none: only the two whole pictures")
    options.add_argument("--percent", type=int, default=100)
    options.add_argument("--samples", type=int, default=24)
    options.add_argument("--onboarding", action="store_true", help="the lit house, wider and larger, for the app")
    chosen = options.parse_args()
    to = (chosen.proof or (ONBOARDING if chosen.onboarding else INSTALLER)).resolve()
    building()
    expose(chosen.percent, chosen.samples)
    if chosen.onboarding:
        return onboarding(to)
    bare = set(bpy.data.objects)
    for moment in range(MOMENTS) if chosen.moments is None else chosen.moments:
        clear(bare)
        furnish(moment)
        take(f"life-{moment:02d}", to, only_house=True)
    if not chosen.moments:
        clear(bare)
        furnish(0)
        take("lit", to)
        clear(bare)
        furnish(0, lit=False)
        take("dark", to)


if __name__ == "__main__":
    main()
