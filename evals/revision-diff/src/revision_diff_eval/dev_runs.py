from __future__ import annotations

import json
from pathlib import Path
from typing import Any

from revision_diff_eval.engines import ENGINE_COMPARE
from revision_diff_eval.engines import ENGINE_NOTICE
from revision_diff_eval.engines import report_json
from revision_diff_eval.score import PageReport
from revision_diff_eval.score import Place
from revision_diff_eval.score import Report

COMPARE_MODELS = ("decide.revision:triage", "revision-visual-compare")


def _box(row: dict[str, Any]) -> tuple[float, float, float, float]:
    return row["x"], row["y"], row["w"], row["h"]


def _spanned(before: dict[str, float], after: dict[str, float]) -> tuple[float, float, float, float]:
    x0, y0 = min(before["x"], after["x"]), min(before["y"], after["y"])
    x1 = max(before["x"] + before["w"], after["x"] + after["w"])
    y1 = max(before["y"] + before["h"], after["y"] + after["h"])
    return x0, y0, x1 - x0, y1 - y0


def _cost(raw: dict[str, Any], names: tuple[str, ...], traces: set[str]) -> float | None:
    rows = [r for r in raw.get("langfuse", []) if r.get("name") in names and r["traceId"] in traces]
    if any(r.get("totalCost") is None for r in rows):
        return None
    if rows:
        return round(sum(r["totalCost"] for r in rows), 6)
    return 0.0 if raw.get("langfuse_checked") else None


def compare(raw: dict[str, Any]) -> Report:
    pages, places = [], []
    for page_key, answer in sorted(raw["compare"].items(), key=lambda item: int(item[0])):
        page = int(page_key)
        response = answer.get("response") or {}
        if "error" in response:
            pages.append(PageReport(page, "failed", str(response["error"]), answer.get("seconds")))
            continue
        state = "aligned" if response.get("method") == "geometry" else "fell_back"
        pages.append(PageReport(page, state, None, answer.get("seconds")))
        places += [Place(page, _box(region)) for region in response.get("regions", [])]
        places += [Place(page, _spanned(move["before"], move["after"])) for move in response.get("moves", [])]
    own = {r["traceId"] for r in raw.get("langfuse", []) if r.get("caused_by") != "notice"}
    notes = (f"dev documents {raw['older_id']} -> {raw['newer_id']}",)
    return Report(
        raw["pair"], ENGINE_COMPARE, tuple(pages), tuple(places), cost_usd=_cost(raw, COMPARE_MODELS, own), notes=notes
    )


def notice(raw: dict[str, Any], pages: int) -> Report:
    proposed = [a for a in raw.get("annotations", []) if _by_agent(a)]
    places = tuple(Place(a.get("page", 1), _box(a)) for a in proposed if all(k in a for k in "xywh"))
    traces = {r["traceId"] for r in raw.get("langfuse", []) if r.get("caused_by") == "notice"}
    ran = bool(raw.get("notice_ran") or traces or proposed)
    why = raw.get("notice_skipped") or (None if ran else "outcome not recorded")
    reports = tuple(PageReport(page, "not_run" if why else "aligned", why) for page in range(1, pages + 1))
    cost = None if raw.get("notice_cost_unknown") else _cost(raw, COMPARE_MODELS, traces)
    silent = () if proposed or why else (f"silent: no proposal by {raw.get('notice_checked_at')}",)
    return Report(raw["pair"], ENGINE_NOTICE, reports, places, cost_usd=cost, notes=silent)


def _by_agent(annotation: dict[str, Any]) -> bool:
    return annotation.get("authorKind") == "agent" and annotation.get("kind") == "hint"


def record(raw_folder: Path, out: Path, pages: dict[str, int]) -> None:
    raws = [json.loads(path.read_text()) for path in sorted(raw_folder.glob("*.json"))]
    for engine, reports in (
        (ENGINE_COMPARE, [compare(raw) for raw in raws]),
        (ENGINE_NOTICE, [notice(raw, pages[raw["pair"]]) for raw in raws]),
    ):
        data = {"engine": engine, "reports": [report_json(report) for report in reports]}
        (out / f"{engine}.json").write_text(json.dumps(data, indent=1, ensure_ascii=False) + "\n")
