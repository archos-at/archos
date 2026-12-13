#!/usr/bin/env python3

from __future__ import annotations

import argparse
import json
import os
import sys
import time
from collections.abc import Callable
from pathlib import Path
from typing import Any

REPO_ROOT = Path(__file__).resolve().parents[2]
for part in ("", "packages/agent/src", "packages/knowledge-layer/testing", "packages/agent/tests/testing"):
    sys.path.insert(0, str(REPO_ROOT / part))

from agent.drawings.sheet_measure import Request  # noqa: E402
from agent.drawings.sheet_scale import METRES_PER_POINT_ON_PAPER  # noqa: E402
from agent.drawings.sheet_scale import Calibration  # noqa: E402
from agent.drawings.sheet_types import Sheet  # noqa: E402
from scripts.room_reading_eval import labels  # noqa: E402
from scripts.room_reading_eval.labels import Page  # noqa: E402
from scripts.room_reading_eval.report import compare  # noqa: E402
from scripts.room_reading_eval.report import render  # noqa: E402
from scripts.room_reading_eval.scoring import Found  # noqa: E402
from scripts.room_reading_eval.scoring import PageScore  # noqa: E402
from scripts.room_reading_eval.scoring import found_scale  # noqa: E402
from scripts.room_reading_eval.scoring import score  # noqa: E402

Read = Callable[[Sheet, Request], "list[Found] | str"]
MODEL_SWITCH = "DECISIONS_ENABLED"


def _today(sheet: Sheet, request: Request) -> list[Found] | str:
    from agent.drawings import sheet_rooms
    from agent.drawings.sheet_answers import Measurement

    found = sheet_rooms.detect_rooms(sheet, request)
    if not isinstance(found, sheet_rooms.RoomsFound):
        return found.cause or found.reason
    rooms = []
    for room in found.rooms:
        answer = room.answer
        measured = isinstance(answer, Measurement)
        label = room.label or (room.stamp.lines[0] if room.stamp and room.stamp.lines else None)
        name = room.name or (" ".join(room.stamp.lines) if room.stamp else "")
        rooms.append(
            Found(
                tuple(room.points),
                label,
                name,
                answer.value if measured else None,
                answer.interval[0] if measured else None,
                answer.interval[1] if measured else None,
                answer.scale.ratio if measured else None,
            )
        )
    return rooms


READERS: dict[str, Read] = {"today": _today}


def _arguments() -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="Rooms eval: every room of a page against hand-labelled dev plans")
    parser.add_argument("--documents", type=Path, help="a folder holding each labelled document as <id>/<file>")
    parser.add_argument("--reader", choices=sorted(READERS), default="today")
    parser.add_argument("--out", type=Path, default=Path("/tmp/room_reading_eval") / time.strftime("%Y%m%d-%H%M%S"))
    parser.add_argument("--key-file", type=Path, help="a file with an OPENROUTER_API_KEY= line, for the decision model")
    parser.add_argument("--no-model", action="store_true", help="read without the decision model")
    parser.add_argument("--only", nargs="*", default=[], help="document id prefixes to run")
    truth = "also read the 17 sheets of the ground-truth set and the numbered plan"
    parser.add_argument("--ground-truth", action="store_true", help=truth)
    parser.add_argument("--report", type=Path, help="re-render a results.json, no reading")
    parser.add_argument("--compare", nargs=2, type=Path, metavar=("BEFORE", "AFTER"), help="two results.json")
    return parser.parse_args()


def _key(path: Path | None) -> None:
    if path is None or os.environ.get("OPENROUTER_API_KEY"):
        return
    for line in path.read_text(encoding="utf-8").splitlines():
        name, _, value = line.partition("=")
        if name.strip() in ("OPENROUTER_API_KEY", "OPENROUTER_KEY") and value.strip():
            os.environ["OPENROUTER_API_KEY"] = value.strip().strip("'\"")
            return


def _file(documents: Path, doc: str) -> Path:
    folder = documents / doc
    files = sorted(folder.iterdir()) if folder.is_dir() else sorted(documents.glob(f"{doc}.*"))
    if not files:
        raise FileNotFoundError(f"no file for {doc} under {documents}")
    return files[0]


def _sheet(data: bytes, page: int) -> tuple[Sheet | None, str | None, float]:
    from agent.tools.drawings.sheet_source import SheetUnavailableError
    from agent.tools.drawings.sheet_source import _read_sheet
    from agent.tools.drawings.sheet_source import page_render

    started = time.perf_counter()
    try:
        sheet = _read_sheet(data, page, "eval.pdf")
    except SheetUnavailableError:
        return None, "too_dense", time.perf_counter() - started
    sheet.memo["page_render"] = page_render(data, page)
    return sheet, None, time.perf_counter() - started


def true_scale(sheet: Sheet, page: Page) -> tuple[Calibration, ...]:
    if not page.scale:
        return ()
    box = (0.0, 0.0, sheet.width_pt, sheet.height_pt)
    return (Calibration(box, page.scale * METRES_PER_POINT_ON_PAPER, sheet.width_pt, "the eval's true scale"),)


def _timed(read: Read, sheet: Sheet, request: Request, model: bool) -> tuple[list[Found] | str, float]:
    os.environ[MODEL_SWITCH] = "true" if model else "false"
    started = time.perf_counter()
    found = read(sheet, request)
    return found, time.perf_counter() - started


