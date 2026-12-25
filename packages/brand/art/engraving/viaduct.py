# /// script
# requires-python = ">=3.12"
# dependencies = [
#   "embreex==4.4.0.post1",
#   "mapbox-earcut==2.1.0",
#   "numpy==2.5.5",
#   "pillow==13.0.0",
#   "shapely==2.2.0",
# ]
# ///

from __future__ import annotations

import argparse
import json
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

import mapbox_earcut
import numpy as np
from embreex import rtcore_scene
from embreex.mesh_construction import TriangleMesh
from PIL import Image
from shapely import LineString
from shapely import Polygon
from shapely import box
from shapely import contains_xy
from shapely import union_all
from shapely.geometry.polygon import orient

REPO = Path(__file__).resolve().parents[4]
MASTER = REPO / "apps/website/src/assets/media/footer-viaduct.webp"
DRAWING = REPO / "apps/website/src/data/footer-viaduct.json"

WIDTH, HEIGHT = 1440, 800
HORIZON = 476.0
FOCAL = 900.0
EYE = np.array([0.0, -70.0, 3.2])
INK, PAPER = (0x0F, 0x0E, 0x0D), (0xF5, 0xF4, 0xF2)

BAY, PIER, DEPTH = 9.0, 1.9, 5.0
RADIUS = (BAY - PIER) / 2
SPRING, GALLERY, GALLERY_SPRING, DECK = 9.4, 14.5, 16.2, 18.4
SMALL_BAY, SMALL_RADIUS = BAY / 3, 0.95
BENDS_AT, BEARING = 210.0, np.radians(25)
COURSE = 0.42
FIRST_BAY, LAST_BAY = -14, 7
LEDGES = ((GALLERY - 0.5, GALLERY, 0.3), (DECK - 0.5, DECK, 0.42))

SUN = np.array([22.0, HORIZON - 172.0])
SUN_RADIUS = 164.0

FRONT, REVEAL, LEDGE, HILL = 0, 1, 2, 3


def noise(x, y, seed=0):
    xi, yi = np.floor(x), np.floor(y)
    fx, fy = x - xi, y - yi
    fx, fy = fx * fx * (3 - 2 * fx), fy * fy * (3 - 2 * fy)
    top = scatter(xi, yi, seed) * (1 - fx) + scatter(xi + 1, yi, seed) * fx
    low = scatter(xi, yi + 1, seed) * (1 - fx) + scatter(xi + 1, yi + 1, seed) * fx
    return top * (1 - fy) + low * fy


def scatter(i, j, seed=0):
    h = (np.asarray(i, np.int64) * 374761393 + np.asarray(j, np.int64) * 668265263 + seed * 144664181) & 0xFFFFFFFF
    h = ((h ^ (h >> 13)) * 1274126177) & 0xFFFFFFFF
    return ((h ^ (h >> 16)) & 0xFFFFFF) / 0xFFFFFF


def stand(s, n, z):
    turn = s / BENDS_AT
    along = BENDS_AT * np.sin(turn) + n * np.sin(turn)
    across = n * np.cos(turn) - BENDS_AT * (1 - np.cos(turn))
    c, k = np.cos(BEARING), np.sin(BEARING)
    return np.stack([along * c + across * k, -along * k + across * c, np.broadcast_to(z, np.shape(along))], -1)


def unstand(p):
    c, k = np.cos(BEARING), np.sin(BEARING)
    along, across = p[..., 0] * c - p[..., 1] * k, p[..., 0] * k + p[..., 1] * c
    turn = np.arctan2(along, across + BENDS_AT)
    return turn * BENDS_AT, np.hypot(along, across + BENDS_AT) - BENDS_AT, p[..., 2]


def project(p):
    d = p - EYE
    return np.stack([d[..., 0] / d[..., 1] * FOCAL, HORIZON - d[..., 2] / d[..., 1] * FOCAL], -1)


