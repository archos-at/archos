from __future__ import annotations

from collections.abc import Sequence
from dataclasses import dataclass
from dataclasses import field
from pathlib import Path
from typing import Any

import pypdfium2 as pdfium

from revision_diff_eval import edits
from revision_diff_eval import golden

MARK_MARGIN = 0.004


@dataclass(frozen=True)
class Op:
    fn: str
    page: int
    args: tuple[Any, ...] = ()
    kwargs: dict[str, Any] = field(default_factory=dict)

    def run(self, plan: edits.Plan) -> Any:
        return getattr(edits, self.fn)(plan.page(self.page), *self.args, **self.kwargs)


@dataclass(frozen=True)
class Edit:
    id: str
    kind: golden.Kind
    guard: golden.Guard | None
    what: str
    op: Op


@dataclass(frozen=True)
class Ask:
    id: str
    page: int
    text: str
    verdict: golden.Verdict
    on: str | None = None
    region: golden.Share | None = None


@dataclass(frozen=True)
class Spec:
    name: str
    source: str
    what: str
    edits: tuple[Edit, ...] = ()
    null: tuple[Op, ...] = ()
    redrawn: tuple[Op, ...] = ()
    base: tuple[Op, ...] = ()
    marks: tuple[Ask, ...] = ()
    notes: tuple[str, ...] = ()


def _grown(box: golden.Share) -> golden.Share:
    x, y, w, h = box
    m = MARK_MARGIN
    return round(x - m, 5), round(y - m, 5), round(w + 2 * m, 5), round(h + 2 * m, 5)


def _mark(ask: Ask, changes: dict[str, golden.TrueChange]) -> golden.AskedMark:
    if ask.on is not None:
        change = changes[ask.on]
        place = change.before or change.after
        assert place is not None
        box, page = _grown(place), change.page
    else:
        assert ask.region is not None, f"{ask.id} names a change or a region"
        box, page = ask.region, ask.page
    return golden.AskedMark(ask.id, page, box, ask.text, ask.verdict)


def page_mm(pdf: bytes) -> tuple[float, float]:
    document = pdfium.PdfDocument(pdf)
    width, height = document[0].get_size()
    return round(width / edits.PT_PER_MM, 1), round(height / edits.PT_PER_MM, 1)


def build(spec: Spec, source: bytes) -> tuple[golden.Pair, bytes, bytes]:
    older = edits.Plan.open(source)
    for op in spec.base:
        op.run(older)
    older_pdf = older.save()
    newer = edits.Plan.open(older_pdf)
    changes = {}
    for edit in spec.edits:
        placed = edit.op.run(newer)
        changes[edit.id] = golden.TrueChange(
            edit.id, edit.op.page, edit.kind, edit.guard, edit.what, placed.before, placed.after
        )
    for op in (*spec.redrawn, *spec.null):
        op.run(newer)
    newer_pdf = newer.save()
    pair = golden.Pair(
        name=spec.name,
        source=spec.source,
        labelled="written",
        pages=len(older),
        null=not spec.edits and not spec.redrawn,
        what=spec.what,
        changes=tuple(changes.values()),
        marks=tuple(_mark(ask, changes) for ask in spec.marks),
        page_mm=page_mm(older_pdf),
        notes=spec.notes,
        redrawn=tuple(sorted({op.page for op in spec.redrawn})),
    )
    pair.check()
    return pair, older_pdf, newer_pdf


def build_all(specs: Sequence[Spec], sources: dict[str, bytes], out: Path) -> list[golden.Stored]:
    return [golden.write(out, *build(spec, sources[spec.source])) for spec in specs]
