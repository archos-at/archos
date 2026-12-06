"""The plan-checks-detail fixture: A3 sheets at 1:100, model units in metres; argv[1] is the output folder."""

from __future__ import annotations

import json
import random
import sys
from dataclasses import dataclass
from pathlib import Path

from openpyxl import Workbook
from PIL import Image
from PIL import ImageDraw
from PIL import ImageFilter
from PIL import ImageFont
from reportlab.lib.pagesizes import A3
from reportlab.lib.pagesizes import landscape
from reportlab.lib.units import mm
from reportlab.pdfgen import canvas
from shapely.geometry import box as sbox
from shapely.ops import unary_union

PAGE_W, PAGE_H = landscape(A3)
ORIGIN_MM = (95.0, 105.0)
SCALE_MM_PER_M = 10.0

EXT = 0.30
INT = 0.12


def pt(x_m: float, y_m: float) -> tuple[float, float]:
    return ((ORIGIN_MM[0] + x_m * SCALE_MM_PER_M) * mm, (ORIGIN_MM[1] + y_m * SCALE_MM_PER_M) * mm)


def share(x_m: float, y_m: float) -> tuple[float, float]:
    px, py = pt(x_m, y_m)
    return round(px / PAGE_W, 4), round(1 - py / PAGE_H, 4)


def fig(value: float) -> str:
    return f"{value:.2f}".replace(".", ",")


@dataclass(frozen=True)
class Room:
    number: str
    name: str
    x0: float
    y0: float
    x1: float
    y1: float

    @property
    def area(self) -> float:
        return round((self.x1 - self.x0) * (self.y1 - self.y0), 2)

    @property
    def centre(self) -> tuple[float, float]:
        return ((self.x0 + self.x1) / 2, (self.y0 + self.y1) / 2)


ROOMS = [
    Room("0.01", "Wohnen", 0.30, 5.12, 7.00, 9.70),
    Room("0.02", "Küche", 7.12, 5.12, 11.00, 9.70),
    Room("0.03", "Schlafen", 11.12, 5.12, 15.70, 9.70),
    Room("0.04", "Flur", 0.30, 3.62, 15.70, 5.00),
    Room("0.05", "Bad", 0.30, 0.30, 4.00, 3.50),
    Room("0.06", "Abstellraum", 4.12, 0.30, 6.80, 3.50),
    Room("0.07", "Büro", 6.92, 0.30, 15.70, 3.50),
]


def wall_rects() -> list:
    rects = [
        sbox(0, 0, 16, EXT),
        sbox(0, 10 - EXT, 16, 10),
        sbox(0, 0, EXT, 10),
        sbox(16 - EXT, 0, 16, 10),
        sbox(0, 3.50, 16, 3.62),
        sbox(0, 5.00, 16, 5.12),
        sbox(7.00, 5.12, 7.12, 9.70),
        sbox(11.00, 5.12, 11.12, 9.70),
        sbox(4.00, 0.30, 4.12, 3.50),
        sbox(6.80, 0.30, 6.92, 3.50),
    ]
    return rects


@dataclass(frozen=True)
class Door:
    key: str
    wall: str
    a: float
    width: float
    wall_lo: float
    wall_hi: float
    hinge_side: str
    swing: int
    leaf: bool = True


def doors(index: str) -> list[Door]:
    bad_a = 1.50 if index == "B" else 2.60
    return [
        Door("entrance", "v", 3.80, 1.00, 16 - EXT, 16.0, "lo", -1),
        Door("bad", "h", bad_a, 0.80, 3.50, 3.62, "lo", -1),
        Door("abstell", "h", 5.00, 0.80, 3.50, 3.62, "hi", -1),
        Door("buero", "h", 9.00, 0.90, 3.50, 3.62, "lo", -1, leaf=False),
        Door("wohnen", "h", 5.60, 0.90, 5.00, 5.12, "hi", +1),
        Door("kueche", "h", 8.40, 0.90, 5.00, 5.12, "lo", +1),
        Door("schlafen", "h", 12.40, 0.90, 5.00, 5.12, "lo", +1),
    ]


def door_cut(d: Door):
    if d.wall == "h":
        return sbox(d.a, d.wall_lo - 0.01, d.a + d.width, d.wall_hi + 0.01)
    return sbox(d.wall_lo - 0.01, d.a, d.wall_hi + 0.01, d.a + d.width)