def read_page(read: Read, data: bytes, page: Page, model: bool) -> dict[str, Any]:
    sheet, refused, seconds = _sheet(data, page.page)
    times = {"read": seconds}
    if sheet is None:
        return {"refused": refused, "found": None, "seconds": times}
    request = Request(page=page.page, calibrations=true_scale(sheet, page))
    found, times["outlines"] = _timed(read, sheet, request, model=False)
    scale = None if isinstance(found, str) else _scale_found(read, data, page)
    if model and not isinstance(found, str):
        fresh, _, _ = _sheet(data, page.page)
        found, times["named"] = _timed(read, fresh, request, model=True)
    if isinstance(found, str):
        return {"refused": found, "found": None, "seconds": times, "scale": scale}
    return {"refused": None, "found": [item.to_json() for item in found], "seconds": times, "scale": scale}


def _scale_found(read: Read, data: bytes, page: Page) -> float | None:
    bare, _, _ = _sheet(data, page.page)
    if bare is None:
        return None
    found, _ = _timed(read, bare, Request(page=page.page), model=False)
    return None if isinstance(found, str) else found_scale(found)


def _ground_truth(read: Read) -> tuple[int, int]:
    from agent_testing import ground_truth
    from shapely.geometry import Point
    from shapely.geometry import Polygon

    os.environ[MODEL_SWITCH] = "false"
    held = of = 0
    for item in ground_truth.read_set():
        found = read(item.sheet, Request(calibrations=item.calibrations()))
        for view in item.truth.views:
            width, depth, left = view.size
            wall, right = view.wall, left + view.partition
            for x, area in (
                ((wall + left) / 2, (left - wall) * (depth - 2 * wall)),
                ((right + width - wall) / 2, (width - wall - right) * (depth - 2 * wall)),
            ):
                of += 1
                if isinstance(found, str):
                    continue
                centre = Point(view.share(x, depth / 2))
                holding = [room for room in found if len(room.points) >= 3 and Polygon(room.points).contains(centre)]
                if len(holding) == 1 and holding[0].low_m2 is not None:
                    held += int(holding[0].low_m2 <= area <= holding[0].high_m2)
    return held, of


def _numbered_plan(read: Read) -> list[dict[str, Any]]:
    from knowledge_layer_testing.drawing_sheets import NumberedPlan
    from knowledge_layer_testing.drawing_sheets import legend_name
    from knowledge_layer_testing.sheet_fixtures import build_sheet_pdf
    from shapely.geometry import Point
    from shapely.geometry import Polygon

    os.environ[MODEL_SWITCH] = "false"
    plan = NumberedPlan()
    sheet, refused, _ = _sheet(build_sheet_pdf([plan.page]), 1)
    found: list[Found] | str = refused or "unread"
    if sheet is not None:
        box = (0.0, 0.0, sheet.width_pt, sheet.height_pt)
        scale = Calibration(box, plan.metres_per_point, sheet.width_pt, "the plan's scale")
        found = read(sheet, Request(page=1, calibrations=(scale,)))
    outlined = [] if isinstance(found, str) else [item for item in found if len(item.points) >= 3]
    rooms = []
    for room in plan.rooms:
        centre = Point(plan.share(*room.centre))
        areas = [item.value_m2 for item in outlined if Polygon(item.points).contains(centre)]
        rooms.append({"name": legend_name(room.label), "drawn_m2": room.area_m2, "found_m2": areas})
    return rooms


def _scores(results: dict[str, Any], pages: list[Page]) -> list[PageScore]:
    by_key = {f"{page.doc}/{page.page}": page for page in pages}
    scores = []
    for key, result in results["pages"].items():
        found = None if result["found"] is None else [Found.from_json(raw) for raw in result["found"]]
        scores.append(score(by_key[key], found, result["refused"], result["seconds"], result.get("scale")))
    return scores


def _ground(results: dict[str, Any]) -> tuple[int, int] | None:
    value = results.get("ground_truth")
    return None if value is None else (value[0], value[1])


def main() -> int:
    arguments = _arguments()
    pages = labels.load()
    if arguments.compare:
        before, after = (json.loads(path.read_text(encoding="utf-8")) for path in arguments.compare)
        print(compare((before["reader"], _scores(before, pages)), (after["reader"], _scores(after, pages))))
        return 0
    if arguments.report:
        results = json.loads(arguments.report.read_text(encoding="utf-8"))
        print(render(results["reader"], _scores(results, pages), _ground(results), results.get("numbered_plan")))
        return 0
    if arguments.documents is None:
        print("--documents is needed to read", file=sys.stderr)
        return 2
    _key(arguments.key_file)
    model = not arguments.no_model and bool(os.environ.get("OPENROUTER_API_KEY"))
    read = READERS[arguments.reader]
    chosen = [page for page in pages if not arguments.only or any(page.doc.startswith(p) for p in arguments.only)]
    results: dict[str, Any] = {"reader": arguments.reader, "model": model, "pages": {}}
    for page in chosen:
        data = _file(arguments.documents, page.doc).read_bytes()
        results["pages"][f"{page.doc}/{page.page}"] = read_page(read, data, page, model)
        print(f"read {page.doc[:8]} p{page.page}", file=sys.stderr)
    if arguments.ground_truth:
        results["ground_truth"] = _ground_truth(read)
        results["numbered_plan"] = _numbered_plan(read)
    arguments.out.mkdir(parents=True, exist_ok=True)
    (arguments.out / "results.json").write_text(json.dumps(results, ensure_ascii=False, indent=1), encoding="utf-8")
    report = render(arguments.reader, _scores(results, pages), _ground(results), results.get("numbered_plan"))
    (arguments.out / "report.md").write_text(report, encoding="utf-8")
    print(report)
    print(f"written to {arguments.out}", file=sys.stderr)
    return 0


if __name__ == "__main__":
    sys.exit(main())
