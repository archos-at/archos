from __future__ import annotations

from dataclasses import dataclass
from dataclasses import field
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


@dataclass
class Replay:
    look: dict[str, Any]
    why: str
    looked: bool
    look_cost: float = 0.0
    cost: dict[str, float] = field(default_factory=dict)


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


def _replay_section(
    before: list[PageReads],
    after: list[PageReads],
    replays: dict[str, Replay],
    systems: list[str],
    meta: dict[str, Any],
) -> list[str]:
    before_rows = summarise(before, systems)
    after_rows = summarise(after, systems)
    return [
        "## The gate of this checkout, replayed",
        "",
        f"Each labelled page goes through this checkout's gate (`look.rs`, `title_block.rs`; Look's kinds "
        f"{', '.join(meta.get('picture_kinds') or []) or 'none'} or its likelihood from {meta.get('looking_from')} "
        "are described), mirrored in `gate.py`: Look is asked where the gate now asks it, and a page "
        "whose reading changes is read again. *As this checkout reads*: the stored read where the reading stays, "
        "the fresh read where it changes. *On Describe*: that model describes, transcription stays with prod's model.",
        "",
        *_replayed(before_rows, after_rows, systems, meta["prod"]),
        "### Pages whose gate changes",
        "",
        *_changed(before, after, replays),
        "### Model calls and cost of what this checkout reads",
        "",
        *_calls(before, replays, systems),
    ]


def _moved(before: Tally | None, after: Tally | None) -> str:
    return f"{shown(before)} → {shown(after)}"


def _replayed(before: dict[str, Row], after: dict[str, Row], systems: list[str], prod: str) -> list[str]:
    others = [system for system in systems if system != prod]
    header = [
        "page kind",
        "with picture facts",
        "gate misses",
        "picture facts",
        f"{prod}, as prod reads → as this checkout reads",
    ]
    header += [f"{system} on Describe, as this checkout reads" for system in others]
    header += ["Look kind", "view", "storey"]
    body = []
    for category, row in after.items():
        old = before[category]
        cells = [
            _name(category),
            str(row.pictured),
            f"{old.gate_misses} → {row.gate_misses}",
            str(row.picture_facts),
            _moved(old.recall.get(PROD), row.recall.get(PROD)),
        ]
        cells += [shown(row.recall.get(behind_gate(system))) for system in others]
        cells += [_moved(old.look.get(key), row.look.get(key)) for key in ("kind", "view", "storey")]
        body.append(cells)
    return _table(header, body)


def _step(look: dict[str, Any]) -> str:
    needs = look.get("needs_looking")
    shown_needs = f" {needs:.2f}" if isinstance(needs, int | float) and look.get("settled_by") == "model" else ""
    storey = f", {look['storey']}" if look.get("storey") else ""
    return (
        f"{look.get('settled_by') or '–'}: {look.get('reading') or '–'}{shown_needs}, {look.get('kind') or '–'}{storey}"
    )


def _changed(before: list[PageReads], after: list[PageReads], replays: dict[str, Replay]) -> list[str]:
    by_key = {reads.page.key: reads for reads in after}
    body = []
    for old in before:
        new, replay = by_key.get(old.page.key), replays.get(old.page.key)
        if new is None or replay is None or (old.look == new.look and not replay.looked):
            continue
        facts = old.page.picture_facts
        found = [sum(reads.said(PROD, fact) for fact in facts) for reads in (old, new)]
        body.append(
            [
                old.page.short,
                _name(old.page.category),
                _step(old.look),
                f"{replay.why}; {_step(new.look)}",
                f"{found[0]}/{len(facts)} → {found[1]}/{len(facts)}",
            ]
        )
    return _table(["page", "kind", "stored", "this checkout", "picture facts found"], body)


def _calls(before: list[PageReads], replays: dict[str, Replay], systems: list[str]) -> list[str]:
    documents = len({reads.page.doc for reads in before})
    stored_reads = {reads.page.key for reads in before if reads.unread is None}
    read = [key for key, replay in replays.items() if (replay.look.get("reading") or "none") != "none"]
    looks = [replay for replay in replays.values() if replay.looked]
    lines = [
        f"On {len(before)} labelled pages of {documents} documents: Look asked on {len(looks)} more pages "
        f"(USD {sum(replay.look_cost for replay in looks):.4f}); {len(read)} pages read, "
        f"{len(set(read) - stored_reads)} more than stored.",
        "",
    ]
    body = []
    for system in systems:
        costs = [replays[key].cost[system] for key in read if system in replays[key].cost]
        total = sum(costs)
        body.append(
            [
                system,
                str(len(costs)),
                f"{total:.4f}",
                f"{total / max(len(costs), 1):.4f}",
                f"{total / max(documents, 1):.4f}",
            ]
        )
    header = ["reads with", "pages read", "USD", "USD per read page", "USD per document"]
    return [*lines, *_table(header, body)]


def render(
    all_reads: list[PageReads],
    systems: list[str],
    meta: dict[str, Any],
    after: list[PageReads] | None = None,
    replays: dict[str, Replay] | None = None,
) -> str:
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
        *(_replay_section(all_reads, after, replays or {}, systems, meta) if after is not None else []),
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