def opening(centre, radius, foot, spring, steps):
    a = np.linspace(0, np.pi, steps)
    ring = np.stack([centre + radius * np.cos(a), spring + radius * np.sin(a)], -1)
    return np.vstack([[centre + radius, foot], ring, [centre - radius, foot]])


def small_centres(bay):
    return [bay * BAY + SMALL_BAY * (k + 0.5) for k in range(3)]


def elevation():
    wall = box(FIRST_BAY * BAY, -1, LAST_BAY * BAY, DECK)
    holes = []
    for bay in range(FIRST_BAY, LAST_BAY):
        holes.append(Polygon(opening((bay + 0.5) * BAY, RADIUS, -2, SPRING, 49)))
        holes += [Polygon(opening(c, SMALL_RADIUS, GALLERY, GALLERY_SPRING, 25)) for c in small_centres(bay)]
    return wall.difference(union_all(holes))


def standing():
    reach = [
        (-2, PIER / 2),
        (SPRING, 1.5),
        (SPRING + 1.7, 2.2),
        (LEDGES[0][0], 1.5),
        (GALLERY, 0.5),
        (LEDGES[1][0], -0.6),
        (DECK, None),
    ]
    steps = [box(FIRST_BAY * BAY - 1, low, to, high) for (low, to), (high, _) in zip(reach, reach[1:], strict=False)]
    return union_all(steps)


def solid(shape):
    return [p for p in getattr(shape, "geoms", [shape]) if p.geom_type == "Polygon" and p.area > 1e-6]


def triangles(piece):
    rings = [np.array(r.coords)[:-1] for r in (piece.exterior, *piece.interiors)]
    flat = np.vstack(rings)
    faces = mapbox_earcut.triangulate_float64(flat, np.cumsum([len(r) for r in rings], dtype=np.uint32))
    return flat[faces.reshape(-1, 3)]


def extrude(shape, near, far):
    corners, kinds = [], []
    low, _, high, _ = shape.bounds
    for left in np.arange(np.floor(low), high, 1.0):
        part = shape.intersection(box(left, -9, left + 1, 99))
        for piece in map(orient, solid(part)):
            tri = triangles(piece)
            for n in (near, far):
                corners.append(stand(tri[..., 0], np.full(tri.shape[:2], n), tri[..., 1]))
                kinds.append(np.full(len(tri), FRONT))
    edges = []
    for piece in solid(shape):
        for ring in (piece.exterior, *piece.interiors):
            c = np.array(ring.coords)
            for a, b in zip(c[:-1], c[1:], strict=True):
                cuts = np.linspace(0, 1, max(2, int(np.ceil(abs(b[0] - a[0]))) + 1))[:, None]
                line = a + (b - a) * cuts
                edges += zip(line[:-1], line[1:], strict=True)
    a, b = (np.array(side) for side in zip(*edges, strict=True))
    quad = [stand(p[:, 0], np.full(len(p), n), p[:, 1]) for p, n in ((a, near), (b, near), (b, far), (a, far))]
    for three in ((0, 1, 2), (0, 2, 3)):
        corners.append(np.stack([quad[i] for i in three], 1))
        kinds.append(np.full(len(a), REVEAL))
    return np.concatenate(corners), np.concatenate(kinds)


def masonry(until=None):
    shape = elevation() if until is None else elevation().intersection(until)
    parts = [extrude(shape, 0.0, DEPTH)]
    for low, high, out in LEDGES:
        ledge = box(FIRST_BAY * BAY, low, LAST_BAY * BAY, high)
        ledge = ledge if until is None else ledge.intersection(until)
        corners, kinds = extrude(ledge, -out, DEPTH + out)
        parts.append((corners, np.full(len(kinds), LEDGE)))
    return parts