WINDOWS = [
    ("n", 2.00, 2.00),
    ("n", 8.20, 1.50),
    ("n", 12.60, 1.50),
    ("s", 1.40, 0.90),
    ("s", 9.00, 2.00),
    ("s", 12.50, 2.00),
    ("e", 6.60, 1.50),
]


def window_cut(w):
    side, a, width = w
    if side == "n":
        return sbox(a, 10 - EXT - 0.01, a + width, 10.01)
    if side == "s":
        return sbox(a, -0.01, a + width, EXT + 0.01)
    return sbox(16 - EXT - 0.01, a, 16.01, a + width)


TWP_OPENINGS = [
    ("WD 01", "h", 2.60, 0.80, 3.50, 3.62),
    ("WD 02", "h", 5.00, 0.80, 3.50, 3.62),
    ("WD 03", "h", 9.00, 0.90, 3.50, 3.62),
    ("WD 04", "h", 5.60, 0.90, 5.00, 5.12),
    ("WD 05", "v", 6.60, 1.00, 7.00, 7.12),
    ("WD 06", "h", 8.40, 0.90, 5.00, 5.12),
    ("WD 07", "h", 12.40, 0.90, 5.00, 5.12),
]

SOCKETS = [
    (1.20, 9.45),
    (4.50, 9.45),
    (0.55, 6.80),
    (8.00, 9.45),
    (10.40, 9.45),
    (11.70, 9.45),
    (15.45, 7.80),
    (2.50, 4.75),
    (3.75, 2.20),
    (5.50, 0.55),
    (7.50, 0.55),
    (10.80, 3.25),
    (13.80, 0.55),
    (15.45, 2.00),
]


def draw_outline(c: canvas.Canvas, geom, width: float = 0.5) -> None:
    c.setLineWidth(width)
    polys = [geom] if geom.geom_type == "Polygon" else list(geom.geoms)
    for poly in polys:
        for ring in [poly.exterior, *poly.interiors]:
            coords = list(ring.coords)
            path = c.beginPath()
            path.moveTo(*pt(*coords[0]))
            for x, y in coords[1:]:
                path.lineTo(*pt(x, y))
            path.close()
            c.drawPath(path, stroke=1, fill=0)


def draw_walls(c: canvas.Canvas, cuts: list) -> None:
    walls = unary_union(wall_rects()).difference(unary_union(cuts))
    draw_outline(c, walls, 0.6)


def draw_windows(c: canvas.Canvas) -> None:
    c.setLineWidth(0.25)
    for side, a, width in WINDOWS:
        if side in ("n", "s"):
            y0 = 10 - EXT if side == "n" else 0.0
            for f in (0.0, EXT / 2, EXT):
                c.line(*pt(a, y0 + f), *pt(a + width, y0 + f))
        else:
            x0 = 16 - EXT
            for f in (0.0, EXT / 2, EXT):
                c.line(*pt(x0 + f, a), *pt(x0 + f, a + width))


def draw_door(c: canvas.Canvas, d: Door) -> None:
    if not d.leaf:
        return
    c.setLineWidth(0.3)
    r = d.width
    if d.wall == "h":
        face = d.wall_hi if d.swing > 0 else d.wall_lo
        hx = d.a if d.hinge_side == "lo" else d.a + d.width
        c.line(*pt(hx, face), *pt(hx, face + d.swing * r))
        cx, cy = pt(hx, face)
        rad = r * SCALE_MM_PER_M * mm
        if d.hinge_side == "lo":
            start = 0 if d.swing > 0 else 270
        else:
            start = 90 if d.swing > 0 else 180
        c.arc(cx - rad, cy - rad, cx + rad, cy + rad, startAng=start, extent=90)
    else:
        face = d.wall_hi if d.swing > 0 else d.wall_lo
        hy = d.a if d.hinge_side == "lo" else d.a + d.width
        c.line(*pt(face, hy), *pt(face + d.swing * r, hy))
        cx, cy = pt(face, hy)
        rad = r * SCALE_MM_PER_M * mm
        if d.swing > 0:
            start = 0 if d.hinge_side == "lo" else 270
        else:
            start = 90 if d.hinge_side == "lo" else 180
        c.arc(cx - rad, cy - rad, cx + rad, cy + rad, startAng=start, extent=90)


