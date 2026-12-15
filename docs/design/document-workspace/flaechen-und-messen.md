# Flächen und Messen

Part of [the document workspace](../document-workspace.md), decided with
ADR-0218 on 2026-12-10. Flächen are the plan's rooms, read once per Fassung:
each answers on the plan when the pointer rests on it, and „Alle Räume“ lists
them with their areas. Messen is a ruler that is always on the plan. Counting
is a question to the agent.

## Flächen

### Job

Say how large each room is, see where the plan's own stamps disagree with what
is drawn, fix a room the reader got wrong, and hand the list on as a
spreadsheet.

### Evidence

- The room stamps are already printed on the plan. What a person cannot see on
  it is which stamp is wrong, the sum, and a list to pass on.
- A click on a room, read with its walls, was right for about 56 of 58 rooms by
  eye. Page-wide reading has not been measured, and a room under the pointer
  needs the page's rooms read when it opens.
- Lacknergasse measures at 1:101.3 under a printed 1:100, so confirming 1:100
  would put every area 2.6 % off.
- `drawing_calibration_set` fired once in 90 days: people do not confirm a
  scale unasked.
- Nothing is stored today, rooms cannot be corrected, and a kept room is a
  frozen polygon hint (`bff/drawing-tape/kept-rooms.ts`).

### What stays

**On rest.** Resting the pointer on a read room draws its outline in neutral
ink and says its name and area („1.05 Zimmer · 13,10 m²“). On touch a tap does
it. No room is drawn otherwise, and no tool needs choosing.

**The card.** A click on a room opens its card and shows its corners:

> **9,79 m²**
> 1.06 Küche
> Stempel 9,62 m² · weicht ab
> nach der Wandänderung nicht nachgeführt
> Wie gemessen · Alle Räume