def hills():
    x, y = np.meshgrid(np.linspace(-1700, 1700, 850), np.linspace(420, 1900, 300))
    ridge = sum(
        (1 - np.abs(2 * noise(x / size, y / size, seed) - 1)) ** 2 * share
        for seed, (size, share) in enumerate([(560, 0.66), (230, 0.28), (110, 0.06)])
    )
    aside = np.clip((np.abs(x / y * FOCAL - SUN[0]) - 60) / 560, 0, 1)
    rise = np.clip((y - 420) / 500, 0, 1)
    z = ridge * rise * (20 + 78 * aside) * (y / 1100) - 1.5
    p = np.stack([x, y, z], -1)
    a, b, c, d = p[:-1, :-1], p[:-1, 1:], p[1:, 1:], p[1:, :-1]
    corners = np.concatenate([np.stack([a, b, c], 2).reshape(-1, 3, 3), np.stack([a, c, d], 2).reshape(-1, 3, 3)])
    return corners, np.full(len(corners), HILL)


class Scene:
    def __init__(self, parts):
        self.corners = np.concatenate([c for c, _ in parts]).astype(np.float32)
        self.kinds = np.concatenate([k for _, k in parts])
        self.scene = rtcore_scene.EmbreeScene()
        self.mesh = TriangleMesh(self.scene, self.corners)

    def look(self, eye, ray):
        ray = ray / np.linalg.norm(ray, axis=-1, keepdims=True)
        eye = np.broadcast_to(eye, ray.shape).astype(np.float32).copy()
        hit = self.scene.run(eye, ray.astype(np.float32).copy(), output=1)
        found = hit["primID"] >= 0
        kind = np.where(found, self.kinds[hit["primID"]], -1)
        normal = hit["Ng"] / np.maximum(np.linalg.norm(hit["Ng"], axis=-1, keepdims=True), 1e-9)
        away = (normal * ray).sum(-1) > 0
        normal[away] *= -1
        far = np.where(found, hit["tfar"], np.inf)
        return far, kind, normal, eye + ray * np.where(found, far, 0)[..., None]


def slope(u, scale):

    def one(axis):
        d = np.abs(np.diff(u, axis=axis))
        pad = [(0, 0), (0, 0)]
        pad[axis] = (1, 0)
        before = np.pad(d, pad, mode="edge")
        pad[axis] = (0, 1)
        return np.minimum(before, np.pad(d, pad, mode="edge"))

    return np.hypot(one(0), one(1)) * scale + 1e-9


def burin(u, tone, scale, run=None):
    run = slope(u, scale) if run is None else run
    gap = np.abs(u - np.round(u)) / run
    half = np.clip(tone, 0, 1) / run / 2
    thick = np.clip(2 * half * scale, 0, 1)
    line = np.clip((np.maximum(half, 0.5 / scale) - gap) * scale + 0.5, 0, 1) * thick
    return np.where(tone >= 0.985, 1.0, line)


def stone(s, n, z, kind):
    row = np.floor(z / COURSE)
    block = np.floor(s / 1.05 + 0.5 * (row % 2) + 0.3 * scatter(row, 1))
    own = scatter(block, row, 7)
    bay = np.floor(s / BAY)
    r = np.hypot(s - (bay + 0.5) * BAY, np.maximum(z - SPRING, 0))
    voussoir = (r > RADIUS) & (r < RADIUS + 0.75) & (z > SPRING)
    angle = np.arctan2(z - SPRING, s - (bay + 0.5) * BAY)
    own = np.where(voussoir, scatter(np.floor(angle / np.pi * 23), bay, 9), own)
    face = 0.19 + 0.20 * (own - 0.4) + 0.10 * np.exp(-z / 3.0) + np.where(voussoir, 0.17, 0)
    for low, _, _ in LEDGES:
        under = low - z
        face = np.where((under > 0) & (under < 1.1), face * (0.25 + 0.68 * under), face)
    into = np.clip(n / DEPTH, 0, 1)
    soffit = np.clip((z - SPRING) / RADIUS, 0, 1) * (z < GALLERY) + np.clip((z - GALLERY_SPRING) / SMALL_RADIUS, 0, 1)
    reveal = (0.30 + 0.62 * into) * (1 - 0.72 * np.clip(soffit, 0, 1) ** 1.5)
    return np.select([kind == FRONT, kind == REVEAL, kind == LEDGE], [face, reveal, np.full_like(z, 0.62)], 0.0)