def draw_stamp(c: canvas.Canvas, room: Room, with_area: bool = True) -> None:
    x, y = room.centre
    if room.number == "0.04":
        x = 13.6
    px, py = pt(x, y)
    c.setFont("Helvetica-Bold", 7)
    c.drawCentredString(px, py + 2 * mm, f"{room.number} {room.name}")
    if with_area:
        c.setFont("Helvetica", 7)
        c.drawCentredString(px, py - 2 * mm, f"{fig(room.area)} m²")


def tick(c: canvas.Canvas, x: float, y: float) -> None:
    px, py = pt(x, y)
    d = 1.2 * mm
    c.line(px - d, py - d, px + d, py + d)


def dim_chain_h(c: canvas.Canvas, xs: list[float], y: float, above: bool = True) -> None:
    c.setLineWidth(0.2)
    c.line(*pt(xs[0], y), *pt(xs[-1], y))
    for x in xs:
        tick(c, x, y)
        c.line(*pt(x, y - 0.15), *pt(x, y + 0.15))
    c.setFont("Helvetica", 7)
    for a, b in zip(xs, xs[1:]):
        px, py = pt((a + b) / 2, y)
        c.drawCentredString(px, py + (1.2 * mm if above else -3.2 * mm), fig(b - a))


def dim_chain_v(c: canvas.Canvas, ys: list[float], x: float) -> None:
    c.setLineWidth(0.2)
    c.line(*pt(x, ys[0]), *pt(x, ys[-1]))
    for y in ys:
        tick(c, x, y)
        c.line(*pt(x - 0.15, y), *pt(x + 0.15, y))
    c.setFont("Helvetica", 7)
    for a, b in zip(ys, ys[1:]):
        px, py = pt(x, (a + b) / 2)
        c.saveState()
        c.translate(px - 1.2 * mm, py)
        c.rotate(90)
        c.drawCentredString(0, 0, fig(b - a))
        c.restoreState()


def draw_dimensions(c: canvas.Canvas, index: str) -> None:
    dim_chain_h(c, [0.0, 7.06, 11.06, 16.0], 11.2)
    dim_chain_h(c, [0.0, 4.06, 6.86, 16.0], -1.2, above=False)
    dim_chain_v(c, [0.0, 3.56, 5.06, 10.0], -1.2)
    dim_chain_h(c, [0.0, 16.0], 12.4)
    bad = next(d for d in doors(index) if d.key == "bad")
    dim_chain_h(c, [EXT, bad.a, bad.a + bad.width], 4.30)


def north_arrow(c: canvas.Canvas) -> None:
    x, y = 30 * mm, 250 * mm
    c.setLineWidth(0.4)
    c.circle(x, y, 7 * mm)
    path = c.beginPath()
    path.moveTo(x, y + 6 * mm)
    path.lineTo(x - 2.5 * mm, y - 4 * mm)
    path.lineTo(x, y - 1.5 * mm)
    path.lineTo(x + 2.5 * mm, y - 4 * mm)
    path.close()
    c.drawPath(path, stroke=1, fill=1)
    c.setFont("Helvetica-Bold", 9)
    c.drawCentredString(x, y + 8.5 * mm, "N")


def frame(c: canvas.Canvas) -> None:
    c.setLineWidth(0.8)
    c.rect(10 * mm, 10 * mm, PAGE_W - 20 * mm, PAGE_H - 20 * mm)


def title_block_office(c: canvas.Canvas, drawing_no: str, index: str, title: str, date: str, revisions: str) -> None:
    x0, y0, w, h = 290 * mm, 10 * mm, 120 * mm, 62 * mm
    c.setLineWidth(0.6)
    c.rect(x0, y0, w, h)
    rows = [
        ("Bauvorhaben:", "Wohnhaus Lindengasse 12"),
        ("Planinhalt:", title),
        ("Plan-Nr.:", drawing_no),
        ("Index:", index),
        ("Maßstab:", "1:100"),
        ("Geschoss:", "EG"),
        ("Datum:", date),
        ("Änderung:", revisions),
    ]
    row_h = (h - 12 * mm) / len(rows)
    c.setFont("Helvetica-Bold", 10)
    c.drawString(x0 + 3 * mm, y0 + h - 8 * mm, "Atelier Nordlicht Architektur ZT GmbH")
    c.line(x0, y0 + h - 12 * mm, x0 + w, y0 + h - 12 * mm)
    for i, (label, value) in enumerate(rows):
        yy = y0 + h - 12 * mm - (i + 1) * row_h
        c.line(x0, yy, x0 + w, yy)
        c.setFont("Helvetica", 7)
        c.drawString(x0 + 3 * mm, yy + 1.8 * mm, label)
        c.setFont("Helvetica-Bold" if label in ("Plan-Nr.:", "Index:") else "Helvetica", 8)
        c.drawString(x0 + 28 * mm, yy + 1.8 * mm, value)


