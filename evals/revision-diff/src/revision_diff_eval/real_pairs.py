from __future__ import annotations

from collections.abc import Callable
from dataclasses import dataclass
from pathlib import Path
from tempfile import TemporaryDirectory

import pypdfium2 as pdfium

from revision_diff_eval import build
from revision_diff_eval import generator_pairs
from revision_diff_eval import golden
from revision_diff_eval.golden import AskedMark
from revision_diff_eval.golden import Share
from revision_diff_eval.golden import TrueChange


@dataclass(frozen=True)
class Real:
    name: str
    source: str
    older: str
    newer: str
    dev: tuple[str, str]
    what: str
    changes: tuple[TrueChange, ...]
    marks: tuple[AskedMark, ...]
    notes: tuple[str, ...] = ()


def _around(x: float, y: float, half: float = 0.01) -> Share:
    return round(x - half, 5), round(y - half, 5), 2 * half, 2 * half


def _generator(index: str) -> bytes:
    with TemporaryDirectory() as folder:
        path = Path(folder) / f"EG_Grundriss_Index_{index}.pdf"
        generator_pairs.generator().floor_plan(path, index)
        return path.read_bytes()


def _union(*boxes: Share) -> Share:
    x0 = min(b[0] for b in boxes)
    y0 = min(b[1] for b in boxes)
    x1 = max(b[0] + b[2] for b in boxes)
    y1 = max(b[1] + b[3] for b in boxes)
    return round(x0, 5), round(y0, 5), round(x1 - x0, 5), round(y1 - y0, 5)


def _generator_b_to_c() -> Real:
    g = generator_pairs
    return Real(
        name="r01-generator-index-b-to-c",
        source="generator",
        older="generator-B",
        newer="generator-C",
        dev=("7186991c-6da4-449a-96b5-fd486486b5f3", "1ff98258-d47c-4636-9d9c-81149342c013"),
        what="Our generator's ground floor, Index B -> C as uploaded on dev: the bathroom door moved 1.10 m east",
        changes=(
            TrueChange(
                "c1",
                1,
                "moved",
                None,
                "bathroom door with its swing, 1.50 m -> 2.60 m",
                g.box(1.50, 2.70, 2.30, 3.62),
                g.box(2.60, 2.70, 3.40, 3.62),
            ),
            TrueChange(
                "c2",
                1,
                "value_changed",
                "dimension",
                "dimension to the bathroom door 1,20 -> 2,30",
                (0.2419, 0.491, 0.0114, 0.0083),
                (0.255, 0.491, 0.0114, 0.0083),
            ),
            TrueChange(
                "c3",
                1,
                "moved",
                None,
                "door width 0,80 moves with the door",
                (0.2657, 0.491, 0.0114, 0.0083),
                (0.2919, 0.491, 0.0114, 0.0083),
            ),
            TrueChange(
                "c4",
                1,
                "value_changed",
                None,
                "title block: index B -> C, date, revision line",
                (0.7571, 0.8686, 0.0739, 0.0936),
                (0.7571, 0.8686, 0.0739, 0.0936),
                title_block=True,
            ),
        ),
        marks=(
            AskedMark("a1", 1, _around(*g.at(1.90, 3.56)), "Tür Bad nach Osten versetzen", "done"),
            AskedMark("a2", 1, _around(*g.at(9.45, 3.56)), "Bürotür mit Türblatt zeichnen", "not_done"),
            AskedMark("a3", 1, _around(*g.at(13.35, 9.85)), "Fenster Schlafen verbreitern", "not_done"),
        ),
    )


QA_PARTITION_BEFORE = _union((0.229, 0.6071, 0.0012, 0.2037), (0.2302, 0.8359, 0.0042, 0.0077))
QA_PARTITION_AFTER = _union((0.2231, 0.6071, 0.0012, 0.2037), (0.2242, 0.8359, 0.0042, 0.0077))