- The area leads, larger and semibold; the name stands under it. A room
  without an area leads with its name. Card, facts and words keep one 12 px
  rhythm, measured from the text (or a press's fill), on a 44 px touch target
  too.
- „Wie gemessen“ (a disclosure) and „Alle Räume“ (the way to the table) are
  words with an icon, their text on the card's edge. „Wie gemessen“ ends in a
  chevron that turns while it is open, and its lines open under it, 12 px
  under its words, so the evidence stands next to what showed it.

- A room deviates when its stamp differs from the measured area beyond print
  rounding. „weicht ab“ is ink, not ochre: ochre says „Sie sind dran“. It is
  set at 600, the weight of a state, so a stamp 13 % off outweighs the stamp's
  own value beside it. While
  „Maßstab prüfen“ names the scale the stamps fit, a card leaves „weicht ab“
  off only where that scale explains the stamp: the room's area, measured at an
  estimated scale and carried to the fitted one, measured·(fitted/printed)²,
  agrees with the stamp within the stamp's own rounding. Where an
  Änderung of this Fassung touches the room's walls, the card says why.
- A room without an area says so („Wände schließen nicht“).

**The table.** „Alle Räume“ on a card, or the row „Räume“ in Details, opens the
table of the Fassung; from a card it opens at that room's row, scrolled into view
and holding the focus once the table has loaded. Moving the focus elsewhere, or
closing Details, before then gives that landing up:

> **Räume** · Index C
> 1.01 Vorraum 6,48 m²
> 1.05 Zimmer 13,10 m²
> 1.06 Küche 9,79 m² · Stempel 9,62 m² · weicht ab
> … **Summe 103,10 m²** · Als Excel · Wie gemessen

- A click on a row shows that room on the plan with its corners.
- Balconies, loggias and terraces form „Außenflächen“, outside the sum.
- Rooms without an area are listed and left out of the sum, which says so:
  „+ 1 Raum ohne Fläche“. Rooms on a page whose scale changed since the read
  are left out too, and count in neither the sum nor „ohne Fläche“ until the
  page is read again.
- The Summe names how many rooms it adds whenever it adds fewer than the rooms
  inside, for either reason: „Summe aus 12 Räumen“, in Details „17 Räume ·
  103,10 m² aus 12 Räumen“, and „Summe, Räume: 12“ in „Als Excel“. A balcony is
  no room left out: beside Außenflächen alone the sum stays „Summe“.
- Where no room has an area there is no Summe at all, in the view or in „Als
  Excel“: Details and the table both say „15 Räume ohne Fläche“, never
  „≈ 0,00 m²“, and Außenflächen show a sum only once one of them has an area.
  Where every page read is one whose scale changed, Details names only how many
  rooms there are.
- The count and the Summe cover every page of the Fassung read, not only the
  pages listed; the list answers them, and a correction or its undo reloads the
  page, so they follow at once.
- Details hold one „Räume“ section. Before any room is read it holds only
  „Raum messen“; once rooms are read, the count and the Summe with „Alle Räume“,
  and „Raum messen“ beside it where Messen is offered.
- Areas show „≈“ only when the scale they were measured at is in doubt; an
  area measured at a confirmed scale never does, and a Summe only when an area
  it adds does.

**Corners.** The card shows the room's corner handles, the only handles on the
plan. Dragging a corner corrects it: the area
updates while dragging, beside the corner („≈ 12,03 m²“), and the room shows
one area at a time: on a wide page the card steps aside while a corner moves;
in a narrow pane, where the card is a sheet at the foot, its area follows the
corner, muted and with „≈“, the same words as beside the corner. Once the
corner drops, the card shows the moved area until the saved one replaces it.
Corners snap to wall faces within 12 px, and
„Rückgängig“ undoes it: a press with its icon beside „Von Ihnen korrigiert“,
since it changes the room. A correction is the document's, made by any writer,
seen by everyone, and stored with who made it. Under a coarse pointer (a
tablet, whatever the press arrives as) the handles are 44 px and a loupe shows
while a corner is dragged: a 96 px circle above the finger, the plan around the
corner at twice its size with a crosshair on the corner, drawn from the page's
own picture (its sharp part where that covers the corner), so it needs no
second render. The area stands above the loupe, where the finger does not
cover it. The loupe fades in, and not under reduced motion.

**Wie gemessen.** One click opens, under its trigger, the evidence behind the
numbers: the outline, the scale and its evidence („Maßstab 1:100 · passt zu 7 von 7
Raumstempeln“), each room's interval („13,06 bis 13,14 m²“), the judgements
made on the outline as text („mit Nische gerechnet; ohne 12,64 m²“), and who
corrected what. While the room's scale is in doubt it ends with
„Maßstab prüfen“, where Messen is offered: it takes Messen in hand and opens the
plan's own scale, as the plan's line does. Where the stamps hold the printed
scale, neither the plan nor the card asks.

**The scale.** When the scale is in doubt, the plan says it once, as its one
line: „Maßstab prüfen“. Opening it says the doubt and offers what helps:

| Doubt | What „Maßstab prüfen“ says |
|---|---|
| The stamps fit another ratio | „Plankopf 1:100 · Raumstempel passen zu 1:101,3“ [1:101,3 übernehmen] [An einer Strecke festlegen]; „übernehmen“ only when a printed dimension agrees with the ratio |
| No scale found | „Kein Maßstab gefunden · Flächen ohne Wert“ [An einer Strecke festlegen] |
| Two views at different scales | one line per view |

The scale is not in doubt when a person confirmed it, or when the printed scale
holds against the stamps. Only the rooms measured at an estimated scale are
weighed: one confirmed room does not vouch for the others on its page, and a
page whose scale changed since the read gives no evidence until it is read again. Then there is no line and no „≈“, and „Wie gemessen“
names the basis („Maßstab 1:100 aus dem Plankopf · passt zu 7 von 7
Raumstempeln“).

The stamp evidence: for each room with a printed area `Ap` and a measured area
`Am` at the hinted scale `s`, the implied scale is `s·√(Ap/Am)`. The line
names a ratio only when at least three stamps put it more than 0.5 % from the
hint, and the residuals follow the area (a scale error) rather than the
perimeter (an outline error). Confirming writes a person's calibration through
`drawing-calibration-set` (ADR-0183), from the longest printed dimension that
agrees with the ratio: its span on the page and its printed length. Where no
dimension agrees, the stamps alone are evidence but no calibration, and only
„An einer Strecke festlegen“ is offered.

**The scale carries.** A confirmed scale carries to the next Fassung while the
printed scale is the same and the calibration's reference span measures the
same on the new page (within 0.5 %). A sheet redrawn from 1:100 to 1:200 keeps
the building's dimensions but fails this, so its scale is read again. „Wie gemessen“ says „bestätigt in Index B,
Bezugsmaße unverändert“. This amends ADR-0183's „no carry“.

**Reading.** Rooms are read when the page of a drawing opens (its read content
includes a drawing, or, while no reading has named what it holds, its name or
tag says it is a plan), the
first time anyone opens it, and a new Fassung of a document with rooms is read
on arrival. A PDF whose reading found no drawing is never read for rooms: the
view does not ask, and the BFF refuses with `not-a-drawing`. A page is read only
once the viewer reports it in view, and the viewer reports once its pages have
their size: a link's page is read first, and a plan opened after another one
reads none of the other's pages. A link to a mark reads the page in view then,
which is page 1 when the pages are sized before the marks arrive. A page whose
reading failed while the engine was away is read again at its `retryAt`, 1, 5
and then 30 minutes after each failure: while it stays in view the view reads it
then (each time the server still refuses at that time, it waits twice as long),
and otherwise when it next comes into view after that time; once its scale
changed since, `retryAt` is already past. „Erneut lesen“ beside the failure in
Details, there also for a failed page that still shows the rooms of an earlier
scale, reads it at once (`trigger: retry`), before its `retryAt` and after the
waits ran out, and starts the waits over; an agent's `retry` counts as `agent`
and waits. A page whose scale is
set while it is read is read again once that read ends. On an older Fassung no
room of the current one is drawn, counted or corrected. Until they are
read, resting on a room says nothing; „Räume“ in Details offers only „Raum messen“. Rooms
are stored per Fassung and
page. On a new Fassung, each corner correction applies again where the
room's bounding walls are unchanged (within 2 cm at scale); where they changed,
the row says „Wände geändert · Korrektur aus Index B nicht übernommen“
[Übernehmen]. Where the plan renumbered a room, the plan wins.

**The engine**, one read per page and Fassung, as a job:

1. the linework, with walls from `sheet_walls` (whole page up to 40,000
   segments, tiled windows of 60 m overlapping by 10 m above that);
2. candidates from the wall cells (`wall_rooms`) and from the weights
   (`room_levels`);
3. labels and area stamps from the reading (`sheet_reading`);
4. the label rule: an outline holding exactly one label is that label's room;
5. the referee: where the two methods give one label outlines with IoU below
   0.9, the decision model picks one in a single call per page (slot
   `rooms:referee`, ADR-0064). It picks between outlines and never supplies a
   number;
6. the judgements on the chosen outline (annexes, piers, wide openings,
   niches, shafts), each with the area had it gone the other way;
7. the measure and the store.

Still needed, each measured on the eval set before and after: page-wide annex
assignment, a stair hall with no line to the corridor, partitions shorter than
they are thick, leaks through doors on Lacknergasse, tiling, and the wall
fingerprint for the carry.

**Export.** „Als Excel“ in the table builds an `.xlsx` in the BFF with
exceljs: Geschoß · Seite · Nr. · Raum · Fläche (m²) · Von · Bis · Stempel (m²) · Maßstab ·
Grundlage · Fassung, with real numbers in each cell and a sum row. These
columns are its own; the BIM schedule (`bff/bim/schedule.ts`) exports a model's
spaces with other columns.

**The agent** reads the stored rooms, never its own copy: `drawing_measure`'s
`rooms_detected` reads `document-rooms-list`, corrections included. It states
an area with its basis („13,10 m², Maßstab bestätigt; mit Nische gerechnet“),
gives no number on an uncalibrated page, and never corrects a room. A frame
over a room hands its facts to the question.

**Data**, each table under `secure_table`, every read ANDing
`documentVisibleTo(reader)`:

| Table | Holds |
|---|---|
| `document_room_pages` | per Fassung and page: the state (`reading`, `read`, `failed`, `scan`, `too_dense`, `not_a_plan`), the method, the scales with their evidence, the time |
| `document_rooms` | per Fassung and page: number, name, use, outline, the area cache keyed by the active calibrations, printed area, judgements, state, revision |
| `document_room_corrections` | an outline correction: the room, the new outline, its premise (label seen, wall fingerprint), author, `carried_from`, the carry's outcome, `reverted_at` |

**Operations:** `document-rooms-list`, `document-rooms-read` (idempotent per
Fassung and page), `document-room-update` (the outline, with
`expectedRevision`), `document-room-correction-revert`,
`document-rooms-export`; `drawing-calibration-set` as it is.
`document-rooms-keep` retires with its entry in
`bff/agent-api/exposure.config.ts`.

**Events:** `document_rooms_read` (outcome, rooms, unclosed, disputed, referee
calls, scale state, ms, trigger), `document_room_opened` (from: plan, table,
details), `document_room_corrected` (seconds since read, rooms on the page), `drawing_calibration_set` gains its evidence,
`report_exported` gains kind `room_list`.

### What is cut

- The Räume tab, the Flächen line in a column, and an outline drawn on every
  room.
- The niche toggle: the judgement is said in „Wie gemessen“, and a corner fixes
  it.
- A scale line, and „≈“, when the scale is not in doubt; the scale line at the
  head of the table.
- Split, merge, add („Raum hier“), exclude, rename, group, the „Verlauf“ list,
  the „Belag“ column and the project-wide export.

### What brings a cut back

| Cut | Signal that brings it back |
|---|---|
| Split, merge, add, exclude | more than 2 % of rooms on the eval's real plans are wrong in a way no corner fixes |
| The niche toggle | more than 5 % of corrected rooms have a corner moved only to cut out a niche |
| Rename | more than 5 % of rooms read on real plans have no name |
| The project export | at least 10 room exports a month by people who export more than one plan of a project in a week |
| A scale line when not in doubt | an area found wrong after the scale was carried or estimated, more than once a quarter |

### Edge cases

| Case | What happens |
|---|---|
| A page over the tiled budget (the Schulbau, about 500k segments) | „Seite zu dicht, um alle Räume zu lesen“ |
| No scale at all | outlines at an assumed 1:100, no areas, „Maßstab prüfen“ |
| A room crossing two calibrated regions | no area: „Raum liegt in zwei Maßstabsbereichen“ |
| A detail repeats a room | the larger view's room counts; the detail's row is out of the sum |
| A Flächenaufstellung printed on the sheet | not read as rooms; used as scale evidence |
| Two stamps in one outline | the row says „Zwei Raumstempel“ |
| An open kitchen | rooms merged, or the room ends at a judgement („endet an einer Öffnung von 2,40 m“) |
| The decision model unreachable | outlines and stamp names only; the card says why names are missing |
| A calibration withdrawn | areas follow the printed scale again, with „≈“ and „Maßstab prüfen“ when it is in doubt |
| Two people move one room's corner | the second write is refused and the row reloads |
| A guest | no Flächen |
| The pointer rests on a room while the page is still being read | nothing shows; the room answers once it is read |

### Proof of Flächen

The eval comes first, on the dev plans and the ground-truth set:

| Plan | Tests | Truth |
|---|---|---|
| Lindengasse EG Index C (`1ff98258`) | 7 rooms, printed areas, 1:100 | the generator's room boxes (`tests/fixtures/plan_checks/generate_fixture.py`, which PR #2426 moves) |
| Horben 7 basement (`fde360e2`) | 1:50, a printed area | by hand, once, in the correction UI |
| Lacknergasse, 3 pages (`b6626f46`) | numbers with a legend, no areas, a scale bar, 1:101.3 | by hand |
| Schulbau (`b231ea72`) | density, about 500k segments | by hand on two crops, plus time |
| The scan (`76deb675`) | refuses cleanly | — |
| The 17-sheet ground-truth set of [`drawing-measurement-build-spec.md`](../../roadmap/drawing-measurement-build-spec.md) | regression | drawn at known sizes |

A room is right when its outline has IoU ≥ 0.95 with the truth, the true area
lies in its interval, and its number and name are right.

| Measure | Bar | Today |
|---|---|---|
| Rooms right without a correction, real plans | ≥ 95 % | not measured page-wide; the click about 56 of 58 by eye |
| Non-rooms in a sum | 0 per page | not measured |
| Actions to fix a wrong room | ≤ 2 corner moves | no correction exists |
| Interval holds the true area (Lindengasse) | 7 of 7, at two decimals once confirmed | one decimal |
| Corrections applied again on an unchanged re-export | ≥ 95 %; 0 where walls changed | not possible |
| Time to outlines after the page opens, ≤ 40k segments | p95 ≤ 5 s; names ≤ 30 s | about 2–3 s per 10k lines for walls |
| Scale evidence on Lacknergasse | names 1:101.3, not 1:100 | not shown |
| Ground-truth set | every room inside its interval | holds |
| Rooms met on the plan: room cards opened from the plan / all room opens (`document_room_opened{from}`) | at least half after 60 days; below, the rest trigger is checked, and „Räume“ in Details stays the second way in | none |

The cheap baseline: today's `rooms_detected` run read-only on the five plans
and labelled, before the build.

## Messen

### Job

Check a distance or an area on the plan in a few seconds, and know how many of
something there are.

### Evidence

- 0 clicks on a drawing tool in the preview in 90 days: each tool button sends
  the person to the Prüfansicht first.
- Nobody keeps measurements: closed measurements sit unread among the
  Anmerkungen, and 1 scale was confirmed in 90 days.
- Counting works when asked. On pc04 (`126e513a`, EG_Elektro.pdf), one
  `document-measure` call with the legend's socket as the example found 14
  sockets, the expected answer, with the legend sample left out and no unsure
  hit. Through the chat, the golden run said „14 Steckdosen“ in 27.4 s and did
  not say what a count may miss.

### What stays

**The ruler.** Messen is one of the two words on the plan, always there on a
desktop and a tablet, and it works the moment a file opens, with no mode and no
calibration first. Each click adds a point to one line, and the live value is
its whole length, the leg to the pointer included; from two legs on, each leg
shows its own length. Enter or a double click (on a tablet „Fertig“) ends it as
a length, measured by the engine as a distance or, past two points, a path. A
click back on the first point (on a tablet „Fläche schließen“) closes it into
an area: while the pointer rests there the value is already the area. A mouse
press dragged more than 6 px draws a rectangle from the press to the pointer,
its corners snapped, its area and sides live, measured as an area on release;
on touch a drag still pans. More points never make an area by themselves.
While a line is drawn its value stands just above and beside its live end, the
snap's word just under it, so neither covers a leg; a leg shorter than 56 px
shows no length. While Messen is in hand a „?“ beside it (and the key `?`)
opens „So messen Sie“: Strecke, Fläche and Rechteck, each with a small
drawing and its gesture, the keys (Strg/⌘, ⌫, Esc) on a computer, and on a
page without a scale where it measures. Backspace takes back the last point.
Points snap to wall faces. The value sits at the line, at the page's scale, and
goes when the next measurement starts or the tool is left. On a page with no
scale the line still measures, on the sheet itself in its millimetres
(„126 mm auf dem Blatt“, an area in cm²), without asking the engine; the line
over the bar says so, and „Maßstab prüfen“ still sets the scale. Only a room
needs the scale: there a click sets no point and the line says how to set one.

Only then, beside the value, „Als Anmerkung“ shows: it writes the value as text
(„Strecke 3,52 m“, „Fläche 13,10 m²“) into an ordinary Anmerkung at the
measurement's box ([the draft](anmerkungen.md#the-draft)). „≈“ before the value,
and the plan's line „Maßstab prüfen“, show only when the scale is in doubt
([the scale](#what-stays)). `document_measured` counts its use and carries no
value. A phone has no Messen.

**Counting is a question.** „Wie viele Steckdosen?“ in the chat, typed or on a
frame with „Fragen“, is a chat turn; a frame limits the count to what it holds.
The agent answers with the number, rings each place on the plan in neutral ink
without numbers, draws unsure ones dashed, and says what a count can miss:
legend samples left out, symbols drawn at another scale or rotation,
overlapping symbols. It counts with `document-measure`, which stops writing the
page's symbol sorting from a read-only operation; the kept sorting
(`sorting_store.py`) is written by a job.

| Measure | Bar | Today |
|---|---|---|
| Sure precision of a count | ≥ 99 % | pc04 14/14 |
| Recall of a count, sure plus unsure | ≥ 98 % | pc04 14/14; Lacknergasse doors not measured with the model |
| Unsure share of true places | ≤ 10 % | pc04 0 % |
| Legend samples counted | 0 | 0 on pc04 |
| First count on a page, p95 | ≤ 20 s; with kept sorting ≤ 3 s | not measured |
| The answer says what a count can miss | every count | not said |
| Plan opens with a measurement (`document_measured`) | ≥ 2 % after four weeks; below, the owner decides whether Messen moves behind a click | 0 |
| Measurements that end in „Als Anmerkung“ | reported; at 20 % a kept list comes back (below) | none |

The count sets: pc04 (14 sockets), Lacknergasse (about 30 doors, 6 WCs, 6
columns), the ground-truth doors (16).

### What is cut

Weg (a length along several points), the Maße tab and list,
`document_quantities`, the Zählen tool and click-to-count, numbered hits,
„Zählung behalten“, kept and editable geometry, labels and totals, deductions,
the quantity export and „Alle als Befund markieren“. Counts kept before stay
Anmerkungen ([M4](anmerkungen.md#the-migration)).

### What brings a cut back

| Cut | Signal that brings it back |
|---|---|
| A kept list of Maße | at least 20 % of measurements end in „Als Anmerkung“, or at least 10 count questions a month ask for a sum or a list across plans |
| Weg | at least 10 % of „Als Anmerkung“ measurements are lengths a person summed by hand in the text |
| The quantity export | at least 10 count answers a month followed by a question to export them |
| The Zählen tool | the median count question takes more than one follow-up to name the symbol |