def legend_sockets(c: canvas.Canvas) -> tuple[float, float]:
    x0, y0 = 300 * mm, 90 * mm
    c.setLineWidth(0.5)
    c.rect(x0, y0, 100 * mm, 30 * mm)
    c.setFont("Helvetica-Bold", 9)
    c.drawString(x0 + 3 * mm, y0 + 24 * mm, "Legende")
    socket(c, x0 + 8 * mm, y0 + 12 * mm)
    c.setFont("Helvetica", 8)
    c.drawString(x0 + 16 * mm, y0 + 11 * mm, "Schutzkontakt-Steckdose 230 V")
    return x0 + 8 * mm, y0 + 12 * mm


def socket(c: canvas.Canvas, px: float, py: float) -> None:
    r = 1.6 * mm
    c.setLineWidth(0.35)
    c.circle(px, py, r)
    c.line(px - 2.4 * mm, py + r + 0.6 * mm, px + 2.4 * mm, py + r + 0.6 * mm)
    c.line(px - 0.7 * mm, py - 0.8 * mm, px - 0.7 * mm, py + 0.8 * mm)
    c.line(px + 0.7 * mm, py - 0.8 * mm, px + 0.7 * mm, py + 0.8 * mm)


def plan_body(c: canvas.Canvas, index: str, stamps: bool = True) -> None:
    ds = doors(index)
    draw_walls(c, [door_cut(d) for d in ds] + [window_cut(w) for w in WINDOWS])
    draw_windows(c)
    for d in ds:
        draw_door(c, d)
    if stamps:
        for room in ROOMS:
            draw_stamp(c, room)
    draw_dimensions(c, index)
    north_arrow(c)
    frame(c)


def floor_plan(path: Path, index: str) -> None:
    c = canvas.Canvas(str(path), pagesize=(PAGE_W, PAGE_H), invariant=1)
    c.setTitle(f"EG Grundriss Index {index}")
    c.setAuthor("Atelier Nordlicht Architektur ZT GmbH")
    plan_body(c, index)
    if index == "B":
        title_block_office(c, "A-EG-101", "B", "Grundriss Erdgeschoss", "15.10.2026", "B: Raumstempel ergänzt")
    else:
        title_block_office(c, "A-EG-101", "C", "Grundriss Erdgeschoss", "20.11.2026", "C: Tür Bad 0.05 versetzt")
    c.showPage()
    c.save()


def electrical_plan(path: Path) -> None:
    c = canvas.Canvas(str(path), pagesize=(PAGE_W, PAGE_H), invariant=1)
    c.setTitle("EG Elektroplan")
    plan_body(c, "C")
    for x, y in SOCKETS:
        socket(c, *pt(x, y))
    legend_sockets(c)
    title_block_office(c, "E-EG-301", "A", "Elektroplan Erdgeschoss", "20.11.2026", "A: Erstausgabe")
    c.showPage()
    c.save()