OFFICE: tuple[Real, ...] = (
    Real(
        name="r02-qa-floor-index-b-to-c",
        source="qa-floor",
        older="qa-floor-B-522d9fe1.pdf",
        newer="qa-floor-C-5a9b713e.pdf",
        dev=("522d9fe1-a868-4b13-be96-9b48de4aff8b", "5a9b713e-474a-4b30-9486-466530d5cdac"),
        what="A QA floor plan on dev (QA Testprojekt), Index B -> C: a door added, a room renamed, a wall moved",
        changes=(
            TrueChange(
                "c1",
                1,
                "added",
                None,
                "revision note 'Rev C: door to study added, bedroom renamed'",
                None,
                (0.1349, 0.4941, 0.122, 0.0079),
            ),
            TrueChange(
                "c2", 1, "added", None, "door with swing from Living into Study", None, (0.2234, 0.7456, 0.022, 0.0311)
            ),
            TrueChange(
                "c3",
                1,
                "value_changed",
                None,
                "room 1.02 Bedroom -> Study",
                (0.254, 0.703, 0.036, 0.0061),
                (0.254, 0.7028, 0.0275, 0.0079),
            ),
            TrueChange(
                "c4",
                1,
                "moved",
                None,
                "partition on axis B with its axis label, 25 cm west",
                QA_PARTITION_BEFORE,
                QA_PARTITION_AFTER,
            ),
            TrueChange(
                "c5",
                1,
                "value_changed",
                "dimension",
                "dimension A-B 3,51 -> 3,26",
                (0.134, 0.8691, 0.0983, 0.0088),
                (0.134, 0.8691, 0.0921, 0.0088),
            ),
            TrueChange(
                "c6", 1, "added", None, "hatch in the bath's north-east corner", None, (0.3578, 0.6074, 0.0127, 0.0146)
            ),
            TrueChange(
                "c7",
                1,
                "value_changed",
                None,
                "title block Index B -> Index C",
                (0.849, 0.8863, 0.0219, 0.007),
                (0.849, 0.8861, 0.0223, 0.0072),
                title_block=True,
            ),
        ),
        marks=(
            AskedMark("a1", 1, (0.219, 0.741, 0.03, 0.04), "Tür vom Wohnen ins Zimmer 1.02 ergänzen", "done"),
            AskedMark("a2", 1, (0.25, 0.698, 0.042, 0.017), "1.02 als Arbeitszimmer bezeichnen", "done"),
            AskedMark("a3", 1, (0.225, 0.62, 0.012, 0.05), "Wand Achse B 25 cm nach Westen", "done"),
            AskedMark("a4", 1, (0.315, 0.73, 0.045, 0.06), "Küche: Fenster ergänzen", "not_done"),
        ),
        notes=(
            "Who drew it is not recorded; 2.6 KB, one vector page. Kept outside the repository with the office "
            "plans because it is not from our generator.",
        ),
    ),
    Real(
        name="r03-ansicht-markup-added",
        source="ansicht",
        older="ansicht-023-7db11937.pdf",
        newer="ansicht-024-ec697c79.pdf",
        dev=("7db11937-82a8-4d79-962a-436f49382beb", "ec697c79-cbd1-4505-a30c-2635aa62e77d"),
        what="An office elevation (Ansicht Süd-West, 1:50, A0): the newer upload carries a yellow ink markup",
        changes=(
            TrueChange(
                "c1",
                1,
                "added",
                None,
                "yellow freehand ring around the eave and roof window (an ink annotation, not page content)",
                None,
                (0.5766, 0.2708, 0.1863, 0.2359),
            ),
        ),
        marks=(
            AskedMark("a1", 1, (0.62, 0.36, 0.03, 0.03), "Dachüberstand Süd-West anpassen", "look"),
            AskedMark("a2", 1, (0.20, 0.60, 0.04, 0.04), "Geländer Terrasse ergänzen", "not_done"),
        ),
        notes=(
            "Nothing else differs: the same 14 201 page objects and no text change. The markup lives in an "
            "/Annot, so an engine that reads only page content cannot see it.",
        ),
    ),
    Real(
        name="r04-schnitt-same-file",
        source="schnitt",
        older="schnitt-250120-c7b820ed.pdf",
        newer="schnitt-250124-4a4dbf34.pdf",
        dev=("c7b820ed-ce9e-43fb-9969-ab8c41e2adec", "4a4dbf34-80fd-48b3-a4ad-529b7c7becfa"),
        what="An office perspective section uploaded twice under two dates; the files are byte-identical",
        changes=(),
        marks=(AskedMark("a1", 1, (0.48, 0.48, 0.04, 0.04), "Deckenaufbau prüfen", "not_done"),),
    ),
)

COMMITTED: tuple[Real, ...] = (_generator_b_to_c(),)

LOCAL_SOURCES: dict[str, Callable[[], bytes]] = {
    "generator-B": lambda: _generator("B"),
    "generator-C": lambda: _generator("C"),
}


def _pages(pdf: bytes) -> int:
    return len(pdfium.PdfDocument(pdf))


def pair(real: Real, older: bytes, newer: bytes) -> golden.Pair:
    made = golden.Pair(
        name=real.name,
        source=real.source,
        labelled="hand",
        pages=_pages(newer),
        null=not real.changes,
        what=real.what,
        changes=real.changes,
        marks=real.marks,
        page_mm=build.page_mm(older),
        notes=(f"dev documents {real.dev[0]} -> {real.dev[1]}", *real.notes),
    )
    made.check()
    return made


def write_committed(out: Path) -> list[golden.Stored]:
    stored = []
    for real in COMMITTED:
        older, newer = LOCAL_SOURCES[real.older](), LOCAL_SOURCES[real.newer]()
        stored.append(golden.write(out, pair(real, older, newer), older, newer))
    return stored


def write_office(sources: Path, out: Path) -> list[golden.Stored]:
    stored = []
    for real in OFFICE:
        older, newer = (sources / real.older).read_bytes(), (sources / real.newer).read_bytes()
        stored.append(golden.write(out, pair(real, older, newer), older, newer))
    return stored
