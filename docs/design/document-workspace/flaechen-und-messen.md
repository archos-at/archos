# Flächen und Messen

Part of [the document workspace](../document-workspace.md), proposed with
ADR-0218 on 2026-12-10. Flächen are the plan's rooms, read once per Fassung and
listed with their areas. Messen is a ruler. Counting is a question to the agent.

## Flächen

### Job

Say how large each room is, see where the plan's own stamps disagree with what
is drawn, fix a room the reader got wrong, and hand the list on as a
spreadsheet.

### Evidence

- The room stamps are already printed on the plan. What a person cannot see on
  it is which stamp is wrong, the sum, and a list to pass on.
- A click on a room, read with its walls, was right for about 56 of 58 rooms by
  eye. Page-wide reading has not been measured.
- Lacknergasse measures at 1:101.3 under a printed 1:100, so confirming 1:100
  would put every area 2.6 % off.
- `drawing_calibration_set` fired once in 90 days: people do not confirm a
  scale unasked.
- Nothing is stored today, rooms cannot be corrected, and a kept room is a
  frozen polygon hint (`bff/drawing-tape/kept-rooms.ts`).

### What stays

**The line.** One line under the Anmerkungen: „Flächen · 7 Räume · 103,10 m² ·
1 weicht ab ›“, „weicht ab“ in ochre. While reading: „Flächen werden gelesen
…“. A page that is not a floor plan (a section, an elevation, a detail, text)
and a scan have no line.

**The table.** The line opens it in the column:

> ← Übersicht · **Flächen** · Index C
> 1.01 Vorraum 6,48 m²
> 1.05 Zimmer 13,10 m²
> 1.06 Küche 9,79 m²
> Stempel 9,62 m²: nach der Wandänderung nicht nachgeführt
> … **Summe 103,10 m²** · Als Excel · Wie gemessen

- A row deviates when its stamp differs from the measured area beyond print
  rounding. The line under it says the stamp and, where an Änderung of this
  Fassung touches the room's walls, why: „nach der Wandänderung nicht
  nachgeführt“.
- Balconies, loggias and terraces form „Außenflächen“, outside the sum.
- Rooms without an area („Wände schließen nicht“) are listed and left out of
  the sum, which says so: „+ 1 Raum ohne Fläche“.
- Areas show „≈“ until the scale is confirmed (ADR-0183).

**Corners.** Selecting a row draws that room's outline on the plan with corner
handles; rooms are not drawn otherwise. Dragging a corner corrects it: the area
updates while dragging, corners snap to wall faces within 12 px, and
„Rückgängig“ undoes it. A correction is the document's, made by any writer,
seen by everyone, and stored with who made it. On a tablet the handles are 44
px and a loupe shows under the dragged corner.

**Wie gemessen.** One click shows the evidence behind the numbers: the
outline, the scale and its evidence („Maßstab 1:100 · passt zu 7 von 7
Raumstempeln“), each room's interval („13,06 bis 13,14 m²“), the judgements
made on the outline as text („mit Nische gerechnet; ohne 12,64 m²“), and who
corrected what. „Bestätigen“ for an estimated scale is here.

**The scale line**, at the head of the table, only when the scale is in doubt:

| Doubt | Line |
|---|---|
| The stamps fit another ratio | „Plankopf 1:100 · Raumstempel passen zu 1:101,3“ [1:101,3 übernehmen] [An einer Strecke festlegen] |
| No scale found | „Kein Maßstab gefunden · Flächen ohne Wert“ [An einer Strecke festlegen] |
| Two views at different scales | one line per view |

The stamp evidence: for each room with a printed area `Ap` and a measured area
`Am` at the hinted scale `s`, the implied scale is `s·√(Ap/Am)`. The line
names a ratio only when at least three stamps put it more than 0.5 % from the
hint, and the residuals follow the area (a scale error) rather than the
perimeter (an outline error). Confirming writes a person's calibration through
`drawing-calibration-set` (ADR-0183), from the longest agreeing dimension.

**The scale carries.** A confirmed scale carries to the next Fassung while its
reference dimensions are unchanged. „Wie gemessen“ says „bestätigt in Index B,
Bezugsmaße unverändert“. This amends ADR-0183's „no carry“.

**Reading.** A page is read the first time anyone opens it, and a new Fassung
of a document with rooms is read on arrival. Rooms are stored per Fassung and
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

**Export.** „Als Excel“ builds an `.xlsx` in the BFF with exceljs: Geschoß ·
Seite · Nr. · Raum · Fläche (m²) · Von · Bis · Stempel (m²) · Maßstab ·
Grundlage · Fassung, with real numbers in each cell and a sum row. The columns
match the BIM schedule's (`bff/bim/schedule.ts`).