def engineer_plan(path: Path) -> None:
    c = canvas.Canvas(str(path), pagesize=(PAGE_W, PAGE_H), invariant=1)
    c.setTitle("TWP Durchbruchsplan EG")
    cuts = [door_cut(Door(k, w, a, wd, lo, hi, "lo", 1)) for k, w, a, wd, lo, hi in TWP_OPENINGS]
    cuts += [window_cut(w) for w in WINDOWS] + [door_cut(d) for d in doors("C") if d.key == "entrance"]
    walls = unary_union(wall_rects()).difference(unary_union(cuts))
    draw_outline(c, walls, 0.9)
    for label, wall, a, width, lo, hi in TWP_OPENINGS:
        if wall == "h":
            x0, y0, x1, y1 = a, lo, a + width, hi
            lx, ly = a + width / 2, hi + 0.35
        else:
            x0, y0, x1, y1 = lo, a, hi, a + width
            lx, ly = hi + 0.75, a + width / 2
        c.setLineWidth(0.3)
        c.line(*pt(x0, y0), *pt(x1, y1))
        c.line(*pt(x0, y1), *pt(x1, y0))
        px, py = pt(lx, ly)
        c.setFont("Helvetica-Bold", 7)
        c.drawCentredString(px, py, label)
        c.setFont("Helvetica", 6)
        c.drawCentredString(px, py - 2.6 * mm, f"{round(width * 100)}/210")
    for room in ROOMS:
        draw_stamp(c, room, with_area=False)
    dim_chain_h(c, [0.0, 7.06, 11.06, 16.0], 11.2)
    dim_chain_v(c, [0.0, 3.56, 5.06, 10.0], -1.2)
    north_arrow(c)
    frame(c)
    x0, y0, w, h = 10 * mm, 10 * mm, 150 * mm, 40 * mm
    c.setLineWidth(1.0)
    c.rect(x0, y0, w, h)
    c.setFont("Helvetica-Bold", 11)
    c.drawString(x0 + 3 * mm, y0 + h - 7 * mm, "Ingenieurbüro Brückl Tragwerksplanung")
    c.setFont("Helvetica", 8)
    c.drawString(x0 + 3 * mm, y0 + h - 14 * mm, "Durchbruchsplan Erdgeschoss")
    c.drawString(x0 + 3 * mm, y0 + h - 20 * mm, "Wohnhaus Lindengasse 12")
    c.drawString(x0 + 3 * mm, y0 + 10 * mm, "Plannummer: TWP-EG-201")
    c.drawString(x0 + 60 * mm, y0 + 10 * mm, "Rev. 2")
    c.drawString(x0 + 3 * mm, y0 + 4 * mm, "M 1:100")
    c.drawString(x0 + 60 * mm, y0 + 4 * mm, "Erdgeschoss")
    c.drawString(x0 + 100 * mm, y0 + 4 * mm, "18.11.2026")
    c.setFont("Helvetica", 7)
    c.drawString(x0 + 3 * mm, y0 + h + 3 * mm, "WD = Wanddurchbruch, B/H in cm, UK = Rohfußboden")
    c.showPage()
    c.save()


def room_schedule(path: Path) -> dict:
    wb = Workbook()
    ws = wb.active
    ws.title = "Raumbuch EG"
    ws.append(["Raumbuch Wohnhaus Lindengasse 12 – Erdgeschoss"])
    ws.append([])
    ws.append(["Raum-Nr.", "Bezeichnung", "NF m²", "Bodenbelag"])
    finishes = {"0.05": "Fliesen", "0.06": "Estrich", "0.04": "Fliesen"}
    rows = []
    for room in ROOMS:
        area = 18.50 if room.number == "0.02" else room.area
        rows.append((room.number, room.name, area))
        ws.append([room.number, room.name, area, finishes.get(room.number, "Parkett")])
    ws.append(["0.08", "WC", 2.10, "Fliesen"])
    rows.append(("0.08", "WC", 2.10))
    for cell in ws["A"]:
        cell.number_format = "@"
    for row in ws.iter_rows(min_row=4, min_col=3, max_col=3):
        row[0].number_format = "0.00"
    ws.column_dimensions["A"].width = 10
    ws.column_dimensions["B"].width = 18
    ws.column_dimensions["C"].width = 10
    ws.column_dimensions["D"].width = 14
    wb.save(path)
    return {"rows": rows}