def joints(s, z, kind, run):
    row = np.floor(z / COURSE)
    across = s / 1.05 + 0.5 * (row % 2) + 0.3 * scatter(row, 1)
    seam = np.abs(across - np.round(across)) * 1.05 / run
    bay = np.floor(s / BAY)
    x = s - (bay + 0.5) * BAY
    r = np.hypot(x, np.maximum(z - SPRING, 0))
    ring = (r > RADIUS) & (r < RADIUS + 0.75) & (z > SPRING)
    wedge = np.arctan2(z - SPRING, x) / np.pi * 23
    seam = np.where(ring, np.abs(wedge - np.round(wedge)) / 23 * np.pi * r / run, seam)
    seam = np.minimum(seam, np.where(z > SPRING, np.abs(r - RADIUS - 0.75) / run, 9))
    return np.where(kind == FRONT, np.clip(seam / 0.55, 0, 1), 1.0)


def sky(x, y, scale):
    away = np.hypot(x - SUN[0], y - SUN[1])
    disc = np.clip((SUN_RADIUS - away) * scale + 0.5, 0, 1)
    out = np.maximum(away - SUN_RADIUS, 0)
    turn = np.arctan2(y - SUN[1], x - SUN[0])
    ring = out / 5.2 - 0.7
    glow = 0.60 * np.exp(-out / 95) * (0.86 + 0.28 * noise(turn * 5, np.round(ring) * 0.35, 22))
    glow = np.where(ring < 0.45, 0, np.maximum(glow - 0.012, 0)) * np.clip(y / 110, 0, 1)
    return disc, ring, glow


def engrave(built, full, x, y, scale):
    ray = np.stack([x / FOCAL, np.ones_like(x), (HORIZON - y) / FOCAL], -1)
    shape = x.shape
    above = y < HORIZON
    paper = np.zeros(shape)

    disc, ring, glow = sky(x, y, scale)
    heaven = np.maximum(disc, burin(ring, glow, scale, np.full(shape, 1 / 5.2)))

    far, kind, normal, at = (a.reshape(*shape, *a.shape[1:]) for a in built.look(EYE, ray.reshape(-1, 3)))
    water = -EYE[2] / np.where(above, -1e-9, ray[..., 2]) * np.linalg.norm(ray, axis=-1)
    wet = ~above & (water < far)
    paper = np.where(kind < 0, heaven, paper)

    s, n, z = unstand(at)
    run_z, run_n = slope(z, scale), slope(n, scale)
    metre = np.maximum(at[..., 1] - EYE[1], 1) / FOCAL
    shake = 0.10 * (noise(x / 38, y / 38, 31) - 0.5)
    tone = stone(s, n, z, kind)
    face = burin(z / COURSE + shake, tone, scale, run_z / COURSE) * joints(s, z, kind, metre)
    reveal = burin(n / 0.42 + shake, tone, scale, run_n / 0.42)
    ledge = burin(z / 0.166 + 0.5, tone, scale, run_z / 0.166)
    paper = np.select([kind == FRONT, kind == REVEAL, kind == LEDGE], [face, reveal, ledge], paper)

    paper = np.where(kind == HILL, slopes(x, y, at, normal, scale), paper)
    return np.where(wet, lake(full, ray, x, y, scale), paper)


def slopes(x, y, at, normal, scale):
    metre = np.maximum(at[..., 1] - EYE[1], 1) / FOCAL
    level = np.log2(4.6 * metre / 2.0)
    step = 2.0 * 2.0 ** np.floor(level)
    fade = level - np.floor(level)
    u = (at[..., 2] + 1.4 * (noise(at[..., 0] / 60, at[..., 1] / 60, 41) - 0.5)) / step
    lit = np.clip(normal @ np.array([0.62, 0.25, 0.74]), 0, 1)
    haze = np.clip((at[..., 1] - 500) / 1300, 0, 1)
    tone = 0.05 + 0.62 * lit**2.2 * (1 - 0.35 * haze) + 0.05 * haze
    odd = np.round(u) % 2 != 0
    return burin(u, np.where(odd, tone * (1 - fade), tone * (1 + fade)), scale, metre / step)


