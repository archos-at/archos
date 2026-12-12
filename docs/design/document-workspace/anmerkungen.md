# Anmerkungen

Part of [the document workspace](../document-workspace.md), decided with
ADR-0218 on 2026-12-10. An Anmerkung is the one thing on a plan that someone
has to settle: a place, a text, the person it is with, a number, erledigt, and
its thread.

## Job

Send a correction or a question about a place to the person who must act on
it, see whose move it is, and see it settled, across Fassungen.

## Evidence

- People set 2 Anmerkungen in 90 days; one of the four offices set any. Every
  field in the draft is a hurdle before the first one.
- 0 `annotation_carried` in 90 days: nobody carried an Anmerkung to a new
  Fassung by hand.
- 97 agent hints, 0 dismissed: the list was filled with what nobody asked for.
- 0 exports of Anmerkungen (`report_exported`, kind `annotations`).
- The thread, its handshake and the round work as built (ADR-0210, ADR-0213),
  and `agent-thread-replies` is on for every office in Production, confirmed
  2026-12-10.

## What stays

### The draft

Anmerkung is one of the two words on the plan, at every width and on a phone.
With it, a click sets a pin and a drag frames a region. Until the draft is
set, its pin is the pin's own shape in the author's ink, hollow, with no number
and no „+“, which read as „add another“. The same draft opens
from „Anmerkung“ on a frame, „Als Anmerkung“ on a finished measurement or an
answer, and „Anmerkung“ on a change card. The draft is one text field:

> Sockelleiste fehlt, @Anna bitte ergänzen
> Sie → Anna Berger · einarbeiten · **[Setzen]**

- The first @ names the holder, and the line under the field says so before
  setting. With no @, the raiser holds it, and the line names them once,
  „Sie · einarbeiten“, never „Sie → Sie“.
- Later @mentions in the text are told, as mentions are today.
- The draft sends the `versionId` of the Fassung on screen. The server stores
  the Anmerkung on that Fassung, and when a newer one is current, carries it at
  once (this fixes a pin set on Index B after C arrived landing nowhere).
- The kind is stored as `defect` and never shown. Existing `hint` and
  `question` rows keep theirs, and BCF export keeps mapping it. The card, its
  row and its pin say „Anmerkung“, the word of the tool, whatever is stored.
- The draft card has one ✕, in its top right corner, on the plan and in the
  sheet of a narrow view alike; it drops the draft, and the text keeps clear
  of it.
