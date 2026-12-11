---
status: superseded by ADR-0218
date: 2026-12-10
decision-makers: product owner, Grid engineering
consulted: Grid engineering
informed: everyone working in this repo
---

# A new revision's unasked differences are numbered items, found by geometry and kept per page

## Context and Problem Statement

A drafter uploads revision 4 of a sheet. The review asked for three changes; the
drafter made eleven. Until now ARCHOS boxed what moved only when someone clicked
Compare, or, where the office switched it on, as proposed hints from a vision
model ([ADR-0130](0130-piloti-notices-a-new-fassung.md)). Neither leaves a record
a round can work through. The eight changes nobody asked for are where a review
misses things.

The round-6 design (owner decision, 2026-12-04: build it as drawn) makes each
such difference an item of the round, numbered like every other item, which each
person notes ([ADR-0210](0210-a-drawing-review-is-a-round-with-people-and-every-item-waits-on-one-of-them.md)
gives the item its kind, `change`). This record decides how the differences are
found, kept, and shown when they cannot be.

## Decision Drivers

* Unasked, for every revision: no switch, no budget, nothing a person starts.
* The same difference is never written twice, whatever reruns.
* An item's number continues the sheet's count across replacing files.
* When two revisions cannot be laid on each other, say why, and list nothing:
  a wrong list is worse than none.
* Every count keeps all open work: narrowing the view never hides an item.

## Considered Options

* Geometry from the two PDF files (`sheet_diff`), page by page, in a BFF job.
* The vision model per page, as the notice of ADR-0130 does.
* Only on request, from the compare view.

## Decision Outcome

Chosen option: geometry from the two files, because it needs no model call (so
it can run for every revision), it says where and how sure, and it fails
loudly where it cannot align instead of guessing. The vision notice of ADR-0130
stays as it is, behind its switch.

**The job.** `notifyNewRevision` queues a `revision_changes` job in the
transaction that claims the revision's announcement, for a same-name version
and for a confirmed link (`apps/workspace/bff/drawing-reviews/changes-queue.ts`).
Its id is uuid5 of the pair, plus the points when a person picked them. It runs
as the announcement's actor, reads both documents through `SCREENED_ONLY`, and
stops while either revision's bytes are held.

**The comparison.** `POST /v1/revision-items` (`agent.knowledge.revision_items`)
lays each page on the other by the texts both print once, else the page itself,
else two grid points a person picked on each. A page is `aligned`, with how and
how well (grid span, largest deviation in mm on paper, the shift it detects
from in the building's units), or `failed`, with reasons a person can act on.
`revision_comparisons` keeps one row per page of the pair.

**The items.** Only an aligned page writes items. Each difference is one item of
kind `change`, shape `region`, shared with every guest of the round
(`sharedWith ['*']`), written by the agent. `found_in` (the comparison) and
`found_at` (its index on the page) are unique together, so a rerun writes
nothing twice. The number comes after the highest number the sheet's earlier
documents gave (`sheetNumberFloor`, over the revision links). A guard (a level, a
dimension, a fire rating) marks a change that bulk noting skips. A moved piece
keeps where it stood (`change.beforeBox`), the dashed line on its card.

**The asked items.** The same call answers each open mark of the revision
before: changed here, no change here, drawn elsewhere, not found. The panel's
rows say it ("✓ done · changed here", "done · no change here" in ochre, "not
found · Place again").

**When it fails.** A failed page lists nothing and places no pin. The panel says
why in plain words, and where two points can help (`axes_unread`, `page_size`,
`few_shared`, `points_apart`) offers "Align by two grid points". Picking them
sets the page back to `pending` and runs the job again.

**The lens.** The header counts the unasked changes and the asked items the
revision touched ("11 changes since Revision 3 · 8 to note"). The lens narrows
the list to those and counts the rest under "Also waiting on you"; it is not a
mode, and no count changes with it.

**Bulk noting.** From ten changes to note, they group by area or by kind;
noting a group asks once, skips the guarded, and records one
`annotation_bulk_notes` row ("noted 10 in Unit 4 · 13 Jan").

### Consequences

* Good, because every revision gets its differences without a model call or a
  switch, and the same list on every rerun.
* Good, because a failed alignment is said, with its reason, instead of a list
  of everything.
* Bad, because the comparison is page for page and of linework and printed text
  only: line weights, colours and images are not compared, and a sheet inserted
  in the middle shifts every pair after it. The differences line says so.
* Bad, because a mark a person sets on a replacing file still counts from that
  file's own highest number; only the change items take the floor.

### Confirmation

* `apps/workspace/bff/drawing-reviews/changes-job.spec.ts`: numbered after the
  floor, nothing written twice on a rerun, a failed page writes nothing, picked
  points are sent.
* `packages/agent/tests/knowledge/test_revision_items.py`: alignment, the
  failure reasons, the answers to open marks, the guards.
* `apps/workspace/ui/features/documents/lib/revision-changes.spec.ts`: the
  header count and the lens keep every open item counted.
* `rls-coverage.spec.ts` and `authz-coverage.spec.ts`: the two tables of
  migration 0301 are behind `secure_table`, the two routes declare `authz`.

## More Information

[`revisions.md`](../architecture/revisions.md#a-new-revisions-unasked-changes-are-items)
describes the flow; [`schema.md`](../database/schema.md) the tables.
