---
status: accepted
date: 2026-12-04
decision-makers: product owner, Grid engineering
consulted: Grid engineering
informed: everyone working in this repo
---

# A review meeting walks a sheet set, hides what is office only while outsiders are in the room, and its minutes are a snapshot

## Context and Problem Statement

ADR-0210 made a drawing review a round with people, where every item waits on
one of them. Offices settle most of a round in the weekly review meeting (the
Jour fixe): the reviewer walks the open items of a few sheets with the drafter,
the consultants and sometimes the client in the room, decides each one, names
who acts and by when, and writes minutes that go to everyone in the round.

The round-6 design draws this (frames v6, v12, v12-print). Two things make it
more than a filter over the list. People from outside the office sit in the
room and look at the same screen, so an item the office keeps to itself must
not appear there at all, not even as a number. And the minutes are a record:
what they said on the day they were sent must not change when the items move
on afterwards.

## Decision Drivers

* Nothing office only reaches an outsider: not on the shared screen, not in
  their copy of the minutes, not in what the server sends for it.
* A decision in the meeting moves the item the way any assignment does: the
  holder, the inbox and the room follow without a second path.
* Minutes read the same next month as on the day they were sent.
* The list, the card and the minutes keep the holder of ADR-0210.

## Decision Outcome

**A meeting** (`review_meetings`, migration 0300) is started on one sheet and
walks a set of sheets of the same project (`document_ids`, by default every
sheet of the project with an open round, in name order). At most one meeting
runs per sheet it starts on, and no two running meetings share a sheet. A
meeting left running for a day counts as ended. `review_meeting_people` holds
who was invited and who is present, office members and guests alike, with the
trade label and whether they are external.

**Office only while outsiders are present.** An item is office only when it is
shared with no guest (`shared_with` empty) and was neither raised nor is held by
a guest (`isOfficeOnly`, `bff/review-meetings/walk.ts`). While any external
person is marked present (`hidesOfficeOnly`), such items are not drawn, listed,
counted or recorded; the server refuses to record one (`reason: 'office-only'`).
The meeting bar says how many it passed over: "2 skipped so far · 8 on this
sheet" (`walkOf`).

**Recording** keeps one row per item and meeting (`review_meeting_records`):
the decision in words, who acts, the due day, and whether the meeting closed
the item as it is. Who acts and the due day are written to the item through
`updateAnnotation`, so its holder, the assignee's inbox (`attention.ts`) and the
room event follow as for any assignment. Recording a suggestion accepts it;
"Close, no change" resolves an item, or dismisses a suggestion. The item's row
reads "Decided 4 Dec · Anna Berger fixes" while the item is still where the
meeting left it (`recordedLine`).

**Minutes are a snapshot** (`review_minutes`): the office copy as JSON at the
moment they are saved, with the chosen contents and distribution, and who sent
them when. The external copy is never stored: `composeMinutes(…, 'external')`
derives it, on the server for a guest and in the office's preview, and drops
every office-only item, change and reading, saying how many it left out. Saved
minutes give the panel "Closed since 4 Dec" its day and the closed round "Open
minutes of 20 Nov". The minutes print black on white, pins read by number,
and export as BCF 2.1, one topic per item.

**Who may do what.** Running a meeting, recording and saving minutes need write
access to the sheet (`requireWritableDocument`); reading the meeting and the
minutes needs read access. Guests have no session on this base; the external
copy is what their delivery will serve.

The meeting and its minutes sits behind the entitlement flag `review-meetings`, off until an operator targets an office (the owner's decision, 2026-12-04).

### Confirmation

* `bff/review-meetings/walk.spec.ts`: the story's set reads "2 of 7 in the set ·
  2 skipped so far · 8 on this sheet", and the walk never steps onto an
  office-only item while hiding them.
* `bff/review-meetings/service.spec.ts`: recording sets the assignee and due day
  through `updateAnnotation`, and refuses an office-only item while an outsider
  is present.
* `bff/review-meetings/minutes.spec.ts`: the external copy holds no office-only
  item or reading and counts what it left out.
* `bff/review-meetings/repository.integration.spec.ts`: one running meeting per
  sheet, one record per item and meeting, and another organization reads none
  of it.
* `rls-coverage.spec.ts` and `authz-coverage.spec.ts` cover the four tables and
  the six routes.

### Consequences

* Good: a meeting decision is an ordinary assignment; nothing downstream knows
  meetings exist.
* Good: an outsider's copy cannot carry office-only content, because it is
  derived by one function from the stored office copy.
* Bad: minutes do not follow later corrections to an item; a new set of minutes
  is the correction.
* Bad: hiding depends on who is marked present. The starter's tick is the
  record of who sat in the room.