def lake(full, ray, x, y, scale):
    down = np.maximum(y - HORIZON, 0.01)
    line = 80.0 * np.log1p(down / 240.0)
    swell = 0.5 * (noise(x / 95, down / 13, 51) - 0.5) + 0.22 * (noise(x / 27, down / 6, 52) - 0.5)
    line = line + swell * np.clip(down / 40, 0, 1)
    pitch = (down + 240.0) / 80.0
    row = np.round(line)
    drift = (scatter(row, 0, 53) - 0.5) * 2.2 + (noise(x / 42, row * 0.7, 54) - 0.5) * 7
    sway = drift * np.clip(down / 160, 0.05, 1)
    back = ray.copy()
    back[..., 0] += sway / FOCAL
    back[..., 2] = np.abs(ray[..., 2]) + (noise(x / 60, row * 0.9, 55) - 0.5) * 4 / FOCAL * np.clip(down / 120, 0, 1)
    reach = EYE[2] / np.maximum(-ray[..., 2], 1e-6)
    start = EYE + ray * reach[..., None]
    start[..., 2] = 0.002
    flat = start.reshape(-1, 3)
    _, kind, normal, at = (a.reshape(*x.shape, *a.shape[1:]) for a in full.look(flat, back.reshape(-1, 3)))
    s, n, z = unstand(at)
    seen_x, seen_y = x + sway, HORIZON - down
    disc, _, glow = sky(seen_x, seen_y, scale)
    mirrored = np.where(disc > 0.5, 0.90, 0.06 + 0.75 * glow)
    lit = np.clip(normal @ np.array([0.62, 0.25, 0.74]), 0, 1)
    mirrored = np.where(kind == HILL, 0.04 + 0.16 * lit**2.2, mirrored)
    mirrored = np.where(
        (kind >= 0) & (kind != HILL),
        np.where(kind == FRONT, 0.14 + 1.25 * stone(s, n, z, kind), 0.92 * stone(s, n, z, kind)),
        mirrored,
    )
    fade = np.clip((HEIGHT - y) / 110, 0, 1)
    glitter = 0.80 + 0.4 * noise(x / 24, row * 1.3, 56)
    return burin(line, np.minimum(mirrored * glitter, 0.93) * fade, scale, 1 / pitch)


def polyline(s, n, z):
    points = np.stack(np.broadcast_arrays(np.asarray(s, float), float(n), np.asarray(z, float)), -1)
    steps = np.maximum(np.ceil(np.linalg.norm(np.diff(points, axis=0), axis=1) / 0.12).astype(int), 1)
    dense = [
        a + (b - a) * np.linspace(0, 1, k, endpoint=False)[:, None]
        for a, b, k in zip(points, points[1:], steps, strict=False)
    ]
    return np.vstack([*dense, points[-1:]])


def outline(bay):
    left, right = bay * BAY, (bay + 1) * BAY
    great = opening((bay + 0.5) * BAY, RADIUS, 0, SPRING, 65)[::-1]
    small = [opening(c, SMALL_RADIUS, GALLERY, GALLERY_SPRING, 33) for c in small_centres(bay)[bay == 0 :]]
    ledges = [polyline([left, right], -out, [z, z]) for low, high, out in LEDGES for z in (low, high)]
    return {
        "arch": [polyline(great[:, 0], 0, great[:, 1])],
        "front": [*(polyline(a[:, 0], 0, a[:, 1]) for a in small), *ledges],
        "behind": [polyline(great[:, 0], DEPTH, great[:, 1])],
    }


