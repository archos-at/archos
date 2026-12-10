from __future__ import annotations

import json
import time
from collections.abc import Callable
from dataclasses import asdict
from pathlib import Path
from typing import Any

from revision_diff_eval.golden import Pair
from revision_diff_eval.golden import Stored
from revision_diff_eval.golden import Verdict
from revision_diff_eval.score import REPORTED_STATES
from revision_diff_eval.score import PageReport
from revision_diff_eval.score import Place
from revision_diff_eval.score import Report

ENGINE_ITEMS = "e1-change-items"
ENGINE_GEOMETRY = "e2-geometry"
ENGINE_COMPARE = "e2-compare"
ENGINE_NOTICE = "e3-notice"
ENGINE_CHANGES = "e4-revision-changes"

ANSWERED: dict[str, Verdict] = {
    "changed_here": "done",
    "drawn_elsewhere": "done",
    "no_change_here": "not_done",
}


def _box(row: dict[str, Any]) -> tuple[float, float, float, float]:
    return row["x"], row["y"], row["w"], row["h"]


def _spanned(before: tuple[float, ...], after: tuple[float, ...]) -> tuple[float, float, float, float]:
    x0, y0 = min(before[0], after[0]), min(before[1], after[1])
    return x0, y0, max(before[2], after[2]) - x0, max(before[3], after[3]) - y0


def change_items(stored: Stored) -> Report:
    from agent.knowledge import revision_items
    from agent.knowledge import revision_recheck

    pair = stored.pair
    started = time.perf_counter()
    pages = revision_items.revision_items(stored.older, stored.newer, [])
    seconds = (time.perf_counter() - started) / max(len(pages), 1)
    places = [Place(page["page"], _box(item), item.get("guard")) for page in pages for item in page["changes"]]
    marks = [revision_recheck.mark(m.id, m.page, *m.box, m.text) for m in pair.marks]
    answered = revision_items.revision_items(stored.older, stored.newer, marks) if marks else []
    verdicts = {answer["id"]: ANSWERED.get(answer["state"]) for page in answered for answer in page["answers"]}
    reports = tuple(
        PageReport(
            page["page"],
            page["state"] if page["state"] in REPORTED_STATES else "failed",
            ",".join(r["reason"] for r in page["reasons"]) or None,
            round(seconds, 3),
        )
        for page in pages
    )
    return Report(pair.name, ENGINE_ITEMS, reports, tuple(places), answers_marks=True, verdicts=verdicts)


def geometry(stored: Stored) -> Report:
    from agent.knowledge import revision_geometry

    pair = stored.pair
    places, reports = [], []
    for page in range(1, pair.pages + 1):
        started = time.perf_counter()
        try:
            found = revision_geometry.compare_pages(stored.older, stored.newer, page)
        except Exception as error:  # noqa: BLE001 - the route falls back to the picture on any reader fault
            found, fault = None, type(error).__name__
        else:
            fault = None
        seconds = round(time.perf_counter() - started, 3)
        if found is None:
            reports.append(PageReport(page, "fell_back", fault, seconds))
            continue
        reports.append(PageReport(page, "aligned", None, seconds))
        places += [Place(page, _box(region)) for region in found.regions]
        places += [Place(page, _spanned(move.before, move.after)) for move in found.moves]
    return Report(pair.name, ENGINE_GEOMETRY, tuple(reports), tuple(places))


def revision_changes(stored: Stored) -> Report:
    from agent.knowledge import revision_changes as engine
    from agent.knowledge import revision_recheck

    pair = stored.pair
    marks = [revision_recheck.mark(m.id, m.page, *m.box, m.text) for m in pair.marks]
    started = time.perf_counter()
    found = engine.compare(stored.older, stored.newer, marks, count=10_000)
    pages = found["pages"]
    seconds = (time.perf_counter() - started) / max(len(pages), 1)
    places = [
        Place(page["newer_page"], _box(change["newer_box"]), change.get("guard"))
        for page in pages
        for change in page["changes"]
    ]
    places += [Place(page["newer_page"], _box(page["declared"]["box"])) for page in pages if page["declared"]]
    verdicts = {answer["id"]: ANSWERED.get(answer["state"]) for page in pages for answer in page["answers"]}
    redrawn = {page["older_page"] for page in pages if page["state"] == "redrawn"}
    verdicts |= {mark.id: "look" for mark in pair.marks if mark.page in redrawn}
    reports = tuple(
        PageReport(
            page["newer_page"],
            page["state"] if page["state"] in REPORTED_STATES else "failed",
            ",".join(r["reason"] for r in page["reasons"]) or None,
            round(seconds, 3),
        )
        for page in pages
    )
    return Report(pair.name, ENGINE_CHANGES, reports, tuple(places), answers_marks=True, verdicts=verdicts)


LOCAL: dict[str, Callable[[Stored], Report]] = {
    ENGINE_ITEMS: change_items,
    ENGINE_GEOMETRY: geometry,
    ENGINE_CHANGES: revision_changes,
}


def report_json(report: Report) -> dict[str, Any]:
    return asdict(report)


def report_from(data: dict[str, Any]) -> Report:
    return Report(
        pair=data["pair"],
        engine=data["engine"],
        pages=tuple(PageReport(**page) for page in data["pages"]),
        places=tuple(Place(p["page"], tuple(p["box"]), p.get("guard")) for p in data["places"]),
        answers_marks=bool(data.get("answers_marks", False)),
        verdicts=dict(data.get("verdicts", {})),
        cost_usd=data.get("cost_usd"),
        notes=tuple(data.get("notes", ())),
    )


def recorded(folder: Path, engine: str, pairs: list[Pair]) -> list[Report] | None:
    path = folder / f"{engine}.json"
    if not path.exists():
        return None
    reports = {data["pair"]: report_from(data) for data in json.loads(path.read_text())["reports"]}
    return [reports[pair.name] for pair in pairs if pair.name in reports]
