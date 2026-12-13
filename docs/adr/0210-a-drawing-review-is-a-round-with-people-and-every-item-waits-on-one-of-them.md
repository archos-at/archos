---
status: accepted
date: 2026-12-04
decision-makers: product owner, Grid engineering
consulted: Grid engineering
informed: everyone working in this repo
---

# A drawing review is a round with people, and every item on the sheet waits on one of them

**Amended by [ADR-0218](0218-a-document-opens-as-the-plan-with-nothing-beside-it-and-the-agent-adds-nothing-unasked.md) (2026-12-10):** a change is no longer an item. It is a row of `revision_changes`, drawn as a change mark, with no holder, no number and no „Gesehen“, so the row „a change (`kind = 'change'`)“ below and `annotation_notes` go. The round, its people, guests and the handshake stay.

## Context and Problem Statement

The drawing review had annotations and nothing around them. An annotation went
`open → resolved` and named an assignee. There was no record of the review
itself: not who takes part, not by when, not who outside the office must
respond to a revision. So the panel could only list annotations by status, and
nobody could see whose move it was.

The round-6 design of the file view (owner decision, 2026-12-04: build it as
drawn, feature complete) makes the review collaborative and asynchronous. The
panel is one list grouped by who has the ball: "Waiting on you", "Waiting on
Anna Berger · drafts", "To note". The drafter marks a correction done and sends
it back; whoever raised it confirms. A change a new revision brought that nobody
asked for is an item too, which each person notes. External parties come in by
link and see only what is shared with them.

## Decision Drivers

* Each item has exactly one holder at a time, derivable from stored facts.
* Numbers run once over a sheet's life, across revisions and replacing files.
* Nothing office-only reaches a guest: the server filters, never the client.
* No new lifecycle status. `open → resolved | dismissed` stays; "done" and
  "sent" are facts on open work, so every existing reader keeps working.

## Decision Outcome

**A round.** `drawing_reviews` holds one round per document, with its due day.
At most one is open per document. `drawing_review_people` names who is in it and
what they do: `reviews`, `drafts`, `responds` (owes a response to the revision)
or `follows`, with a trade `label` ("Structural") and whether they are
`external`. A response ("comments, proceed") is stored on the person's row.

**Guests.** `review_guests` holds a person outside the office, with no account,
by an id `guest_<uuid>` that can never be mistaken for a WorkOS id. A guest can
be in a round, hold an item and raise one. How a guest reaches the sheet (a
link) is its own decision, built on this table.

**An item's holder** (`ui/features/documents/lib/review-balls.ts`, and
`holderOf` in `bff/drawing-reviews/service.ts`):

| Item | Holder |
|---|---|
| a suggestion (`proposed`) | whoever may decide it in the office |
| open, `sent_at` set | who raised it (`created_by`, or `accepted_by` for a suggestion someone took), to confirm |
| open, `done_at` set, not sent | the assignee, to send |
| open, assigned | the assignee, to fix or answer |
| open, unassigned | nobody: listed as "Not assigned" |
| a change (`kind = 'change'`) | nobody: each person notes it (`annotation_notes`) |

`done_at`, `done_by`, `done_how` (`changed` or `no_change`), `done_in` (where it
was fixed when not on this sheet: "M-102, issued 9 Dec") and `sent_at` sit on
`document_annotations`. Confirming is resolving; sending back clears them. When
ARCHOS looked at the fix after it was marked done, the raiser may also split
what is left into a new item at the same spot, for the same person.

**The round's note.** `drawing_reviews.note` is the note to everyone written
when the round starts or changes.

**Visibility.** `shared_with` on an item lists the guests who may see it, or
`'*'` for every guest of the round. Empty is office only, the default. A guest
also sees what they raised and what they hold.

**Changes.** `kind = 'change'` is an item ARCHOS found in a new revision that
nobody asked for. It carries `change` (revision, a guard of `level`,
`dimension` or `fire_rating`, the area, before and after). Noting many at once
skips the guarded ones, which are listed apart as "needs a look".

**Numbers.** `insertDocumentAnnotations` takes a `numberFloor`: the highest
number the sheet's earlier documents gave, so a replacing file continues the
count.

**The card.** Under the item's title, one line says who handed it on and who
has it now: "You → Anna Berger · fix". Hovering a pin says the same: "Raised by
Miriam Hofer · with Anna Berger". The card's actions follow the holder: mark done
or nothing to change, send to the raiser, confirm or send back, note.

**Since your last visit.** `review_visits` keeps a person's last visit and the
one before; the panel counts what came after the one before.

Starting or widening a round sits behind the entitlement flag `review-invites`, off until an operator targets an office (the owner's decision, 2026-12-04).

### Confirmation

* `apps/workspace/ui/features/documents/lib/review-balls.spec.ts`: the holder of
  every row of the table above, the groups of the one list and their order.
* `authz-coverage.spec.ts`: every route under `review/` and the `send`, `note`
  and `remind` routes declare `authz`.
* `rls-coverage.spec.ts`: every table of migration 0297 is behind
  `secure_table`.
* `apps/workspace/bff/drawing-reviews/repository.integration.spec.ts`, against
  Postgres: one open round per document, a response kept only while its person
  still responds, a closed round refusing changes, the visit before last, a
  change noted once per person, sending only what the drafter finished for that
  raiser, and another organization reading none of it.

### Consequences

* Good: the panel, the card and the minutes all read the same holder.
* Good: existing readers of `status` are untouched.
* Bad: the holder is derived in two places (server for reminders, client for
  the list). Both follow the table above; a spec pins each.