def seen(finished, built, done, line):
    at = stand(*line.T)
    ray = at - EYE
    reach = np.linalg.norm(ray, axis=1)
    s, _, z = line.T
    clear = (finished.look(EYE, ray)[0] > reach - 0.25) & ~contains_xy(done, s, z)
    flat = project(at)
    sunlit = (np.hypot(*(flat - SUN).T) < SUN_RADIUS) & (built.look(EYE, ray)[1] < 0)
    flat = flat + [WIDTH / 2, 0]
    return {
        "line": stretches(flat, clear),
        "night": stretches(flat, clear & ~sunlit),
        "sun": stretches(flat, clear & sunlit),
    }


def stretches(points, wanted):
    runs = np.split(np.arange(len(points)), np.flatnonzero(np.diff(wanted)) + 1)
    return [points[run[0] : run[-1] + 2] for run in runs if wanted[run[0]] and len(run) > 3]


def written(runs):
    out = []
    for run in runs:
        kept = np.array(LineString(run).simplify(0.12).coords)
        if np.abs(kept[:, 0] - WIDTH / 2).min() < WIDTH / 2 + 8:
            out.append("M" + "L".join(f"{x:.1f} {y:.1f}" for x, y in kept))
    return "".join(out)


def drawing():
    finished, built, done = Scene(masonry()), Scene([*masonry(standing()), hills()]), standing().buffer(0.12)
    coming, lines = {"line": [], "night": []}, {name: {"night": [], "sun": []} for name in ("behind", "front")}
    for bay in range(LAST_BAY - 1):
        for name, edges in outline(bay).items():
            to = coming if (bay, name) == (0, "arch") else lines["front" if name == "arch" else name]
            for edge in edges:
                parts = seen(finished, built, done, edge)
                for over, found in to.items():
                    found += parts[over]
    foot, head = (project(stand(np.array(-2.7), 1.1, z)) for z in (DECK, DECK + 2.3))
    return {
        "width": WIDTH,
        "height": HEIGHT,
        "person": {
            "x": round(float(foot[0] + WIDTH / 2), 1),
            "y": round(float(foot[1]), 1),
            "height": round(float(foot[1] - head[1]), 1),
        },
        "next": {over: written(runs) for over, runs in coming.items()},
        "lines": {name: {over: written(runs) for over, runs in both.items()} for name, both in lines.items()},
    }


def strip(job):
    top, bottom, scale, wide = job
    global _SCENES
    if "_SCENES" not in globals():
        land = [hills()]
        _SCENES = (Scene(masonry(standing()) + land), Scene(masonry() + land))
    rows = (np.arange(top - 1, bottom + 1) + 0.5) / scale
    cols = (np.arange(wide) + 0.5) / scale - WIDTH / 2
    x, y = np.meshgrid(cols, rows)
    paper = engrave(*_SCENES, x, y, scale)[1:-1]
    return paper.reshape(paper.shape[0] // 2, 2, wide // 2, 2).mean((1, 3)).astype(np.float32)


def picture(width):
    scale = width * 2 / WIDTH
    tall = round(HEIGHT * scale / 2) * 2
    edges = [*range(0, tall, 64), tall]
    jobs = [(a, b, scale, width * 2) for a, b in zip(edges[:-1], edges[1:], strict=True)]
    with ProcessPoolExecutor() as pool:
        paper = np.vstack(list(pool.map(strip, jobs)))
    ink, white = np.array(INK, float), np.array(PAPER, float)
    return Image.fromarray(np.round(ink + (white - ink) * paper[..., None]).astype(np.uint8))


def main():
    options = argparse.ArgumentParser(
        description="Engraves the website's footer picture: a viaduct, half built and half drawn, mirrored finished."
    )
    options.add_argument("--proof", type=Path, help="write the picture here instead of the website's master")
    options.add_argument("--width", type=int, default=3840)
    chosen = options.parse_args()
    DRAWING.write_text(json.dumps(drawing(), indent=2) + "\n")
    picture(chosen.width).save(chosen.proof or MASTER, quality=84, method=6)


if __name__ == "__main__":
    main()