- „Als Anmerkung“ on an answer prefills the answer's point and its sources
  ([asking](frame-and-ask.md#asking)); on a measurement, its value as text
  („Strecke 3,52 m“, [Messen](flaechen-und-messen.md#messen)).
- It gets the next number and is visible to everyone who may open the
  document. There are no private Anmerkungen.
- A carried Anmerkung keeps its number on the newer Fassung where that number
  is free, so „Nr. 7“ in the minutes still names it there. Once the link is
  made, by hand or by the choice at upload, the newer Fassung numbers above the
  older one's highest number, so an Anmerkung set there afterwards never takes a
  number the older one gave by then. A number can still be taken on both: by an
  Anmerkung set on the newer Fassung before the link, or by one set on the older
  Fassung after it. The carried one then takes the next number above both
  Fassungen, and every other carried one keeps its own.
- Deleting an Anmerkung (its author may, while nobody has answered and it was
  never carried) leaves a gap in the numbers. Only the highest number can come
  back: the next new Anmerkung takes it, unless the floor already holds it.

### The list

The list is the row „Anmerkungen 4“ in Details, shown once the document has
one, with the Protokoll export at its head (also in ⋯). The list and every
count of open Anmerkungen (the file list, Details, Offene Punkte, the inbox row,
the agent) leave out measurements and the `change` rows a comparison writes
until the contract: those belong to the change list.

The list holds:

1. those the reader holds, each with „bei Ihnen“ in ochre;
2. the rest, each with its holder („@Anna“);
3. erledigt, folded at the end („Erledigt (12)“).

Each row shows the pin's number, the text and that one line. A carried row adds
the verdict line from the comparison („✓ Index C: sieht erledigt aus“). On the
plan a pin at rest is white with its number in ink, a 2 px ring in the holder's
ink, a 1 px paper halo outside it and a small shadow, so it stands off any
linework; open, it fills with that ink and its number turns white. It stands
up right of its point, its tip on it, unless that covers the plan's own text
(a room stamp, a dimension), a change's label or fold, an answer's letter, or
another pin or its point: then it stands round at the nearest free spot a short
leader away, a dot in its ink on the point, and keeps that spot while it stays
free; with none free near, it stays on its point. While an answer's places show
or a change is open, every pin but the open one steps back to 40 %. The view
folds a pin to a dot only for the list's open group; the old Prüfansicht's
changes lens, which also dots every pin no change touched, has no switch in the
view and does not apply there. Resting on a pin says its
text and holder („Eingebracht von Ihnen · bei Anna Berger“), inside the panel
that holds the plan. A pin that waits on the reader fills ochre inside that ink:
ochre says „Sie sind dran“ ([Colour is a verdict](../document-workspace.md)).
An agent's proposal that waits on the reader stays dashed with the pressed grey,
not ochre: ochre says a person handed the mark to you, and the agent's unasked
proposals leave the plan ([The agent speaks when asked](../document-workspace.md)),
so they never carry a verdict colour while they are still drawn.
An erledigt pin is drawn only while its folded group is open. Once „Setzen“
sets a mark from the sheet of a narrow view, the focus goes to its new pin.

### The thread and the handshake

A click on a pin or a row opens its thread as a card, at the side when the view
is wide and from the bottom when narrow. A link from the bell, push or the inbox
opens the view at the pin with its thread open. Replies, photos in
replies (ADR-0213), @mentions and @{productName} (ADR-0106) stay as built.
People can be mentioned only behind `collaboration`: without it the draft reads
„Worum es geht“ with no „@ für Personen“ (the list of Anmerkungen says so as
`canMention`). „@“ then offers the open Prüfrunde's people as the holder of a
new mark, and no one else; with neither `collaboration` nor an open round it
offers no one. The person chosen is told as holder, as before
(`annotation.assigned_to_you` is operational); only a mention tells no one. The handshake stays as ADR-0210 built it: the holder marks it „Eingearbeitet“, the
drafter's word, and the raiser presses „Bestätigen“ or „Zurückgeben“.
„Erledigt“ is a person's resolve and nothing else.

A reply that starts with an @ hands the Anmerkung to that person, and the
composer says „geht an Tom Fischer“ before sending. This replaces the „Bei“
picker. Until that reply is built, an open card hands it on through one press,
„Weitergeben“, and names the holder once, in the line under its number;
„Weitergeben“ also lists the holder with an ✕ that takes it from them. The
reply field asks the agent by its @ word, „@{productName}“, read as a choice: a „+“
before it while the agent is out of the reply, a tick on the picked grey while it is in. The card no longer
sets a Frist: one already set, or set in a Jour fixe's record or the pin menu
of the Prüfansicht, shows as its date and can be cleared. „Nur Büro“ shows only
while the round has guests, as a press with its chevron for whoever can change
it; a reader who cannot change it does not see it while the item is
office-only.

### Carrying on

When a newer Fassung arrives, every open Anmerkung of the older one moves to
it, by itself, with „Rückgängig“ on the row
([Änderungen, the carry](aenderungen.md#the-verdict-and-the-carry)):

- the pin moves only where the comparison is sure of the place; otherwise it
  keeps its share of the page and the row says „Ort nicht nachgeprüft“;
- the comparison's verdict shows only as „sieht erledigt aus“; a person presses
  erledigt;
- a delegated Anmerkung is not carried until the agent hands it back
  (`annotation-carry.ts`, as today);
- no holder changes on a verdict;
- a carry can always be undone, and undo never deletes: „Rückgängig“ sets the
  carried copy to `dismissed`, closed by the person who pressed it, with its
  thread and photos, and reopens the source; an answer on the newer Fassung
  does not stop it.

### What the agent may do

The agent sets an Anmerkung only when a person asks it to („setz eine Korrektur
für Anna“). With `agent-direct-edits` on, it sets it open, as the asker
(`accepted_by`), and says so in the chat. With it off, it tells the person what
to set. It never closes one, and it never sets one unasked.

## What is cut

- **In the draft:** Art (the kind), Titel, Frist and its reminders
  (`bff/annotations/due-reminders.ts`), the „Bei“ picker, „Nur für Sie“, the
  photo in the draft. Due dates already set stay stored.
- **Private Anmerkungen**: an Anmerkung is visible to everyone who may open the
  document; a question stays private in its chat until „Als Anmerkung“.
- **Proposals:** the agent's proposals on the plan, the „Von {productName}
  vorgeschlagen“ group, „Übernehmen“ and „Verwerfen“. Undecided proposals
  already stored stay stored, leave the list and stop counting in the open
  chip; that is reversible.
- **Carrying by hand:** „Gilt weiter“, and „Eingearbeitet“ as a model's verdict.
- **From the earlier design, never built:** `visibility`; `about` links to rooms, quantities and changes; a forwards
  table; marked-PDF and Excel export; one „Verwerfen“ with a reason and the
  precision rule; `annotation_triaged`; draggable pins.

## What brings a cut back

| Cut | Signal that brings it back |
|---|---|
| The kind in the UI | an office round-trips BCF at least once a month, or at least 20 % of Anmerkungen start with a kind word („Rückfrage:“, „Mangel:“) |
| Frist and its reminders | at least 10 % of Anmerkungen carry a date or a weekday in their text, or an office asks for deadlines on Anmerkungen |
| The „Bei“ picker | at least 10 % of hand-overs are retyped within a minute (an @ reply followed by another @ reply) |
| The photo in the draft | at least 10 % of Anmerkungen set on a tablet get a photo reply from their raiser within 5 minutes |
| Proposals | the rule of the overview: a measured precision of at least 90 %, and people asking for the same check by hand |
| Another export format | at least 10 Protokoll exports a month across offices |

## The migration

Today every measurement, kept count, kept room, change and proposal is a row
of `document_annotations`. After the switch only issues are.

**Principle.** A row someone discussed stays where it is, with its id, number
and thread, so no conversation and no link is lost. Discussed means:

```sql
-- M0: "discussed"
CREATE TEMP VIEW discussed AS
SELECT a.id FROM document_annotations a
WHERE EXISTS (SELECT 1 FROM document_annotation_replies r WHERE r.annotation_id = a.id)
   OR EXISTS (SELECT 1 FROM annotation_photos p WHERE p.annotation_id = a.id)
   OR EXISTS (SELECT 1 FROM mark_site_photos s WHERE s.annotation_id = a.id)
   OR EXISTS (SELECT 1 FROM review_meeting_records m WHERE m.annotation_id = a.id)
   OR EXISTS (SELECT 1 FROM document_annotations c WHERE c.carried_from_id = a.id)
   OR a.carried_from_id IS NOT NULL
   OR a.assignee_user_id IS NOT NULL OR a.due_on IS NOT NULL
   OR a.mentions <> '[]'::jsonb OR a.delegated_by IS NOT NULL
   OR a.shared_with NOT IN ('{}'::text[], '{*}'::text[]);
```

| Group | Selected by | Becomes | Lost |
|---|---|---|---|
| M1 change, untouched | `kind = 'change'`, not discussed | a `revision_changes` row with `from_annotation_id` (the engine's row at its place when that is the change it was written from, else a copy at 400 plus its place), then deleted at contract | its seen notes (`annotation_notes`), since „Gesehen“ is cut |
| M1 change, discussed | `kind = 'change'`, discussed | stays an Anmerkung of kind `defect`, the change's words as its first line; its change is also copied, with `from_annotation_id` | nothing |
| M1 change, discussed, unplaced | `kind = 'change'`, discussed, and no comparison row to copy it to | stays a `change` row as it is, counted as `changes_left_discussed`; the contract decides it | nothing yet |
| M2 measurement or kept room, open | `shape IN ('line','path','polygon')`, status open | stays an Anmerkung. Release N adds its value to its text („Strecke 3,52 m“, „1.05 Zimmer: 13,10 m²“) and keeps its shape, points and reading; the contract makes it shape `region` at its bounding box, grown to at least 1 % of the page in each direction (a horizontal or vertical line has none) | nothing in N; its points at the contract; Flächen reads rooms again per Fassung |
| M2 measurement, closed and discussed | the same, status closed, discussed | converted as an open one is, and stays closed with its replies | nothing in N; its points at the contract |
| M2 measurement, closed | the same, status closed, not discussed | **deleted at contract** (one-way) | closed measurements nobody reads |
| M4 kept count | none: a region hint „{label}: {count}“ | stays an Anmerkung as it is | nothing |
| M5 undecided proposal | `status = 'proposed'` | stays stored, out of the list and the chip; a proposal with a measure shape is converted as M2 is, before the contract drops `points` | nothing in N; a proposed measurement's points at the contract |

M4 stands as decided: `keepCount` (`use-sheet-screen.tsx`) stored a plain
region hint with the body „{label}: {count}“ and nothing else, so a person's
typed „Steckdosen: 12“ is the same row. Moving matches would take real issues
out of the list; leaving kept counts loses nothing.

**The migration gives no number again.** Old minutes name „Nr. 12“, which may
have been a change. Before any row is deleted, each document's highest number is
stored as its floor, and numbering takes the larger of the floor and the live
maximum (`highestAnmerkungNumber`, `bff/db/schema/document-annotations.ts`), so
no number a deleted row held comes back. Outside the migration only a deleted
Anmerkung's highest number can, as [the draft](#the-draft) says. A `change` row
written until the contract takes no Anmerkung number: it is numbered from
1,000,001 (`CHANGE_NUMBERS_FROM`), never shown, and neither the live maximum nor
a floor counts it. A number an older `change` row took below that stays spent.

**Steps under `ci/migration_contract.py`.** It blocks DROP, RENAME, type
changes and NOT NULL without a default; it does not see DELETE or CHECK
changes, so those are ordered by hand.

1. **Release N, expand:** create `revision_changes`; add the number floor;
   add `older_page` and `declared` to `revision_comparisons`. The code in N
   writes changes to `revision_changes` (the engine ships in the same release
   as this step) and stops writing measure shapes, kept counts and proposals.
   It still writes `change` rows beside them (`writeItems`,
   `bff/drawing-reviews/changes-job.ts`) until the contract. The Anmerkungen list reads `kind <> 'change' AND shape IN
   ('point','region') AND status <> 'proposed'`; until the switch the change
   list reads `revision_changes` and the `change` rows not yet copied, so no
   change disappears between releases.
2. **Release N, backfill** (idempotent): copy M1, convert M1 discussed in
   place, add M2's value to its text (shape, points and reading stay), write the floors, and set `inert_at` on inbox items of type
   `annotation.activity` `created` that point at M1 untouched rows. It skips
   rows with pending `agent_wakes` until they drain, and reports its counts per
   group to the log and to `annotations_migrated`.
3. **Release N+1, switch:** the change list reads only `revision_changes`.
4. **Release N+2, contract**, labelled `migration:contract`, with a backup taken
   that day: re-run the backfill to catch rows written by N−1 pods; decide the
   discussed change rows it left (`changes_left_discussed`); turn M2 rows into
   regions at their box (`regionOf`, `narrowing-rows.ts`); delete M1
   untouched and M2 closed rows that nobody discussed; drop `annotation_notes` and
   `annotation_bulk_notes`; drop the columns `change`, `found_in`, `found_at`,
   `points`, `reading`; narrow the CHECKs; remove `writeItems` and its
   `change` rows from `changes-job.ts`; remove `'change'` from
   `ANNOTATION_KINDS` (`item-facts.ts`) and the measure shapes from
   `measure-shapes.ts`. After this step only the backup restores them. This
   release is held until Production has run release N+1, the switch: it is not
   merged before then, so one promotion never carries the switch and the contract
   together.

**Every reader of an id that moves or goes:**

| Reader | Remedy |
|---|---|
| Share links `review=1&mark=<id>` in mail, chat and PDFs | a moved change resolves through `from_annotation_id` and opens its change card; a deleted measurement opens the plan with „Diese Messung gibt es nicht mehr“ |
| Inbox items (`anchor_id`) | `created` items of moved rows go inert; others open the plan |
| `agent_changes.annotation_id` (no FK) | undo of the agent's change refuses with the reason; the history stays |
| `agent_wakes` (cascade) | the backfill waits for pending wakes |
| Photos, site photos, meeting records, viewpoints, replies, `carried_from_id` | discussed, so the row stays |
| The meeting's BCF Guid, derived from the id | the id stays for discussed rows; minutes are a snapshot |
| MCP clients | `annotation-get` answers 410 with `movedTo` for a moved change |

## Edge cases

| Case | What happens |
|---|---|
| A pin set on Index B after C arrived | stored on B, carried to C at once with its verdict |
| A pin on page 7 when the new Fassung has 6, or on a sheet that left the set | carried without a place, listed, not drawn: „Blatt entfallen · Ort nicht nachgeprüft“ |
| The first @ names someone who cannot open the document | „Anna Berger hat keinen Zugriff auf dieses Dokument“, and the draft is not set |
| A member is removed from the project | what they held goes to the raiser, with a line in the thread |
| A guest's round closes | what they held goes to the office's reviewer, as built |
| Two people settle one Anmerkung at once | the second gets the existing conflict; the row shows the winner |
| The 501st Anmerkung on a document | refused: „Höchstens 500 Anmerkungen je Dokument“ |
| The 200th reply | the composer says to start a new Anmerkung |
| Pins within 20 px (44 px on touch) | a stack badge (`pin-stacks.ts`) |
| An image document | pins and framed regions as on a PDF page (#2424) |
| A phone | Anmerkung and its thread work; the draft is the same one field |
| An Anmerkung created over MCP without `versionId` | stored on the current Fassung, as today |
| The network drops while setting | the draft waits on the device and is sent once, with an idempotency key |

## Proof

| Measure | How | Today | Bar |
|---|---|---|---|
| First use | offices with at least one person-made Anmerkung in 30 days | 1 of 4 in 90 days | 3 of 4 within 60 days of release |
| Non-issues in the list | `annotation_created` with a measure shape or kind `change`, after the switch | not recorded | 0 |
| Carry | open Anmerkungen of a superseded Fassung on the current one 10 minutes after arrival | 0 carries in 90 days | 100 % |
| Carry undone | `annotation_carry_undone` / `annotation_carried` | none | reported; above 5 %, the place rule is checked |
| Answers set as Anmerkungen | `annotation_created{from: answer}` / region answers | none | reported, no bar |
| Volume | 200 Anmerkungen × 20 replies seeded on dev | to measure before the change | list ≤ 150 KB and ≤ 300 ms p75 on the server; first paint ≤ 1 s on an iPad |
| First-day tasks 1 and 6 | the six tasks of the overview | run before the switch | every tester without help |
