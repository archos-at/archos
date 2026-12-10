---
status: accepted
date: 2026-12-10
decision-makers: product owner
consulted: Grid engineering
informed: everyone working in this repo
---

# A document opens into a workspace of four objects, and only the Anmerkung is an issue

## Context and Problem Statement

The review of a document („Prüfansicht“) stores everything a person does on a
page as an Anmerkung: a measurement is an Anmerkung of shape `line`, `path` or
`polygon`, a kept count a `hint` with the text „{label}: {count}“, a kept room
a polygon `hint` (`bff/drawing-tape/kept-rooms.ts:37`), a revision's change an
Anmerkung of kind `change` (ADR-0210, ADR-0215), a plan check's result an
Anmerkung with a `finding`. Each therefore gets a number, a status, an empty
assignee and a place in „Bei Ihnen“, and the screen explains itself with a
legend of nine mark types that opens by itself on the first visit and a
five-part „So funktioniert ein Planlauf“ dialog. Rooms cannot be corrected at
all; a kept room is a frozen copy. Three engines compare two Fassungen and each
puts its result somewhere else. Asking the agent has nine entry points, and its
answer lives in a browser-only card.

None of it has customer use yet: three review clicks in Production in the 60
days to 2026-12-10, the rest our own testing on Staging (PostHog,
`$autocapture` with a `review-*`, `plan-check*`, `drawing-*` or `revision-*`
`data-attr`).

## Decision Drivers

* VISION: only what someone has to settle is an issue.
* A feature that has to be taught has failed; nothing in the workspace is
  explained by a legend, a tour or a dialog.
* Every improvement is proven on real drawings before and after.

## Considered Options

* Keep one list of Anmerkungen and filter it by kind.
* Four objects, each with its own shape, linked to the Anmerkung.

## Decision Outcome

Chosen option: "four objects", because a filter over one list keeps every
non-issue in the issue's shape and lifecycle, which is the fault.

* **Anmerkung** (issue), **Raum**, **Maß** and **Änderung** are separate
  objects with their own tables, BFF modules, tabs and page layers. Each of
  the other three becomes an Anmerkung through „Anmerkung setzen“, which links
  back (`about` on the Anmerkung).
* **Select, then act.** A click selects what is under the pointer and a bar at
  the selection names what can be done with it; the panel turns to that
  object's tab. Two tools stay for speed: Anmerkung (C) and Messen (M).
* **A question to the agent is an Anmerkung that starts „Nur für Sie“** and is
  shared with one click. One gesture (a lasso or a selection, then „{productName}
  fragen“), one runner (the server's wake job), one record (the thread).
* **Änderungen answers three questions**: what was asked and done, what
  changed unasked, what the title block's revision table declares. One engine
  replaces the change items, the on-demand „Vergleichen“ triage and ADR-0130's
  vision notice, once the eval of real pairs shows it beats each of them.
* **Rooms are stored per Fassung and corrected in place**: split, merge, move a
  corner, add, remove, rename. A correction is applied again on the next
  Fassung wherever its walls did not change.
* **Plan checks („Abgleich“) and the room schedule check („Mit Raumbuch
  abgleichen“) are deleted**, code and data.

This supersedes ADR-0215 and ADR-0130, and the part of ADR-0210 that makes a
revision's change an item of the round. The round, its holders and guests stay.

### Consequences

* Good, because each object's lifecycle is its own: a room never waits on
  anyone, a change is seen rather than resolved.
* Good, because the 670-line `document-review.tsx` becomes a shell and four
  modules that read no other module's rows.
* Bad, because three new tables move data out of `document_annotations` by
  expand, switch, contract.
* Bad, because offices lose plan checks and the Raumbuch comparison; neither
  had customer use.

### Confirmation

Nothing enforces the object split yet; review is the only gate until the
modules exist. Then: a spec that fails when a module under
`ui/features/documents/workspace/` imports another module's rows, and the
removal of `kind = 'change'` and the measure shapes from `ANNOTATION_KINDS` and
`ANNOTATION_SHAPES`, which makes a new non-issue Anmerkung fail to compile.
The proof of each step is the eval named in
[`document-workspace.md`](../design/document-workspace.md#how-it-is-proven).

## More Information

The design, screen by screen: [`document-workspace.md`](../design/document-workspace.md).
Revisit if offices ask for a plan check again with evidence of use.