**The agent** reads the stored rooms, never its own copy: `drawing_measure`'s
`rooms_detected` reads `document-rooms-list`, corrections included. It states
an area with its basis („13,10 m², Maßstab bestätigt; mit Nische gerechnet“),
gives no number on an uncalibrated page, and never corrects a room. A lasso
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
calls, scale state, ms, trigger), `document_room_corrected` (seconds since
read, rooms on the page), `drawing_calibration_set` gains its evidence,
`report_exported` gains kind `room_list`.

### What is cut

- The Räume tab, and an outline drawn on every room.
- The niche toggle: the judgement is said in „Wie gemessen“, and a corner fixes
  it.
- A scale line when the scale is not in doubt.
- Split, merge, add („Raum hier“), exclude, rename, group, the „Verlauf“ list,
  the „Belag“ column and the project-wide export.
- Selecting a room on the plan outside the table.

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
| No scale at all | outlines at an assumed 1:100, no areas, the scale line |
| A room crossing two calibrated regions | no area: „Raum liegt in zwei Maßstabsbereichen“ |
| A detail repeats a room | the larger view's room counts; the detail's row is out of the sum |
| A Flächenaufstellung printed on the sheet | not read as rooms; used as scale evidence |
| Two stamps in one outline | the row says „Zwei Raumstempel“ |
| An open kitchen | rooms merged, or the room ends at a judgement („endet an einer Öffnung von 2,40 m“) |
| The decision model unreachable | outlines and stamp names only; the line says why names are missing |
| A calibration withdrawn | areas go back to „≈“ or none |
| Two people move one room's corner | the second write is refused and the row reloads |
| A guest | no Flächen |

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
| Time to outlines, ≤ 40k segments | p95 ≤ 5 s; names ≤ 30 s | about 2–3 s per 10k lines for walls |
| Scale evidence on Lacknergasse | names 1:101.3, not 1:100 | not shown |
| Ground-truth set | every room inside its interval | holds |

The cheap baseline: today's `rooms_detected` run read-only on the five plans
and labelled, before the build.

## Messen

### Job

Check a distance or an area on the plan in a few seconds, and know how many of
something there are.

### Evidence

- Nobody keeps measurements: closed measurements sit unread among the
  Anmerkungen, and 1 scale was confirmed in 90 days.
- Counting works when asked. On pc04 (`126e513a`, EG_Elektro.pdf), one
  `document-measure` call with the legend's socket as the example found 14
  sockets, the expected answer, with the legend sample left out and no unsure
  hit. Through the chat, the golden run said „14 Steckdosen“ in 27.4 s and did
  not say what a count may miss.

### What stays

**The ruler.** Messen (M) measures by clicks: two points for a length, more
for an area, Enter or a double click to end, Escape to take back the last
point. Points snap to wall faces. The value shows at the page's scale with „≈“
until the scale is confirmed. Nothing is stored: the measurement goes when the
next one starts or the tool is left. Its bar offers „Anmerkung“, which sets a
cloud at its box with the value in the text. `document_measured` counts its
use and carries no value. A phone has no Messen.

**Counting is a question.** „Wie viele Steckdosen?“ in the composer, with or
without a lasso, is a chat turn. The agent answers with the number, draws the
hits on the plan without numbers (unsure ones dashed), and says what a count
can miss: legend samples left out, symbols drawn at another scale or rotation,
overlapping symbols. It counts with `document-measure`, which stops writing the
page's symbol sorting from a read-only operation; the kept sorting
(`sorting_store.py`) is written by a job.

| Count measure | Bar | Today |
|---|---|---|
| Sure precision | ≥ 99 % | pc04 14/14 |
| Recall, sure plus unsure | ≥ 98 % | pc04 14/14; Lacknergasse doors not measured with the model |
| Unsure share of true places | ≤ 10 % | pc04 0 % |
| Legend samples counted | 0 | 0 on pc04 |
| First count on a page, p95 | ≤ 20 s; with kept sorting ≤ 3 s | not measured |
| The answer says what a count can miss | every count | not said |

The eval sets: pc04 (14 sockets), Lacknergasse (about 30 doors, 6 WCs, 6
columns), the ground-truth doors (16).

### What is cut

The Maße tab and list, `document_quantities`, the Zählen tool and
click-to-count, numbered hits, „Zählung behalten“, kept and editable
geometry, labels and totals, deductions, the quantity export and „Alle als
Befund markieren“. Counts kept before stay Anmerkungen
([M4](anmerkungen.md#the-migration)).

### What brings a cut back

| Cut | Signal that brings it back |
|---|---|
| A kept list of Maße | at least 20 % of measurements end in „Anmerkung“, or at least 10 count questions a month ask for a sum or a list across plans |
| The quantity export | at least 10 count answers a month followed by a question to export them |
| The Zählen tool | the median count question takes more than one follow-up to name the symbol |