def site_image(path: Path) -> None:
    px_per_m = 100
    x0m, x1m, y0m, y1m = 7.6, 11.4, 1.4, 5.4
    w, h = int((x1m - x0m) * px_per_m), int((y1m - y0m) * px_per_m)

    def img(x: float, y: float) -> tuple[float, float]:
        return (x - x0m) * px_per_m, (y1m - y) * px_per_m

    rng = random.Random(20261203)
    im = Image.new("RGB", (w, h), (196, 192, 184))
    px = im.load()
    for _ in range(w * h // 40):
        x, y = rng.randrange(w), rng.randrange(h)
        g = rng.randint(-10, 10)
        r0, g0, b0 = px[x, y]
        px[x, y] = (r0 + g, g0 + g, b0 + g)
    d = ImageDraw.Draw(im)
    for rect in wall_rects():
        a, b, cx, cy = rect.bounds
        x_a, y_a = img(a, cy)
        x_b, y_b = img(cx, b)
        d.rectangle([x_a, y_a, x_b, y_b], fill=(150, 148, 144), outline=(90, 90, 90), width=3)
    fx0, fy0 = img(9.00, 3.62)
    fx1, fy1 = img(9.90, 3.50)
    d.rectangle([fx0, fy0, fx1, fy1], fill=(196, 192, 184))
    d.rectangle([fx0 - 6, fy0, fx0, fy1], fill=(240, 240, 238), outline=(60, 60, 60))
    d.rectangle([fx1, fy0, fx1 + 6, fy1], fill=(240, 240, 238), outline=(60, 60, 60))
    hx, hy = img(9.00, 3.50)
    leaf_end = img(9.00, 3.50 - 0.90)
    d.rectangle([hx, hy, hx + 7, leaf_end[1]], fill=(222, 200, 160), outline=(80, 60, 40))
    rad = 0.90 * px_per_m
    d.arc([hx - rad, hy - rad, hx + rad, hy + rad], start=0, end=90, fill=(70, 70, 70), width=2)
    d.ellipse([hx + 4, leaf_end[1] + rad * 0.45 - 4, hx + 10, leaf_end[1] + rad * 0.45 + 4], fill=(120, 120, 120))
    try:
        font = ImageFont.truetype("DejaVuSans.ttf", 14)
    except OSError:
        font = ImageFont.load_default()
    d.text((10, h - 24), "Baustelle Lindengasse 12, EG, 03.12.2026", fill=(30, 30, 30), font=font)
    lx, ly = img(9.45, 2.2)
    d.text((lx - 28, ly), "Büro 0.07", fill=(40, 40, 40), font=font)
    im = im.filter(ImageFilter.GaussianBlur(0.6))
    mottle = Image.new("L", (w // 6 + 1, h // 6 + 1))
    mottle.putdata([rng.randint(0, 255) for _ in range((w // 6 + 1) * (h // 6 + 1))])
    mottle = mottle.resize((w, h), Image.BILINEAR)
    px, mp = im.load(), mottle.load()
    for y in range(h):
        for x in range(w):
            g = (mp[x, y] - 128) // 10
            r0, g0, b0 = px[x, y]
            px[x, y] = (r0 + g, g0 + g, b0 + g)
    im.save(path, "JPEG", quality=45)


def main() -> None:
    out = Path(sys.argv[1] if len(sys.argv) > 1 else ".")
    out.mkdir(parents=True, exist_ok=True)
    floor_plan(out / "EG_Grundriss_Index_B.pdf", "B")
    floor_plan(out / "EG_Grundriss_Index_C.pdf", "C")
    engineer_plan(out / "TWP_Durchbrueche_EG.pdf")
    electrical_plan(out / "EG_Elektro.pdf")
    schedule = room_schedule(out / "Raumbuch.xlsx")
    site_image(out / "Baustelle_2026-12-03.jpg")
    legend_xy = (300 * mm + 8 * mm, 90 * mm + 12 * mm)
    facts = {
        "rooms": [
            {"number": r.number, "name": r.name, "area": r.area, "centre_share": share(*r.centre)} for r in ROOMS
        ],
        "schedule": schedule["rows"],
        "sockets_in_rooms": len(SOCKETS),
        "legend_socket_share": [round(legend_xy[0] / PAGE_W, 4), round(1 - legend_xy[1] / PAGE_H, 4)],
        "legend_socket_box_share": [
            [round((legend_xy[0] - 3.2 * mm) / PAGE_W, 4), round(1 - (legend_xy[1] + 3.2 * mm) / PAGE_H, 4)],
            [round((legend_xy[0] + 3.2 * mm) / PAGE_W, 4), round(1 - (legend_xy[1] - 2.4 * mm) / PAGE_H, 4)],
        ],
        "marks": {
            "bad_door_B": share(1.90, 3.56),
            "buero_door": share(9.45, 3.56),
            "schlafen_window": share(13.35, 9.85),
        },
        "bad_dimension": {"B": "1,20", "C": "2,30", "width": "0,80"},
        "twp_without_counterpart": "WD 05",
    }
    (out / "fixture_facts.json").write_text(json.dumps(facts, ensure_ascii=False, indent=2))
    print(json.dumps(facts, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
