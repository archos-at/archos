from __future__ import annotations

from typing import Any

from scripts.drawing_reading_eval.labels import CATEGORIES
from scripts.drawing_reading_eval.scoring import PROD
from scripts.drawing_reading_eval.scoring import PageReads
from scripts.drawing_reading_eval.scoring import Row
from scripts.drawing_reading_eval.scoring import Tally
from scripts.drawing_reading_eval.scoring import behind_gate
from scripts.drawing_reading_eval.scoring import label_doubts
from scripts.drawing_reading_eval.scoring import misses
from scripts.drawing_reading_eval.scoring import summarise


def shown(tally: Tally | None) -> str:
    if tally is None or not tally.of:
        return "–"
    return f"{100 * tally.hit / tally.of:.0f}% ({tally.hit}/{tally.of})"


def _name(category: str) -> str:
    return CATEGORIES.get(category, "all pages")


def _table(header: list[str], rows: list[list[str]]) -> list[str]:
    return [
        "| " + " | ".join(header) + " |",
        "|" + "---|" * len(header),
        *("| " + " | ".join(row) + " |" for row in rows),
        "",
    ]


def _recall(rows: dict[str, Row], systems: list[str]) -> list[str]:
    header = ["page kind", "pages", "with picture facts", "gate misses", "picture facts", "luna, as prod reads"]
    header += [f"{system}, same gate" for system in systems] + [f"{system}, every page read" for system in systems]
    body = []
    for category, row in rows.items():
        cells = [
            _name(category),
            str(row.pages),
            str(row.pictured),
            str(row.gate_misses),
            str(row.picture_facts),
            shown(row.recall.get(PROD)),
        ]
        cells += [shown(row.recall.get(behind_gate(system))) for system in systems]
        body.append(cells + [shown(row.recall.get(system)) for system in systems])
    return _table(header, body)


def _same_pages(rows: dict[str, Row], systems: list[str]) -> list[str]:
    header = ["page kind", "luna, stored"] + [f"{system}, asked here" for system in systems]
    body = [
        [_name(category), shown(row.same_pages.get(PROD))] + [shown(row.same_pages.get(system)) for system in systems]
        for category, row in rows.items()
        if row.same_pages
    ]
    return _table(header, body)


def _indexed(rows: dict[str, Row], systems: list[str]) -> list[str]:
    header = ["page kind", "luna, as prod reads"] + [f"{system}, same gate" for system in systems]
    body = [
        [_name(category), shown(row.indexed.get(PROD))]
        + [shown(row.indexed.get(behind_gate(system))) for system in systems]
        for category, row in rows.items()
    ]
    return _table(header, body)


def _look(rows: dict[str, Row]) -> list[str]:
    body = [
        [_name(category), shown(row.look.get("kind")), shown(row.look.get("view")), shown(row.look.get("storey"))]
        for category, row in rows.items()
    ]
    return _table(["page kind", "kind", "view", "storey"], body)


def _gate(all_reads: list[PageReads], systems: list[str]) -> list[str]:
    body = []
    for reads in all_reads:
        facts = reads.page.picture_facts
        if not facts or reads.unread is None:
            continue
        found = [f"{system} {sum(reads.said(system, fact) for fact in facts)}/{len(facts)}" for system in systems]
        body.append([reads.page.short, _name(reads.page.category), reads.unread, ", ".join(found)])
    return _table(["page", "kind", "why the page was not read", "picture facts found when asked here"], body)


def _lost_in_reading(all_reads: list[PageReads], systems: list[str]) -> list[str]:
    body = [
        [miss.page.short, _name(miss.page.category), miss.fact.claim, ", ".join(miss.found_by) or "none"]
        for miss in misses(all_reads, systems)
        if miss.why.startswith("read")
    ]
    return _table(["page", "kind", "picture fact the stored read lacks", "said when asked here"], body)


def _spend(spend: dict[str, dict[str, Any]]) -> list[str]:
    body = [
        [
            model,
            str(spent["calls"]),
            str(spent["input_tokens"]),
            str(spent["output_tokens"]),
            f"{spent['cost_usd']:.4f}",
        ]
        for model, spent in spend.items()
    ]
    total = sum(spent["cost_usd"] for spent in spend.values())
    return [*_table(["model", "calls", "input tokens", "output tokens", "USD"], body), f"Total USD {total:.4f}", ""]


def render(all_reads: list[PageReads], systems: list[str], meta: dict[str, Any]) -> str:
    rows = summarise(all_reads, systems)
    judged = sum(1 for reads in all_reads for fact in reads.page.facts if fact.judged)
    facts = sum(len(reads.page.facts) for reads in all_reads)
    models = ", ".join(f"{name} = {model}" for name, model in meta["models"].items())
    lines = [
        "# Drawing-reading eval",
        "",
        f"Models: {models}. Judge: {meta['judge']}. Stored reads: {meta['stored']}. {len(all_reads)} pages, "
        f"{facts} facts, {judged} of them settled by the judge, the rest by string match.",
        "",
        "## Picture facts found, per page kind",
        "",
        "A picture fact is one only the page image shows. *As prod reads*: the stored read, a page the gate did not "
        "read counts as missed. *Same gate*: the model asked here, counted only on the pages prod read. "
        "*Every page read*: the model asked on every labelled page.",
        "",
        *_recall(rows, systems),
        "## On the pages prod read: the stored luna read against each model asked here",
        "",
        *_same_pages(rows, systems),
        "## Every fact, text layer plus read (what search can find)",
        "",
        *_indexed(rows, systems),
        "## Look against the labels (stored reads)",
        "",
        *_look(rows),
        "## Pages the gate did not read",
        "",
        *_gate(all_reads, systems),
        "## Picture facts lost on pages prod read",
        "",
        *_lost_in_reading(all_reads, systems),
        "## Labels to check",
        "",
        *([f"- {doubt}" for doubt in label_doubts(all_reads)] or ["None."]),
        "",
        "## Spend",
        "",
        *_spend(meta.get("spend") or {}),
    ]
    if meta.get("errors"):
        lines += ["## Errors", "", *[f"- {error}" for error in meta["errors"]], ""]
    return "\n".join(lines)
