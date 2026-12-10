# Räume und Maße

Status: proposed, 2026-12-10. The decisions it needs are collected in
[`document-workspace.md`](../document-workspace.md#open-for-the-owner).

The Raum and the Maß of the document workspace (`docs/adr/0218-a-document-opens-into-a-workspace-of-four-objects-and-only-the-anmerkung-is-an-issue.md`,
`docs/design/document-workspace.md`). Written 2026-12-10 against `refactor/anmerkungen-document-workspace`
(develop plus the design doc, 5799df3d72). PR #2426 is treated as merged: Abgleich and the room schedule check
(„Mit Raumbuch abgleichen“, `room_areas.py`, `room_match.py`, `room_schedule.py`, `room_stamps.py`,
`room_words.py`) are gone. Paths are relative to the repo root; `ui/…`, `bff/…`, `i18n/…` are under
`apps/workspace/`, `drawings/…` and `tools/…` under `packages/agent/src/agent/`.

**What was done.** Code and docs read (VISION, CONTEXT, the design doc, ADR-0218, ADR-0183, ADR-0064 use 14,
the build spec, the look-region spec, headless-first, the scoped AGENTS.md files, the two mockups). One call on the
dev workspace connector, after `describe-operation` showed `document-measure` as `readOnlyHint: true`: the pc04 count
(B.7). No other dev or prod call, no test, build or geometry run.

**One caveat on that call.** `document-measure` is annotated read-only, but a count posts the page's symbol sorting
to `/api/internal/drawing-symbol-sorting` when that page and Fassung were never sorted before
(`tools/drawings/sorting_store.py:17-34`, `drawings/kept_sorting.py:108-121`). That is a cache that can be rebuilt,
and pc04's page had already been sorted by the golden run on 2026-12-10 at 12:46 UTC, so this call most likely wrote
nothing. The annotation is still wrong for a page that was never sorted. That belongs to its own small fix.

**Assumptions about Austrian practice** are marked *Assumption* and say how to check them. None of them is built on
before it is checked.

---

# A. Der Raum

## A.1 Jobs, ranked by value

| # | Job | Who, where | What they need back | Evidence |
|---|---|---|---|---|
| 1 | „Wie groß ist 1.05?“: one room's area, now | An architect on the phone with the client. A site manager on a tablet in the room | One number they can say aloud, and whether it is confirmed or estimated | One of the six first-day tasks („say how large room 1.05 is and fix its outline“, design doc, „How it is proven“). In dogfooding, the agent measured no room area on a plan without printed stamps (build spec, „The room at a point“, 2026-12-02) |
| 2 | The room list of a storey with areas, for the submission (Flächenaufstellung) or for the client | An architect at the desk before the Einreichung | Nr., name and area of each room, summed per flat and storey, in the office's format, in Excel | VISION, on what the product does today, Writing: „drafts … area schedules“. CONTEXT, **Room schedule** („Raumbuch, also Raumprogramm or Flächenaufstellung“). Build spec, „Every room of a page“: „Clicking twenty rooms one by one to fill a room list is the work the room engine was built to save“. *Assumption:* what an Austrian Flächenaufstellung holds (ÖNORM B 1800 area classes, Nutzfläche under MRG §17 and WEG 2002 §2(7)). Check: collect the Flächenaufstellung and Einreichplan of three pilot offices, and read MRG and WEG in RIS through the agent's legal corpus |
| 3 | The agent answering a question that needs areas: a minimum room size, a window share, a room programme („hat jede Wohnung ein Zimmer über 10 m²?“) | Anyone, in a thread or in the chat | The area with its interval and scale state, and the window widths. Window area only where a size is printed | The agent today has no per-room light-entry area from drawings (`docs/roadmap/agent-spatial-reasoning.md:92,478`, „per room ✗“). *Assumption:* the share comes from OIB-RL 3. Check: knowledge-search in the corpus, never from memory |
| 4 | Matching the client's room programme (Raumprogramm, target areas) | An architect during design | The drawn area beside the target | This was the room schedule check, deleted with no customer use (ADR-0218). It is served now by the export and a question to the agent, with no check feature |
| 5 | Floor finish and skirting quantities from rooms (Belag, Umfang) | An architect writing a tender | Area per finish and perimeter per room | Stamps can print the finish (build spec, the `rooms` operation: „floor finish where printed“). *Assumption:* offices take these from room lists. Check: the pilots' LV preparation |
| 6 | Area for a cost estimate (€/m²) | A project lead, early | Nutzfläche per storey | *Assumption:* cost per m² uses NF or BGF (ÖNORM B 1801-1). BGF includes the walls and is not a sum of rooms, so it is under „Not built“ |

Every job needs the same three things: rooms that are right without work, a fix that takes two actions or fewer
when one is wrong, and a number the office would print.

## A.2 Today

### Three ways to get a room, with three answers

| Path | Engine | Code | What it gives |
|---|---|---|---|
| A click with the Raum tool (key A) | Walls first (`walled_outline`), line weights only when no walls close | `drawings/sheet_room.py:206-218` | Outline, area, perimeter, the stamp, and judgements: annexes, piers left out, wide openings |
| Every room of a page, read on every open and every page change | Line weights only, plus the decision model's reading of labels | `drawings/sheet_rooms.py:250-268`, started from `ui/…/review/sheet/use-sheet-screen.tsx:161-166` | Outlines, names from the legend, areas. **No judgements**: `sheet_rooms.py:226` builds `Outline` without walls, and `sheet_room.py:282-285` then returns none. **Islands counted in**: holes are filled (`sheet_rooms.py:190`), and the note says so (`sheet_room.py:278`) |
| The agent's `rooms` operation | Stamps only: text blocks that hold an area figure | `drawings/sheet_listing.py:115-116`, `drawings/sheet_figures.py:171-172` | Nothing on a plan that prints room numbers without areas, such as Lacknergasse |

So the same room gives two outlines and two areas, depending on whether the person clicked it with the Raum tool or
picked it from the list. The tool leaves piers out (`drawings/walled_room.py`). The list counts columns and shafts in.

### What the UI expects and never receives

- **`reading`.** `bff/drawing-tape/wire.ts:219-222` declares `{use, sure, room, several}` on every detected room.
  `tools/drawings/tape.py:143-155` (`_found_room`) never sends it, and only `use` reaches the wire. The effects:
  - `isRoom` is always true and `maybeSeveral` always false (`ui/features/documents/lib/detected-rooms.ts:15-16`);
  - „Vielleicht zwei Räume: eine Wand fehlt womöglich“, „Vermutlich kein Raum“ and „… außen vor“
    (`i18n/dictionaries/de/files.ts:2508-2510`) never show;
  - the CSV's „Nutzung“ column is always empty, because it reads `room.reading` only
    (`detected-rooms-panel.tsx:167`).

  Spaces the model judged „no room“ are dropped before the wire (`drawings/room_reading.py:134`), so a person cannot
  even see what was left out.
- **`stampsInside`.** It is sent and read nowhere in `ui/`. This is the strongest sign of a missing partition („two
  stamps in one outline“), and the person never learns it. Only the agent's text carries it (`sheet_rooms.py:215-221`).
- **`judgements`.** They exist only on the Raum-tool click. The list's room card renders `RoomJudgements`
  (`ui/…/sheet/sheet-cards.tsx:126`), but the list never carries any.

### Nothing is stored; a kept room is a frozen Anmerkung

- **The reading is never stored.** It is held per page in browser state (`ui/features/documents/hooks/use-detected-rooms.ts:48-86`,
  which keeps one page at a time). Paging back and forth reads the page again (`use-sheet-screen.tsx:165`). The
  decision-model reading is memoised in the process's sheet cache only (`drawings/sheet_reading.py:414-437`, `sheet.memo`),
  so a cold pod pays the image-model call again, with a 25 s timeout (`sheet_reading.py:22`). The BFF waits up to
  125 s (`bff/drawing-tape/service.ts:146`). The count's symbol sorting, by contrast, is stored per Fassung and page
  (`drawing_symbol_kinds`, `bff/db/schema/drawing-symbol-sorting.ts`).
- **„Alle als Messungen behalten“ and „Auf dem Blatt behalten“** write a `polygon` Anmerkung of kind `hint`, whose
  body is the room name and whose reading is frozen (`bff/drawing-tape/kept-rooms.ts:30-38`). Such a room:
  - takes an issue number, because numbering is `max(number)+1` over every mark of the document
    (`bff/annotations/repository.ts:299-312`). Keep 20 rooms and the next Anmerkung is Nr. 21;
  - is listed in the Protokoll export, which filters only on liveness and revision (`bff/annotations/export.ts:76-88`);
  - is not deduplicated. „Kept“ is a browser `Set` (`use-sheet-screen.tsx:153`), and the server inserts again
    (`kept-rooms.ts:73`), so a reload and a second keep make a duplicate;
  - is refused on the next Fassung (`bff/annotations/annotation-carry.ts:37-42`, „A measurement belongs to the
    Fassung it was measured on“).

### Rooms cannot be edited

No route changes a room. The reading has no store. A kept room's points cannot be updated:
`updateAnnotationRequestSchema` has no `points` (`bff/annotations/types.ts:130-152`). The only fix is to measure the
room again corner by corner with „Fläche“.

### Scale

- A calibration is two points, a length and a region (ADR-0183, decision 7).
- Stored regions never reach the browser, so every region is drawn (build spec, slice 5, „Three things are open“).
- A calibration does not carry over to a new Fassung (ADR-0183, Consequences).
- Printed stamp areas are compared per room (the „Prüfung“ column, `detected-rooms-panel.tsx:22-39`) but are never
  used as evidence for the scale.
- Lacknergasse page 2 measures at 1:101.3 (build spec, „One reading of the whole sheet“). Confirmed as 1:100, every
  area there would be 2.6 % off, since (1.013)² = 1.026.

### Numbers an office would not print

- **One decimal on an ordinary room.** A room's interval is `perimeter × (stroke width + simplification)`
  (`drawings/sheet_room.py:242-243`, with `MERGE_PT = 0.25` from `drawings/sheet_probe.py:17` as the floor). Worked
  through for a 3.50 × 3.74 m room at 1:100 with a 0.5 pt stroke: the edge term is about 1.9 cm and the interval
  about ±0.28 m². `decimalsFor` then shows one decimal (`ui/features/documents/lib/tape-format.ts:20-24`), so the
  room reads „13,1 m²“ where the stamp prints „13,10 m²“. At 1:100, two decimals need an interval of 0.1 m² or less,
  and the 0.25 pt floor alone exceeds that.
- **The perimeter's interval is invented.** It is a hard-coded ±5 cm in the card (`sheet-cards.tsx:110`).
- **The CSV.** It is comma-separated with point decimals (`detected-rooms.ts:57,82`). The BIM room schedule in the
  same product writes `;` and decimal commas (`bff/bim/schedule.ts:248-252`). *Assumption:* Excel set to de-AT opens
  the room CSV as one column. Check: open `raeume-seite-1.csv` there.

### The ask and the mockup

- „Zu diesem Raum fragen“ sends a bounding box, not the room (`use-sheet-screen.tsx:350-356`).
- The mockup `document-workspace.html` still shows a Raumbuch column („Gegen Raumbuch_EG.xlsx“, „fehlt“, an
  Anmerkung „Raumbuch 13,50 m²“), which the 2026-12-10 decision removed. The design doc's example
  „1.05 Zimmer: 13,10 m², Fenster 1,20 m²“ needs a window height that a floor plan prints only as an opening size
  („120/140“, `drawings/sheet_figures.py:19`).

### Data

- Three review clicks in Production in the 60 days to 2026-12-10 (ADR-0218).
- No product event for rooms, measuring or counting. `docs/observability/posthog-events.md:118-120` has only
  `annotation_created` and the two calibration events. Autocapture has `review-room-keep` and `review-room-ask`
  (`sheet-cards.tsx:129,135`).

### Accuracy known today

| Set | Result |
|---|---|
| Ground-truth set (17 synthetic sheets) | Click: 84 of 84 rooms. Page: every room of every view, inside its interval (build spec) |
| Lab floor, 23 rooms | Click: 13 with weights, 23 with walls (build spec, 2026-12-04) |
| 58 clicks on real dev plans | Right by eye: about 36 with weights, 56 with walls (build spec, 2026-12-04). The walls prototype before its patch agreed with the weights method on only 30 of 58 Lacknergasse clicks. A rule that an outline holds exactly one label settled 12 of the 28 disagreements (brief, from 2026-12-04) |
| Lacknergasse page 2, page-wide, by hand | 21 rooms, all named from the legend, 403.8 m², no wall fill (build spec) |
| **Page-wide on real plans, rooms right without a correction** | **Not measured.** It is the number the design is judged on |

## A.3 Design

### A.3.1 The object

A **Raum** is one room of one page of one Fassung. It holds:

- its number and name, printed or corrected;
- its use, read where unlabelled, and its group (a Top);
- its outline, with the area and perimeter at the page's scale;
- the printed area, the judgements made on it, and the corrections made to it.

It is read, never authored, and it is corrected in place. It does not end: the next Fassung reads its successor and
links to it. It is not an issue. „Anmerkung setzen“ makes an issue about it.

### A.3.2 The engine: walls underneath, both methods, the label rule, Jev as referee

One read per page and Fassung, run as a job and stored:

1. **Linework.** The existing reader.
2. **Walls.** `drawings/sheet_walls.read_walls`: the whole page up to 40,000 segments, a 60 m window above that
   (`sheet_walls.py:39-41`). **Needs:** tiling for dense sheets (the Schulbau has about 500k segments): windows of
   60 m overlapping by 10 m, with cells deduplicated where IoU ≥ 0.9.
3. **Candidates.** Cells from the walls (`drawings/wall_rooms.cells`) and faces from the weights
   (`drawings/room_levels.Levels`).
4. **Labels.** Room labels from the reading (`sheet_reading` labels), plus area stamps.
5. **The label rule.** An outline holding exactly one label is that label's room.
   - With two labels it is a split candidate. Where the walls know a door or opening between the labels
     (`wall_openings`, `wall_doors`, roles in `wall_types.py:31-43`), the split runs along it.
   - With none it is an unlabelled space, asked the existing question „Is that area a room …“
     (`sheet_reading.py`, `_SPACE`).
6. **The referee.** Where the two methods give one label different outlines (IoU < 0.9) and the rule leaves both, Jev
   is asked one `choice` per dispute: outline A or outline B, on the page image with both drawn. All disputes of a page
   go in one decision call, as a new ADR-0064 use with slot `rooms:referee`. Jev picks between outlines and never
   supplies a number. Under 0.6, both outlines stay and the row says „Zwei Lesarten“.
7. **Judgements** on the chosen outline. Today's `annexes`, `piers` and `wide_openings`, plus:
   - `niche`, new: a recess under 0.6 m deep and under 2 m wide behind a line between two convex corners;
   - `shaft`, a pier island that holds a shaft's cross, named apart from piers.

   Each carries the area had the call gone the other way.
8. **Measure** each room as `measured_outline` does today. With walls, the area is the cells' area.
9. **Store** the rooms, the page's state, the method and the scales.

**What walls-as-objects still needs** (from the build spec's „Not built“ and the 2026-12-04 prototype):

- page-wide annex assignment, which `walled_room` does only for a clicked room;
- a stair hall with no line to the corridor (it is one room today);
- a partition shorter than it is thick, which reads as a pier;
- leaks through doors and window bands on Lacknergasse (WCs merge with the corridor);
- tiling, as above;
- the door list per room, for „An der Tür teilen“;
- the face lines, sent to the browser as snap targets of kind `face`;
- a fingerprint of the walls bounding each room, for the carry (A.3.8).

Each is measured on the eval set (A.7) before and after.

**What a room's interval should mean.** In a CAD plot the stroke is drawn on the geometric face line, so its width is
ink, not doubt about where the face is. *Assumption to check:* on Lindengasse, generated at known sizes with 7 printed
areas, and on Horben, compare measured with printed areas. If the residuals stay within print rounding, the stroke
width leaves the interval (scale error and simplification stay), and an ordinary room at a confirmed 1:100 shows two
decimals. Decision A-4.

### A.3.3 Reading: every state

A page is read the first time anyone opens it. A new Fassung of a document that already has rooms is read in the
background (A.3.8). Pages that the page map classes as `section`, `elevation`, `site_plan` or `detail`
(`bff/sheets/sheet-wire.ts:7`) are not read.

| State | Tab and page | Copy (German UI) | What makes it explain itself |
|---|---|---|---|
| Not a floor plan | No reading, no model call | „Seite 2 ist ein Schnitt: keine Räume.“ [Trotzdem lesen] | The page's kind is named |
| Reading, outlines first | Skeleton rows, outlines drawn as they come | „Räume werden gelesen …“, then „Umrisse gefunden, Namen werden gelesen …“ | Two visible phases: the outlines appear in about 3 s for 10k lines (build spec), and the names follow |
| Read | Table plus outlines on the page | — | The outlines light up when the tab opens |
| Read, names missing (model unreachable) | Rows named by stamp or „Raum 3“ | „Namen konnten nicht gelesen werden.“ [Erneut lesen] | The row says why it has no name |
| Some unclosed | Rows without area | „Wände schließen nicht“ [Umranden] | The action is the fix |
| No rooms found | Empty table | „Auf dieser Seite wurden keine geschlossenen Räume gefunden. Klicken Sie in einen Raum und wählen Sie „Raum hier“.“ | Names the gesture |
| Too dense even when tiled | No list, but a click still works | „Seite zu dicht, um alle Räume zu lesen. Klicken Sie in einen Raum.“ | Same |
| Scan, or an image opened as a page (PR #2424) | No rooms | „Diese Seite ist ein Scan. Räume werden aus Linien gelesen, ein Scan hat keine.“ [{productName} fragen] | Says the cause |
| Failed | — | „Die Räume konnten nicht gelesen werden.“ [Erneut versuchen] (existing copy) | Retry in place |
| A newer Fassung arrived while open | Banner | „Fassung C ist da. Räume werden gelesen …“, then „6 Korrekturen übernommen · 1 Raum: Wände geändert“ | The summary line names what moved |

The Räume tab appears once a page has been read and holds a room (design doc, „The panel's tabs appear only when they
have something“). On a page not yet read it appears with its reading state, so the first visit shows it working.

### A.3.4 The scale, asked once, with evidence

One line heads the tab. Each state:

| State | Copy |
|---|---|
| Confirmed | „Maßstab 1:100 · bestätigt von Anna Berger, 12.12.“ |
| Estimated, stamps agree | „Maßstab 1:100 · aus dem Plan gelesen · passt zu 7 von 7 Raumstempeln“ [Bestätigen] |
| Estimated, dimension chains agree | „Maßstab 1:50 · aus dem Plan gelesen · 52 von 65 Maßketten stimmen“ [Bestätigen] |
| The stamps fit another ratio | „Plankopf 1:100 · Raumstempel passen zu 1:101,3“ [1:101,3 übernehmen] [An einer Strecke festlegen] |
| No scale | „Kein Maßstab gefunden · Räume ohne Fläche“ [An einer Strecke festlegen] |
| Two views on one sheet | „Grundriss 1:100 · Detail 1:20“, each with its own Bestätigen |
| New Fassung | „In Fassung B bestätigt: 1:100“ [Für Fassung C bestätigen] (Decision A-6) |

- **Stamp evidence (new engine piece).** For each room with a printed area `Ap` and a measured area `Am` at the
  hinted scale `s`, the implied scale is `s·√(Ap/Am)`. Agreement reuses `_printed_area`
  (`drawings/sheet_room.py`). The line shows how many agree, and the median implied ratio when it lies more than
  0.5 % from the hint across at least three stamps. A scale error grows with the area, while an outline error
  (reveals, a niche) grows with the perimeter. The ratio is claimed only when the residuals follow the area.
- **What „Bestätigen“ does.**
  - It writes a person's calibration (`drawing-calibration-set`, ADR-0183) from the engine's reference, which is the
    longest agreeing dimension figure (`drawings/sheet_proposal.py`).
  - Its region is the file's stored region. Where there is none, it is the box around this view's rooms and agreeing
    chains, grown by 5 % and drawn dashed on the page while the pointer is on „Bestätigen“.
  - With stamps alone and no agreeing dimension (Lacknergasse prints a scale bar), it opens the calibrate tool with
    the region filled in: „Klicken Sie zwei Punkte einer bekannten Strecke“.

  This widens `sheet_proposal` beyond regions the file stores (Decision A-5).
- **Until confirmed**, areas show „≈ 13,1 m²“ and the sum „≈ 94,1 m²“. Confirming turns every room and every Maß on
  that region exact, without a reload (B.3, „Value never frozen“).

*What makes it explain itself:* the line states the evidence in the office's words, there is one action next to it,
and the „≈“ disappears when the action is taken.

### A.3.5 The table

| Column | Comes from | Shown |
|---|---|---|
| Nr. | label or stamp; edited in the cell | always |
| Raum | the legend's meaning or the stamp name. An unlabelled space shows its use with a „?“, in italics („Abstellraum?“) | always |
| Fläche | outline × scale; „≈“ until confirmed. Under the value, only when it differs: „Stempel 13,50 m²“ in the attention colour | always |
| Umfang | outline length, door openings closed along the wall's line | always |
| Belag | a stamp line read as the floor finish | only when any stamp prints one (Decision A-12) |

- **Rows.** Each shows its state with a word, never a colour alone:
  - „korrigiert“ (tooltip: „Geteilt von Anna Berger, 12.12.“);
  - „Zwei Raumstempel: 1.07 und 1.08“ [An der Tür teilen];
  - „Zwei Lesarten“ [Andere zeigen];
  - „Wände geändert“ [Ansehen];
  - the number of a linked Anmerkung („#5“).
- **What counts.** Where the outline was a judgement, the row offers both areas as a two-way switch under the value:
  „mit Nische 13,10 m² · ohne 12,64 m²“, „ohne 2 Pfeiler 31,85 m² · mit 32,10 m²“, „mit WC-Kabinen …“,
  „Endet an einer Öffnung von 2,40 m“ (`i18n/dictionaries/de/sheet-review.ts:36-44` holds most of this copy already).
  The choice is a correction (A.3.7). The default is the engine's call. No standard's rule is applied
  (Decision A-3). *Assumption:* MRG §17 deducts wall openings and excludes stairs, open balconies and terraces.
  Check: MRG and WEG in RIS through the agent, and the pilots' Flächenaufstellungen. Until checked, no row cites a
  standard.
- **Sums.**
  - „Summe · 7 Räume · 94,05 m²“, plus „+ 1 Raum ohne Fläche“ when some rooms have none.
  - Balconies, loggias and terraces (uses `balcony`, `terrace`) form a group of their own: „Außenflächen · 2 ·
    12,40 m²“, outside the room sum (Decision A-8).
  - Excluded rows collect at the end: „Ausgeblendet (2): Schacht, Luftraum“, each with [Wieder einblenden].
- **Groups.** „Top 3 · 4 Räume · 68,20 m²“ (A.3.9).
- **Order.** By group, then by number, then top to bottom.

*What makes it explain itself:* the agreement with the stamps is silent when it holds and named when it does not. The
judgement shows both numbers, so the choice needs no rule. The excluded group shows what was taken out and how to bring
it back.

### A.3.6 On the page

- **Hover.** The room's outline lights up, with a label „1.05 Zimmer · 13,10 m²“.
- **Click.** Selects the room; the panel turns to Räume with the row in view, and the corner handles appear.
- **The selection bar.** „{productName} fragen“ · „Anmerkung“ · „Teilen“ · „Umbenennen“ · „Kein Raum“. „An der Tür
  teilen“ appears first when the outline holds two labels. With two rooms selected: „Zusammenfügen“ · „Gruppieren“.
- **Click on an area nothing claimed.** „Raum hier“ (A.3.7).
- **The layer.** On by default while the Räume tab is open; off in the Anmerkungen tab, so that the issues are the
  page.

*What makes it explain itself:* handles on a selected room say it can be dragged, and the bar names every correction in
words at the room.

### A.3.7 Corrections

Every correction is stored with who made it, applies for everyone, and is undone with ⌘Z / Strg+Z or from the room's
„Verlauf“.

| Correction | Gesture | Snapping | Copy | What makes it explain itself |
|---|---|---|---|---|
| Rename | „Umbenennen“, F2, or a click in the cell. Two inline fields at the label, „Nr.“ and „Name“. Enter saves; Tab jumps to the next unnamed room, so a plan without labels is numbered in one pass | — | Toast „Umbenannt in 1.05 Kinderzimmer · Rückgängig“ | The field sits where the label is |
| Split | „Teilen“, then two clicks on opposite wall faces. The preview shows both areas, „6,20 m² ∣ 6,90 m²“, before Enter commits; Esc cancels | To wall faces and door jambs from the walls' face lines; Strg/⌘ places freely (the existing „Strg/⌘ setzt frei“) | The second room gets the second label, or „Nr.“ opens for it | Both results are shown before committing |
| Split at the door | „An der Tür teilen“: one click when two labels share an outline and a door or opening lies between them | — | „1.07 und 1.08 an der Tür getrennt · Rückgängig“ | Offered only where it applies |
| Merge | Shift-click a second room, then „Zusammenfügen“. The outlines join across the wall between them. Rooms that are not neighbours are refused | — | „1.05 und 1.06 zusammengefügt · Rückgängig“; refused: „Nur benachbarte Räume lassen sich zusammenfügen.“ | — |
| Move a corner | Drag a handle; the area updates while dragging. Add a corner with the „+“ at an edge's midpoint; remove one with the handle selected and Entf | To face intersections, then to face lines, within 12 px (the radius of today's tape, `use-sheet-screen.tsx:47`) | „Ecke verschoben · Rückgängig“ | The live area shows the consequence |
| Add | A click inside an unclaimed area, then „Raum hier“. The engine's `room` runs at that point; where nothing closes, it offers „Ecken setzen“ | Corners as for moving | „Raum hier: Wände schließen nicht. Ecken setzen?“ | The outline appears where clicked |
| Remove | „Kein Raum“, then „Schacht“ · „Luftraum“ · „Außenbereich“ · „Kein Raum“. The row moves to „Ausgeblendet“ | — | „Als Schacht ausgeblendet · Rückgängig“ | The excluded group stays visible and reversible |
| What counts | The two-way switch in the row | — | — | Both numbers are shown |
| Group | Select several rooms, „Gruppieren“, type a name | — | „4 Räume als Top 3 gruppiert“ | The group's sum appears |
| Undo | ⌘Z undoes your last correction in this session; „Verlauf“ in the row's ⋯ lists each with „Zurücknehmen“ | — | „Zurückgenommen: Teilung von 1.05“ | — |

- **Two people at once.** Each room has a revision. The second write is refused with „Anna Berger hat diesen Raum
  gerade geändert.“ and the row reloads. Corrections are announced to the room's peers through the existing review
  presence.

### A.3.8 A new Fassung

Corrections are stored against the reading they corrected, together with that reading's premise: the label it saw and
the fingerprint of the bounding walls. When Fassung C is read:

1. **Match rooms from B to C**, by label on the same page, then by outline (IoU ≥ 0.8) after the Änderungen engine
   aligns the pages.
2. **Apply each correction from B where its premise holds** (same label, walls within 2 cm at scale). It is stored as
   a new correction with `carried_from`.
3. **Where the bounding walls changed**, the room says „Wände geändert · Korrektur aus Fassung B nicht übernommen“
   with [Ansehen], which opens the Änderung („Wand zwischen 1.05 und 1.06 um 20 cm verschoben“), and
   [Trotzdem übernehmen] · [Verwerfen]. The `change_id` link is stored on the room (design doc, „How they connect“).
4. **Where the plan changed the premise** (it renumbered 1.05 to 1.06), the plan wins and the correction drops with a
   note: „Plan nummeriert neu: 1.05 → 1.06. Ihre Umbenennung gilt nicht mehr.“
5. **When the pages could not be aligned** („Ausrichtung unsicher“), nothing is applied automatically; each room
   offers [Korrektur übernehmen].
6. **A changed area** shows on the room's row, „12,64 m² · war 13,10 m²“, linked to the wall Änderung that
   changed it. It is no Änderung of its own: the change is the wall, and the area follows from it.

*What makes it explain itself:* the summary line „6 Korrekturen übernommen · 1 Raum: Wände geändert“, and the link to
the change that blocked a correction.

### A.3.9 Plans: flats, storeys, pages

- **Several flats on one plan.** Grouping comes from three sources, in this order of build:
  1. A person: „Gruppieren“.
  2. A number prefix shared by the rooms („3.01, 3.02 …“ → „3“), offered as „Nach Nummer gruppieren?“ once.
  3. Later, the reading: a printed unit label („Top 3“, „W 1.03“) whose rooms lie behind one entrance door, using the
     walls' door graph (`wall_rooms.linked`).

  *Assumption:* Austrian residential plans label flats „Top n“. Check on Lacknergasse (offices, so probably none)
  and the pilots' plans.
- **Storeys and pages.** Each page is headed with the page map's storey: „EG · Seite 1“ (`document_page_map.storey`,
  `bff/db/schema/document-page-map.ts:14`). The tab follows the page in view; „Alle Seiten“ shows each page's
  section and a sum per storey.
- **The project.** A storey per PDF is common, so the submission list spans documents. A project-wide room export
  reads the current Fassung of every floor plan in the project (Decision A-10).
- **Pages with no rooms.** Sections, elevations and details are not read (A.3.3). A cover page or a page of text has
  page kind `text` or `table`, and is not read either.
- **One room drawn twice.** A 1:20 bathroom detail beside the 1:100 plan repeats „1.04 Bad“. The label rule keeps
  the larger view's room; the detail's row says „Detail · nicht in der Summe“.
- **A Flächenaufstellung printed on the sheet.** Its cells are closed rectangles holding labels. The walls method
  finds no wall pairs there, so no cell becomes a room. The printed table is then the best scale evidence: „Tabelle
  auf dem Blatt: 7 von 7 Zeilen passen“.

### A.3.10 People and devices

| Who or what | Sees and does |
|---|---|
| Writer (`project:documents:write`, the right calibrations use) | Everything |
| Viewer (`project:view`) | Rooms, areas, export. No bar corrections. The bar shows „{productName} fragen“ if the agent is open to them, and „Anmerkung“ if they may comment |
| Guest (review invite) | Nothing in this slice. A guest works on the round's Anmerkungen and Änderungen; rooms and Maße stay the office's (Decision B-1) |
| Many people | Corrections arrive live. The person colour (one per person, everywhere) marks the correcting person's chip |
| Tablet on site | Tap selects and a long press shows the bar. Handles are 44 px (the `pointer-coarse:min-h-11` precedent). Dragging a corner shows a magnifying loupe. The table is a bottom sheet with a search field: „Raum suchen: 1.05“ |
| Keyboard | Tab and Shift-Tab move through the rooms on the page; Enter selects; F2 renames; arrows move through the table; ⌘Z undoes; Esc deselects. A corner moves with the existing keyboard crosshair (`KeyboardAim`, build spec slice 5): arrows move it, Enter drops it |

### A.3.11 Export

„Als Excel“ builds an `.xlsx` in the BFF with exceljs (already a dependency; precedent `bff/search/plan-list-export.ts`).

- **Columns:** Geschoß · Seite · Gruppe · Nr. · Raum · Nutzung · Fläche (m²) · Von (m²) · Bis (m²) · Umfang (m) ·
  Maßstab · Grundlage („gemessen, Maßstab bestätigt“, „… geschätzt“, the existing CSV copy) · Stempel (m²) ·
  Korrigiert von · Fassung.
- **Number format:** two decimals, a real number in each cell (not text), so sums work in the office's sheet.
- **Rows:** a sum row per group and per storey. Excluded rooms and the Außenflächen are on rows of their own.
- **Which rooms:** „Diese Seite“, „Alle Seiten“, or „Ganzes Projekt“ (Decision A-10).
- **The CSV goes.**

The columns match the BIM schedule's (`bff/bim/schedule.ts:236-244`: Geschoß, Raum, Netto-Grundfläche …), so rooms
from a model and from a plan paste side by side.

### A.3.12 How the Raum connects

| To | How |
|---|---|
| Anmerkung | „Anmerkung“ on the bar or row: an Anmerkung at the room's label point, first line „1.05 Zimmer: 13,10 m²“, `about_room_id`. The row shows „#5“. A stamp that disagrees offers it prefilled: „Stempel 13,50 m², gemessen 13,10 m²“ |
| Änderung | `change_id` on the room when walls changed (A.3.8). A changed area is the Änderung's to show |
| Maß | A hand-measured closed area lying on walls where no room is offers „Als Raum übernehmen“, which is an `add` correction (B.3, „Where the Maß ends“) |
| The agent | „{productName} fragen“ sends the room's id, number, name, area, interval, scale state, outline and judgements (design doc, „Asking the agent“), not a box |
| BIM | Same export columns. An IfcSpace's areas are the file's declared values (`bff/bim/schedule.ts:41-49`) and a Raum's are measured, so the two are never summed together. A comparison is a question to the agent, answered in a thread. No model column (A.9) |

## A.4 Data and operations

**Tables** (each `SELECT secure_table(...)`; reads AND `documentVisibleTo(reader)`):

| Table | Columns | Why |
|---|---|---|
| `document_room_pages` | organization_id, document_id, version_id, page, state (`reading`, `read`, `failed`, `scan`, `too_dense`, `not_a_plan`), method (`walls`, `weights`, `both`), scales jsonb (ratio, basis, region, stamp evidence), read_at, duration_ms, model, error_code. Unique on (version_id, page) | A GET can say what is happening without writing, and the job is idempotent per page |
| `document_rooms` | id, organization_id, document_id, version_id, page, key (label text, or label point), number, name, use, group_label, outline jsonb (≤ 200 shares), alternative_outline jsonb null, area cache (value, low, high, perimeter, scale_state, scale_ratio, calibrations_key), printed_area, printed_agrees, stamp_lines text[], judgements jsonb (kind, count, otherwise_m2, chosen), state (`room`, `excluded`, `unclosed`), excluded_reason, reading jsonb (room, several, sure), change_id null, corrected_by, corrected_at, revision, created_at, updated_at | The record. Area values are a cache keyed by the active calibrations and recomputed by a job when a calibration is set or withdrawn (`drawing_calibration_set`) |
| `document_room_corrections` | id, organization_id, document_id, version_id, page, kind (`rename`, `split`, `merge`, `move_corner`, `add`, `exclude`, `include`, `judgement`, `group`), room_keys text[], payload jsonb, premise jsonb (label seen, walls fingerprint), author_id, author_kind, created_at, reverted_at, reverted_by, carried_from null, carry_outcome (`applied`, `walls_changed`, `premise_gone`, `not_aligned`) | Corrections apply again on the next Fassung and keep a history with undo |

- **BFF module** `bff/rooms/`: `wire.ts`, `repository.ts`, `service.ts`, `read-job.ts` (Hatchet), `corrections.ts`,
  `carry.ts`, `export.ts`. The engine stays in Python: `POST /v1/internal/drawing-tape` gains `rooms_read`, which
  answers the candidates, the chosen outlines, the judgements, the doors per room and the wall fingerprints.
  `bff/drawing-tape/kept-rooms.ts` retires.
- **Migration** (expand, switch, contract). Kept rooms are polygon `hint` marks with the room name as body
  (`kept-rooms.ts:37`), indistinguishable in the data from a hand-measured area with a typed name. Read each page's
  rooms first, then:
  - a kept polygon whose outline matches a room (IoU ≥ 0.95) becomes a `rename` correction when its body differs;
  - otherwise it becomes a Maß of kind area named by its body (B.4);
  - a mark with replies stays an Anmerkung, with `about` pointing at the new object.

  Numbers are never reused; they stay as gaps, because the minutes name them.

**Operations.** Each person action is one operation (headless-first). `<entity>-<verb>`; each list takes `limit` and `cursor`.

| Person action | Operation | Route | Exposure |
|---|---|---|---|
| Open Räume | `document-rooms-list` | `GET /api/documents/{id}/rooms?page=&versionId=` | offered. The agent through `native:drawing_measure` (`rooms_detected` reads this) |
| (first open) | `document-rooms-read` | `POST /api/documents/{id}/rooms/read` `{pages?}` (idempotent per version and page) | offered |
| Rename, corner, judgement, exclude, include, group | `document-room-update` | `PATCH /api/documents/{id}/rooms/{roomId}` `{expectedRevision, …}` | offered. The in-product agent as a proposal |
| Teilen, An der Tür teilen | `document-room-split` | `POST …/rooms/{roomId}/split` `{line}` or `{atDoor: true}` | same |
| Zusammenfügen | `document-rooms-merge` | `POST …/rooms/merge` `{roomIds}` | same |
| Raum hier | `document-room-add` | `POST …/rooms` `{page, at}` or `{page, points}` | same |
| Verlauf | `document-room-corrections-list` | `GET …/rooms/{roomId}/corrections` | offered |
| Undo, Zurücknehmen | `document-room-correction-revert` | `POST …/rooms/corrections/{correctionId}/revert` | same as update |
| Als Excel | `document-rooms-export` | `GET …/rooms/export?pages=` | offered |
| Project export | `project-rooms-export` | `GET /api/projects/{id}/rooms/export` | offered |
| Bestätigen (scale) | `drawing-calibration-set` (exists) | — | a person only (ADR-0183). The agent proposes |
| Anmerkung | `annotation-create` with `about` (the Anmerkungen scope) | — | exists |

`document-rooms-keep` retires. Its `exposure.config.ts:229` entry goes, and the `reading-drawings` platform skill is updated
in the same release (`tools/AGENTS.md`).

**Events** (`captureServer`, documented in `docs/observability/posthog-events.md`; non-personal properties):

| Event | Properties | Answers |
|---|---|---|
| `document_rooms_read` | document_id, page, outcome (`read`, `scan`, `too_dense`, `failed`, `none`, `not_a_plan`), rooms, outlined, named, measured, unclosed, disputed, referee_calls, method, scale_state, duration_ms, trigger (`open`, `new_revision`, `again`) | What the engine gives, how fast, and at what cost |
| `document_room_corrected` | document_id, page, kind, via (`page`, `table`, `agent`), rooms_on_page, seconds_since_read | **Rooms right without a correction** = 1 − (rooms with ≥ 1 correction ÷ rooms read). **Actions per wrong room** |
| `document_rooms_carried` | document_id, corrections, applied, walls_changed, premise_gone, not_aligned | Whether corrections survive a Fassung |
| `drawing_calibration_set` (exists) | + via (`tool`, `rooms_head`, `card`), + evidence (`dimensions`, `stamps`, `none`), + stamps_agree | Whether „asked once“ is answered |
| `report_exported` (exists, browser) | + kind `room_list`, `room_list_project` | Whether the list leaves the product |
| `annotation_created` (exists) | + about_kind (`room`) | Rooms turned into issues |

## A.5 The agent

- **Reads stored rooms, never its own copy.**
  - `drawing_measure` `rooms_detected` becomes a read of `document-rooms-list`, corrections included, so the agent
    and the person see one list.
  - Where the page was never read, the tool starts `document-rooms-read` and waits up to 30 s, then answers „being
    read“ with the remedy.
  - The `room` operation at a point answers the stored room holding the point when there is one.
  - The `rooms` stamp listing stays a reading of printed text.
- **States what it read, with where it comes from.** „Raum 1.05 Zimmer: 13,10 m² (± 0,05), Maßstab bestätigt;
  korrigiert von Anna Berger: geteilt.“ A judgement is said as one: „mit Nische gerechnet; ohne 12,64 m²“ (the build
  spec's „Judgement, not read from the drawing“). An estimate keeps its caveat, and an uncalibrated page gives no
  number (decision 6 of the build spec).
- **Window shares.**
  - Each room carries its windows from the walls (role `window`, width from the opening span) and any printed
    opening size near them (`opening_size`, „120/140“).
  - The agent computes a window area only where a height is printed. Otherwise it says the plan gives widths only
    and reads the section, the elevation or a Fensterliste, or asks.
  - The threshold comes from knowledge-search and is passed as `threshold_min` (build spec, decision 12).
- **Writes.** Corrections only as proposals the person accepts (`proposals_client`, ADR-0105). It may propose
  „An der Tür teilen“ where the reading has two labels in an outline. It sets an Anmerkung about a room when asked.
- **In a thread.** „{productName} fragen“ on a room hands over the room's facts (A.3.12). The answer stays a private
  thread until shared (design doc).
- **Observable.** The Langfuse slots `sheet:reading` and `rooms:referee` (new), and the tool span with room count,
  method and disputes.

## A.6 Edge cases

| Case | What happens | Why |
|---|---|---|
| Scan, or an image opened as a page | No rooms; „{productName} fragen“ | No linework (`sheet_rooms.py:251-254`). Measuring on a scan is not built |
| Page over the tiled budget (Schulbau, about 500k segments) | „Seite zu dicht …“; a click still finds a room | Today refused over 250,000 barrier lines (`sheet_rooms.py:45,256-262`). A click reads a 60 m window |
| No scale at all | Outlines found at an assumed 1:100, no areas, „Kein Maßstab“ head | `sheet_rooms.py:97,108` assumes 1:100 to find outlines and says so |
| Plotted at 1:101.3 under a 1:100 note | „Plankopf 1:100 · Raumstempel passen zu 1:101,3“ | Confirming the nominal would put every area 2.6 % off |
| Two views at different scales on one sheet | Each view's rooms at its own scale, one head line per view | `geometry_scales` per region (`sheet_rooms.py:100-108`) |
| A room crossing two calibrated regions | No area: „Raum liegt in zwei Maßstabsbereichen“ | Build spec, decision 8 |
| Detail repeats a room | Kept in the larger view; the detail's row is out of the sum | The label rule, one label per page |
| Area table printed on the sheet | Not read as rooms; used as scale evidence | Single lines are not walls |
| Two stamps in one outline | „Zwei Raumstempel“ + „An der Tür teilen“ | A missing partition. Today it is sent as `stampsInside` and dropped |
| Open kitchen (opening > 2.5 m) | Rooms merged, or the room ends at a judgement „Endet an einer Öffnung von …“ | `MAX_UNGLAZED_OPENING_M` 2.5 (`room_levels.py:28`); walls close up to 3.5 m (`wall_types.py:21`) |
| Stair hall without a line to the corridor | One room, „Teilen“ offered | Build spec „Not built“ (2026-12-04) |
| Shaft or column inside a room | „ohne Schacht 12,64 · mit 13,10“ | An island; today the list counts it in and the click leaves it out |
| Curved room | Arcs kept | Béziers cut into chords within 0.25 pt (build spec reader rules) |
| Furniture drawn heavier than walls | Not walls | `wall_style.py` (boxy unhatched bands on a hatched plan are equipment) |
| No labels on the plan at all | Unlabelled spaces with a guessed use („Büro?“); Tab-renaming flow | `_SPACE` and `_USE` questions |
| Labels are numbers a legend explains | Names from the legend | Works on Lacknergasse (build spec) |
| Decision model unreachable | Outlines, stamp names only; „Namen konnten nicht gelesen werden“ | `sheet_reading.py:414-434` returns None |
| Non-room the model flagged | An excluded row „Vermutlich kein Raum“, restorable | Today dropped silently (`room_reading.py:134`) |
| Balcony, terrace | „Außenflächen“ group | Decision A-8 |
| New Fassung, walls unchanged | Corrections applied | A.3.8 |
| New Fassung, walls moved | „Wände geändert“, linked | A.3.8 |
| New Fassung renumbers rooms | The plan wins; the correction drops with a note | Its premise is gone |
| Pages not alignable | Nothing applied automatically; „Korrektur übernehmen“ per room | „Ausrichtung unsicher“ (design doc) |
| Calibration withdrawn | Areas go back to „≈“ or none; the table recomputes | The area cache is keyed by calibrations |
| Two people correct one room | Second write refused, row reloads | Revision check |
| Guest | Read-only rooms | A.3.10 |
| A 60-page set | Floor plan pages only; the page in view first; capped at 60 per job | Cost (one image call per page) |
| DXF | Not a room source here | `dxf_measure` is its own tool |
| Kept rooms from before | Migrated (A.4) | — |

## A.7 Proof

**The eval comes first**, on the dev plans and the ground-truth set:

| Plan | What it tests | How the truth is set |
|---|---|---|
| Lindengasse EG Index C (`1ff98258-…`) | 7 rooms, printed areas, 1:100 | The generator's own room boxes (`tests/fixtures/drawing_sheets/generate_fixture.py:61-69`): exact |
| Horben 7 basement (`fde360e2-…`) | 1:50, a printed area (ZF 49.7 m²) | Labelled by hand once, in the correction UI itself |
| Lacknergasse, 3 pages (`b6626f46-…`) | Room numbers with a legend, no areas, a scale bar, 1:101.3 | By hand |
| Schulbau (`b231ea72-…`) | Density, about 500k segments | By hand on two crops, plus time |
| The scan (`76deb675-…`) | Refuses cleanly | — |
| Ground-truth set, 17 sheets | Regression | Drawn at known sizes |

**The measures.**

- A room is **right** when its outline has IoU ≥ 0.95 with the truth, the truth's area lies in its interval, and its
  number and name are right.
- **Missed** rooms and **false** rooms (non-rooms in the sum).
- **Actions to fix** each wrong room, counted by doing it in the UI.
- Time per page.

| Measure | Bar (design doc plus additions) | Today |
|---|---|---|
| Rooms right without a correction, real plans | ≥ 95 % | Not measured page-wide. The click: about 56 of 58 by eye |
| Actions to fix a wrong room | ≤ 2 | Unbounded: there is no correction |
| Non-rooms in a sum | 0 per page | Not measured |
| Ground-truth set | No regression: every room inside its interval | Holds (build spec) |
| Interval holds the true area (Lindengasse) | 7 of 7, at two decimals once confirmed | One decimal (A.2) |
| Corrections applied again on an unchanged re-export | ≥ 95 %; 0 applied where walls changed | Not possible today |
| Time to outlines, ≤ 40k segments | p95 ≤ 5 s; names ≤ 30 s | About 2–3 s per 10k lines for walls (build spec), plus the reading |
| Scale evidence on Lacknergasse | Names 1:101.3, not 1:100 | Not shown |

**Cheap baseline before the build:** run today's `rooms_detected` on the five plans through the connector (read-only)
and label them. That gives the „today“ column the build is judged against.

**Slices** (each with its measurement before and after):

1. The eval.
2. Store per Fassung, the read job, the list operation, the missing wire fields (`reading`, `stampsInside`,
   judgements), and XLSX.
3. Corrections and undo.
4. The scale line with stamp evidence.
5. The engine (walls page-wide, the label rule, the referee).
6. The carry (after the Änderungen alignment exists).
7. Groups and the project export.

## A.8 Decisions for the owner

- **A-1** Read rooms at first open plus when a new Fassung of a document with rooms arrives, not at upload? *Yes.* Cost:
  no image call for plans nobody opens. Effort: the job path the count's sorting already uses. Speed: about 3 s to
  outlines on first open, names within 30 s.
- **A-2** Engine: both methods, the one-label rule, Jev as referee per page, both outlines shown under 0.6? *Yes.* Cost:
  one decision call per page with disputes. Effort: walls and weights exist; the rule and the referee are new, about a
  week. Speed: no wait on undisputed pages.
- **A-3** „What counts“: the outline on the wall faces as drawn, with explicit judgements, and no ÖNORM or MRG rule
  until the pilots' Flächenaufstellungen are read? *Yes.* Cost: none. Effort: niche and shaft judgements are new.
  Speed: no rule to get wrong.
- **A-4** Drop the stroke width from a room's interval if residuals on Lindengasse and Horben stay within print rounding?
  *Yes, after that measurement.* Cost: none. Effort: one constant and its gate. Speed: two decimals where offices print
  two.
- **A-5** „Bestätigen“ in one click, writing a calibration from the longest agreeing dimension in a region drawn around
  the view (widening `sheet_proposal` beyond stored regions); stamps alone open the calibrate tool prefilled? *Yes.*
  Cost: none. Effort: small. Speed: one click instead of three steps.
- **A-6** Offer „Für Fassung C bestätigen“ when the region's agreeing dimensions are unchanged (amending ADR-0183's
  „no carry“)? *Yes.* Cost: none. Effort: a figure diff per region. Speed: no re-calibration per Fassung.
- **A-7** Corrections are the document's: shared with everyone, made by any writer, applied again only when their
  premise holds? *Yes.* Cost: none. Effort: a premise per correction. Speed: one record per plan.
- **A-8** Balconies, loggias and terraces in their own group, outside the room sum? *Yes, until the pilots' lists say
  otherwise.* Cost: none. Effort: trivial. Speed: the sum matches what offices call Nutzfläche (assumption).
- **A-9** Grouping: the person and the number prefix first, the reading of „Top“ labels later? *Yes.* Cost: no model
  call. Effort: small. Speed: the label reading waits for evidence that it is needed.
- **A-10** A project-wide room export (current Fassung of every floor plan) in the slice after the tab? *Yes.* Cost: one
  query. Effort: small once rooms are stored. Speed: the submission list in one file.
- **A-11** Migrate kept rooms to corrections where the outline matches, otherwise to Maße, leaving number gaps? *Yes.*
  Cost: one backfill. Effort: small. Speed: nothing lost, nothing renumbered.
- **A-12** A „Belag“ column when stamps print a finish? *Yes, shown only then.* Cost: none. Effort: classifying stamp
  lines. Speed: floor finish takeoff from the list.

## A.9 Not built, and why

- **Rooms on a scan.** No linework and no scale; the agent reads it with `look`.
- **BGF, KGF and NRF by ÖNORM B 1800, Nutzfläche by MRG or WEG.** Not verified (A.3.5). Gross areas include walls and
  are not a sum of rooms.
- **A Raumbuch or room programme comparison.** Deleted on 2026-12-10, with no customer use.
- **An IFC comparison column.** The same objection as the Raumbuch: a question to the agent serves it.
- **Room heights and volumes.** A plan has no heights.
- **Window areas without a printed size.** A plan gives widths only.
- **Automatic Top grouping from the reading.** Waits for evidence from pilot plans.
- **Live co-editing of one outline.** Presence and the revision check are enough.
- **Rooms across documents in the tab.** The project export covers it.
- **Stacking storeys.**

---

# B. Der Maß

## B.1 Jobs, ranked by value

| # | Job | Who, where | What they need back | Evidence |
|---|---|---|---|---|
| 1 | Count symbols: sockets, doors, beds, WCs, windows | An architect checking a consultant's plan or a tender; a project lead answering a client | The number, the places that may be wrong, and whether a symbol was missed | Golden case pc04 („Wie viele Steckdosen …“, expected 14). KAN-104, a pilot counting beds on a hotel plan (`docs/roadmap/look-region-context-spec.md:13-19`). Dogfooding: the agent measured 3 of 19 doors one by one (build spec, 2026-12-02) |
| 2 | A length or an area for a question now: an escape route, a façade, a terrace | An architect at the desk | One number with its basis | The tape is built and its copy names the escape route („etwa einen Fluchtweg“, `i18n/…/de/files.ts` `modeHelp.path`). The mockup rows „Fassade Nord“ and „Terrasse“ |
| 3 | A quantity takeoff (Massenermittlung) for a tender or an estimate: labelled quantities, one total per label across sheets, exported | An architect writing an LV | Label, quantity, unit, sheets, in Excel | *Assumption:* offices take LV quantities partly from PDFs, especially from consultants' plans, and keep them in an AVA program that imports Excel or ÖNORM A 2063 data. Check: ask the pilots which AVA they use and what it imports |
| 4 | Check a consultant's quantities (the electrical engineer's LV against their plan) | An architect | A count to set against the LV line | *Assumption*, the same check |
| 5 | Check a dimension on site | A site manager on a tablet | One length, confirmed scale | Design doc, the tablet among the states to cover. The mockup's Anmerkung „lichte Breite 80 cm“ |

## B.2 Today

**The tools.**

- In the measure strip: Strecke (D), Weg (W), Fläche (F), Raum (A) (`ui/…/review/measure/measure-keys.ts:4`). M
  toggles measuring (`:11-15`) and R lists the rooms (`:17-20`).
- In the select tool, **a drag measures** (`use-sheet-screen.tsx:297-298`; copy „Ziehen misst …“,
  `i18n/dictionaries/de/sheet-review.ts:108`), and **a click on a symbol counts at once** (`use-sheet-screen.tsx:275-280`),
  each count a model call. Both collide with select-then-act, where a drag is the lasso and a click selects.

**Snapping.**

- The browser snaps within 12 px to the engine's vertices and segments (`use-sheet-screen.tsx:47,188-201`). Those are
  served by `/snap-targets`, which is capped at 20,000 segments (`drawings/sheet_targets.py:26`); a denser page snaps
  only partly.
- The server snaps again within 6 pt and refuses two candidates (build spec, decision 9). Strg/⌘ places freely.

**Calibration and units.**

- Calibration: two points, a length, a region (ADR-0183).
- Units: `m` and `m2` only (`bff/annotations/measure-shapes.ts:48`). A count has no unit, and there is no volume.
- Display: decimals by tolerance, „7,39 m ± 4 cm“ (`ui/features/documents/lib/tape-format.ts`).

**Measurements stored as Anmerkungen, and what breaks because of it.**

| What breaks | Where |
|---|---|
| The value is frozen at creation: the server measures once and stores `reading` (`bff/annotations/service.ts:127`). A later calibration does not change it, so an „estimated“ measurement stays estimated | `service.ts:127`, build spec slice 8 („written once and read whole“) |
| Points cannot be edited | `bff/annotations/types.ts:130-152` has no `points` |
| A measurement takes an issue number | `repository.ts:299-312` |
| It is listed in the Protokoll | `export.ts:76-88` |
| It is lost on the next Fassung (carry refused) | `annotation-carry.ts:37-42` |
| A label is free text in `body`; the default body is the shape's name („Fläche“) | `ui/…/review/thread-card/draft-card.tsx:49` |
| Totals add every measurement of one unit across all pages and labels, kept rooms included | `ui/…/review/measurement-total.ts:6-19` |
| „Messungen“ sit in the Anmerkungen panel under the line „Maße auf dem Blatt, keine offenen Punkte.“ | `measurements-group.tsx`, `i18n/…/de/files.ts:2826-2827` |

**Counting today.**

- **The engine.** `count` takes `what` in words, a `region` (two corners, or the page) and the example `from` (a point,
  or a box around one symbol).
  - Places are symbol-sized groups of thin lines, or ink blobs on a scan.
  - The vision model lists the sheet's kinds once, and Jev sorts each group (ADR-0064 use 14). A share ≥ 0.6 is sure;
    below that it is unsure („zu prüfen“).
  - The legend's sample is left out (`count:sample`).
  - The budget is 60 s (`drawings/sheet_count.py:36`) and the cap 600 places (`drawings/symbol_candidates.py:19`).
  - The sorting is stored per Fassung and page (`drawing_symbol_kinds`).
- **The card.** „Diese auch mitzählen?“, „Mitzählen“, „Nicht diese“, „Nur in einem Bereich“.
- **Keeping a count.** „Zählung behalten“ writes a `hint` Anmerkung of shape `region` over the bounding box of the
  sure hits, with the body „{label}: {count}“ (`use-sheet-screen.tsx:418-433`; `i18n/…/de/sheet-review.ts:89-91`,
  „Die Zählung bleibt als Hinweis auf dem Blatt“).
  - The hits, the example, the scope, the words and the person's yes and no decisions are not stored. The decisions
    were browser state (`use-sheet-screen.tsx:61-62`).
  - Reopened, a kept count is a box and a sentence. Its box spans every hit, so on an electrical plan it covers the
    floor plan.
  - It is an open hint: an issue with a number.
  - „Gilt weiter“ can carry it with its old number, because only measurement shapes are refused
    (`annotation-carry.ts:37`).
  - Keeping again in the same session replaces it (`:431`). In a later session it duplicates.
- **„Alle als Befund markieren“** turns each counted box into its own region finding, up to 200 per batch, held for
  5 s with Undo (`ui/…/review/measure/count-findings.tsx:35-51`). Fourteen sockets become fourteen issues.

**Data.**

- No event for measuring or counting (A.2).
- pc04 on dev on 2026-12-10, through the chat: „14 Steckdosen“ in 27.4 s, without saying what a count may miss (the
  unconfirmed value failed; `scratchpad/reading-drawings-before.md`).
- pc04 through `document-measure` today: see B.7.

## B.3 Design

### The object

A **Maß** is a named quantity:

- a label the person gives („Fassade Nord“, „Steckdosen“);
- a kind: Länge, Weg, Fläche or Stück;
- its geometry: points, a polygon with deductions, or hits;
- a page and a Fassung, and its author.

Its **value** is computed from the geometry at the current scale. It is never stored as the truth; a cache keyed by
the active calibrations is recomputed when they change. It ends when its author deletes it. It is not an issue.

### Making one

- **Messen (M).**
  - Click points; the running value follows the pointer („≈ 4,2 m“, computed in the browser from the snap targets'
    `metresPerShare`, `bff/drawing-tape/snap-wire.ts:10-16`).
  - Enter or a double-click ends a line or a path; a click on the first point closes an area.
  - A name field then opens at the shape: placeholder „z. B. Fassade Nord“, [Behalten] (Enter), [Verwerfen] (Esc).
  - Enter on an empty name keeps it as „Strecke 1“ or „Fläche 2“, so speed costs nothing.
  - Without the name step the shape is a draft and goes when the next one starts, as the tape's draft does today.
- **Counting** starts from a selection, never from a bare click:
  - Click a symbol, then „Alle gleichen zählen“. The hits are drawn as numbered boxes, the example dashed.
  - The card: „14 Schutzkontakt-Steckdosen · 0 zu prüfen“. The label is prefilled from the sheet's kind and can be
    shortened; [Behalten].
  - Lasso, then „Hier zählen“, limits the count to that shape.
  - From the Maße tab: „Zählen …“ with words, using the existing ask copy („Was soll gezählt werden?“).
- **From a room.** Nothing is copied: a room's area is already in the Räume table. A finish takeoff is the room export
  by Belag (A-12).

*What makes it explain itself:* the live value at the pointer, and the name field at the finished shape. The count's
example is labelled „Muster“ and the legend's sample „Muster der Legende, nicht mitgezählt“ (the existing
`exampleInLegend` copy).

### Editing in place

- **Select a Maß** by clicking its line, outline, label or row. The handles show.
  - Drag a point, with the same snapping as room corners; the value updates while dragging and the server measures
    on release.
  - „+“ at an edge's midpoint inserts a point; Entf removes the selected one.
  - Rename with F2, in the row, or with „Umbenennen“ on the bar.
- **A count keeps its hits.**
  - Reopened, it shows every hit, and „zu prüfen“ hits come first in a strip: „2 zu prüfen: Mitzählen · Nicht diese“
    (existing copy).
  - A click on a hit takes it out: hollow box, struck number, hover text „Nicht mitzählen“.
  - A click on a symbol not counted adds it: the box comes from `symbolAt`, or is a small box at the point where no
    symbol is under the pointer; hover text „Mitzählen“.
  - The total updates at once. The example, the scope and the words are kept and shown in the card's foot:
    „Gezählt wie das Muster · ganzes Blatt“.
- **Deductions** (area only). „Abzug“ on the bar, then draw inside the area. The row reads
  „31,60 m² (− 2,40 m² Abzüge)“; each deduction is listed and removable. No trade rule decides what to deduct
  (Decision B-6).
- **Delete.** The author only, with „Maß gelöscht · Rückgängig“ for 8 s. For anyone else the bar does not offer it.
- **Undo** with ⌘Z for the person's last change.

### Value never frozen

| Scale state | Display |
|---|---|
| Confirmed | „18,42 m“ |
| Estimated | „≈ 18,4 m“, rounded to the tolerance, the scale line in the tooltip |
| None | „— m · kein Maßstab“ [Maßstab festlegen] |

A count needs no scale. Confirming or withdrawing a calibration recomputes every Maß and room on the region (a job
triggered by `drawing_calibration_set` or `drawing_calibration_withdrawn`), and the open tab updates through the room's
presence channel.

### One label, one total

- **The Maße tab groups by label** (case and whitespace ignored): „Steckdosen · 26 Stk · Seite 1, 2, 3“, expanding to
  one row per page.
- **One unit per label.** A second Maß under the same label with another unit is refused: „„Steckdosen“ zählt schon
  Stück. Bitte einen anderen Namen.“
- **Totals count the current Fassung only.** Earlier rows collapse under „Frühere Fassung (3)“.
- **Other documents.** A label also used elsewhere in the project shows „auch in OG_Elektro.pdf: 12“ under its row,
  and the export offers „Ganzes Projekt“ (Decision B-4).
- **Two counts over one place** („Steckdosen“ and „Doppelsteckdosen“) are allowed. The second says „3 Stellen zählen
  schon bei „Steckdosen““.

### A new Fassung

- **Length, path, area.** Each point is snapped again on the new Fassung.
  - Every point on the same line within 0.5 pt: the Maß is carried and its value recomputed (and „≈“ again until the
    scale is confirmed there, A-6).
  - Any point that no longer snaps: „Punkte liegen in Fassung C nicht mehr auf Linien“ [Anpassen] [Auf Fassung B
    lassen], linked to the Änderung when one covers the place.
- **Count.** The row says „14 Stk · Fassung B“ [Neu zählen]. Recounting uses the same example, scope and words:
  - the result shows the change, „14 → 16 · +2 neu · −0 weg“, with the new hits highlighted;
  - the person's own additions and removals are applied again where the symbol is still there.

  Recounting is not automatic: one model sorting per page and Fassung is spent only when wanted (Decision B-3).
- **A page gone in C:** „Seite 3 gibt es in Fassung C nicht.“

### Export

„Als Excel“ (server-side XLSX):

- **Columns:** Bezeichnung · Art · Menge · Einheit (`m`, `m²`, `Stk`) · Seite(n) · Fassung · Maßstab · Grundlage
  (bestätigt, geschätzt) · Abzüge · Erstellt von · LV-Pos. (empty, for the office to fill).
- **Rows:** one per label, then one per Maß.
- **Scope:** this document, or the whole project.
- *Assumption:* „Stk“ is the unit an Austrian LV uses. Check: ÖNORM A 2063's unit list and one pilot LV.

### Where the Maß ends and the Raum begins

| Situation | Is a | Why |
|---|---|---|
| A room's area | Raum | What the plan says; one per room; everyone's; numbered |
| A closed area a person measured by hand | Maß (Fläche) | What a person wanted to know; theirs; named by them |
| That area lies on walls where no room is, or where a room was missed | Maß, with „Als Raum übernehmen“ on its bar | Becomes an `add` correction of the Raum; nothing converts silently |
| A room's floor for a finish takeoff | Raum, exported by Belag | No copy that could go stale |
| A count of things inside a room | Maß („Hier zählen“ on the room's selection limits the scope to its outline) | — |

### How the Maß connects

| To | How |
|---|---|
| Anmerkung | „Anmerkung“ on a Maß: at its label point, first line „Fassade Nord: 18,42 m“. On a hit or a selection of hits (Shift-click): one Anmerkung at their place, „Steckdosen 3, 7 von 14“, `about_quantity_id`, the hits named in its first line. This replaces „Alle als Befund markieren“ (Decision B-5) |
| Änderung | A point that no longer snaps links the Änderung at its place |
| Raum | „Als Raum übernehmen“; „Hier zählen“ in a room |
| The agent | „{productName} fragen“ on a Maß sends its label, kind, value, interval, scale state, geometry and, for a count, the hits and the example |

### States and people

| State or who | Behaviour | Copy |
|---|---|---|
| Uncalibrated page | Lengths give no number; counts work | „Für diesen Teil der Zeichnung ist kein Maßstab bekannt.“ (existing) |
| Point not tied | Candidates shown as dots; click one, or Strg/⌘ to place freely (provenance „frei gesetzt“, never a verdict) | „Mehrere Ecken liegen in Reichweite. Zoomen Sie näher heran.“ (existing) |
| A count still running | The card shows progress, budget 60 s | „Wird gezählt …“ (existing) |
| A count failed or unread | Retry | Existing „Das Zählen hat diesmal nicht geklappt“ |
| A count on a scan | From ink blobs, more „zu prüfen“ | „Auf einem Scan erkannt, bitte kurz prüfen.“ (existing) |
| Cap reached | — | „{n} weitere wurden nicht angesehen. Ziehen Sie einen kleineren Rahmen …“ (existing `leftOut`) |
| Viewer | Sees all Maße, exports, creates none | — |
| Guest | Sees no Maße (Decision B-1) | — |
| Many people | Each Maß carries its author's colour and initials; a filter „Nur meine“ | — |
| Tablet | A loupe while placing; „Fertig“ ends; „Zum genauen Messen mit zwei Fingern hineinzoomen“ (existing) | — |
| Keyboard | M, then arrows move the crosshair (`KeyboardAim`) and Enter places a point; Backspace takes the last point back (exists); Esc discards; F2 renames; in a count, Tab moves through the hits and Space toggles one | — |

## B.4 Data and operations

**Table** `document_quantities` (`secure_table`, `documentVisibleTo`):

| Column | Holds |
|---|---|
| id, organization_id, project_id, document_id, version_id, page | Where, and which Fassung (totals use the current one) |
| label, label_key (generated `lower(btrim(label))`) | One label, one total |
| kind | `length`, `path`, `area`, `count` |
| points jsonb (≤ 60), deductions jsonb (≤ 20 polygons) | Geometry |
| count_request jsonb | `{example: box \| null, scope: polygon \| null, what: text \| null}`: kept so „Neu zählen“ asks the same |
| hits jsonb (≤ 600) | `[{id, box, from: 'engine' \| 'person', state: 'sure' \| 'unsure' \| 'kept' \| 'removed'}]` |
| value_cache jsonb | value, low, high, unit (`m`, `m2`, `piece`), provenance, scale_state, scale_ratio, calibrations_key. A cache, never the truth |
| author_id, author_kind (`person`, `agent`), on_behalf_of | Who; the agent acts for a person |
| carried_from, carry_state (`same`, `points_changed`, `recount_offered`, `recounted`) | The Fassung chain |
| revision, created_at, updated_at | Locking, audit |

- **BFF module** `bff/quantities/`: `wire.ts`, `repository.ts`, `service.ts`, `measure.ts` (calls
  `measureOnReadDocument` in `bff/drawing-tape/service.ts`), `carry.ts`, `export.ts`, and a recompute job on
  calibration events.
- **The kept number is the server's**, as in slice 8: a create carries the request and the geometry, and the server
  measures or counts. A person's added hit carries only a box, and its state is `kept`.
- **Migration.**
  - `line`, `path` and `polygon` marks that are not kept rooms become Maße. The label is the body, unless the body is
    the shape's default name; then it is „Strecke n“.
  - Region `hint` marks stay Anmerkungen, kept counts among them. A kept count is stored as a plain region hint with
    the body „{label}: {count}“ and nothing else, so it cannot be told from a person's typed „Steckdosen: 12“
    ([Anmerkungen M4](anmerkungen.md)); moving the matches would take real issues out of the list.
  - Marks with replies stay Anmerkungen, with `about` set.
  - Then contract: remove `line`, `path` and `polygon` from `ANNOTATION_SHAPES` (ADR-0218, Confirmation).

**Operations:**

| Person action | Operation | Route | Exposure |
|---|---|---|---|
| Maße tab | `document-quantities-list` | `GET /api/documents/{id}/quantities?versionId=` | offered |
| Project totals | `project-quantities-list` | `GET /api/projects/{id}/quantities` | offered |
| Messen → Behalten; Zählen → Behalten | `document-quantity-create` | `POST /api/documents/{id}/quantities` `{page, label, kind, points \| countRequest}` | offered. The agent: do, then show (Decision B-2) |
| Drag a point, rename, hit on or off, decide „zu prüfen“, a deduction | `document-quantity-update` | `PATCH …/quantities/{qid}` `{expectedRevision, …}` | offered; the agent only on its own Maße |
| Löschen | `document-quantity-delete` | `DELETE …/quantities/{qid}` | `destructive`; the author only |
| Neu zählen | `document-quantity-recount` | `POST …/quantities/{qid}/recount` | offered |
| Als Excel | `document-quantities-export`, `project-quantities-export` | `GET …/quantities/export` | offered |
| The live count before keeping | `document-measure` (exists) | — | exists |

**Events:**

| Event | Properties | Answers |
|---|---|---|
| `document_quantity_created` | document_id, kind, via (`tool`, `selection`, `lasso`, `words`, `agent`), scale_state, named (bool), hits, unsure | Use, and whether people name what they measure |
| `document_quantity_edited` | document_id, kind, change (`points`, `label`, `hit_added`, `hit_removed`, `unsure_kept`, `unsure_removed`, `deduction`) | **Engine misses** ≈ hit_added ÷ hits; false hits ≈ hit_removed ÷ hits |
| `document_quantity_deleted` | document_id, kind, age_s | Throwaway measuring |
| `document_quantity_recounted` | document_id, before, after, added, gone | Whether recounting is trusted |
| `document_quantities_carried` | document_id, carried, points_changed, recount_offered | Survival across Fassungen |
| `report_exported` (exists) | + kind `quantities`, `quantities_project` | Takeoff leaves the product |
| `annotation_created` (exists) | + about_kind `quantity` | Quantities turned into issues |

## B.5 The agent

- **Reads first.** A question about a quantity is answered from a stored Maß when one exists on the current Fassung:
  „14 Steckdosen, gezählt von Anna Berger am 03.12., 2 von ihr ergänzt.“ When the Maß is from an earlier Fassung it
  says so and offers „Neu zählen“. It reads through `document-quantities-list` (a `workspace__` read, or a native
  binding).
- **Creates what the person asked for.**
  - „Zähl die Steckdosen“ runs `document-measure` `count` and keeps the result as a Maß in the asker's name
    (`author_kind: agent`, `on_behalf_of`). The answer links the Maß and offers „Rückgängig“ (Decision B-2, after the
    CONTEXT precedent: „An issue the person asked the agent to set is open at once, in that person's name“).
  - The answer always states the sure number, the „zu prüfen“ number and what a count can miss: a symbol rotated
    other than by a quarter, drawn at another scale or crossed by lines, and a scan's lower accuracy (build spec, the
    count's „Not built“). That is the pc04 value that failed on 2026-12-10.
  - A length or an area the person asked for is kept the same way, through the canvas `mark` path replaced by
    `document-quantity-create`.
- **Never** edits or deletes a person's Maß, recomputes a value, or states a length on an uncalibrated region.
- **Outside agents** get the same operations (`external: true`). A write is confirmed in their own client (agent-surface,
  „The person confirms in their own chat“).

## B.6 Edge cases

| Case | What happens | Why |
|---|---|---|
| Uncalibrated page | Length gives no number; counting works | Build spec, decision 6. A count needs no scale |
| Estimated, later confirmed | Every Maß on the region turns exact | The value cache is recomputed |
| Calibration withdrawn | Back to „≈“ or none | Same |
| Measuring over two scale regions | Refused | Build spec, decision 8 |
| Two lines within reach of a point | Candidates shown; pick one or place freely | Decision 9; refused today with candidates |
| Dense page (> 20,000 segments) | Browser snapping partial; the server snap is the truth; hint „Dichte Seite: Fangen nur in der Nähe“ | `sheet_targets.py:26` |
| The legend's sample | Never counted; labelled | pc04: `exampleInLegend: true`, 14 not 15 |
| Symbol rotated by other than a quarter, or at another scale | Missed; the person adds it by click; the agent says so | The count's „Not built“ |
| Count over 600 places | „n weitere wurden nicht angesehen“ | `MAX_CANDIDATES` 600 |
| Count on a scan | From ink blobs, more „zu prüfen“ | ADR-0064 use 14 |
| Words matching no kind | „Keine auf diesem Blatt gefunden“ (existing) | — |
| Same label, other unit | Refused with copy | One label, one total |
| Same label on two documents | „auch in …“; project export sums | Decision B-4 |
| New Fassung, points still on lines | Carried | — |
| New Fassung, points off lines | „Anpassen“, linked to the Änderung | — |
| New Fassung, page gone | Stays on the old Fassung, said | — |
| Recount after the person's edits | Edits applied again where the symbol is still there | Hits keep `from: person` |
| Deduction outside its area | Refused: „Der Abzug liegt außerhalb der Fläche.“ | — |
| The author left the office | Maß stays; an admin may delete | Records outlive people |
| Agent's Maß | Author „{productName} für Anna Berger“, undo | B.5 |
| Guest | No Maße | Decision B-1 |
| Drag on empty paper | Lasso, not a measurement | Select-then-act; today a drag measures (`use-sheet-screen.tsx:297`) |
| Click on a symbol | Selects; counting is „Alle gleichen zählen“ | Today a click counts at once and calls the model (`:275-280`) |
| Kept counts from before | Stay Anmerkungen; select the region and „Alle gleichen zählen“ to make a Maß | Migration (nothing tells them from typed hints) |

## B.7 Proof

**Today's baseline, measured 2026-12-10** with one `document-measure` call on pc04. The document was EG_Elektro.pdf
(`126e513a-…`), page 1, with a box around the legend's socket symbol as the example, `[[0.7238, 0.6431], [0.7429, 0.6667]]`:

| Field | Value |
|---|---|
| total (sure, besides the example) | **14** |
| unsure | 0 |
| symbol | „schutzkontakt-steckdose“, sure 1.0 |
| exampleInLegend | true (so not counted; `withExample` 14) |
| kinds on the page | schutzkontakt-steckdose 14, tür 6 |
| read by the decision model | true; notLookedAt 0, leftOut 0 |

The expected answer is 14, with the legend's sample not counted. **Today meets it.** The golden run through the chat
said „14 Steckdosen“ in 27.4 s and did not say what a count may miss.

**The eval to build.**

| Set | Truth |
|---|---|
| pc04 | 14 |
| Lacknergasse | Doors (about 30), WCs 6, columns 6: linework alone found 7 of about 30 doors and 6 of 6 of the others (build spec) |
| KAN-104's hotel plan | Beds; needs the pilot's file |
| The ground-truth doors | 16 |

**The measures.**

| Measure | Bar | Today |
|---|---|---|
| Sure precision (sure hits that are right) | ≥ 99 % | pc04 14/14 |
| Recall, sure plus „zu prüfen“ | ≥ 98 % | pc04 14/14; Lacknergasse doors not measured with the model |
| „zu prüfen“ share of true places | ≤ 10 % | pc04 0 % |
| Legend samples counted | 0 | 0 on pc04 |
| First count on a page, p95 | ≤ 20 s; a recount with kept sorting ≤ 3 s | Not measured; budget 60 s |
| Lengths and areas: numbers outside their interval | 0, edited points included | 0 of 352 and 0 of 719 (build spec, slice 7) |
| A value after confirming equals a fresh measurement of the same points | 100 % (deterministic spec) | Frozen today |
| „Neu zählen“ on an unchanged re-export returns the same hits | 100 % | Not possible today |
| „Count the sockets“ among the six first-day tasks | Done without help by every tester; ≤ 3 actions (click the symbol, „Alle gleichen zählen“, Enter) | 3 actions today (click, card, „Zählung behalten“), but the count is lost as a sentence |

**Slices:**

1. The table, create, list and delete, migrating measurements, values at the current scale.
2. Editable points; counts that keep their hits; add and remove by click.
3. Labels, totals, export.
4. The new Fassung: carry and „Neu zählen“.
5. Deductions.

## B.8 Decisions for the owner

- **B-1** Maße shared with every project member, and none shown to guests? *Yes.* Cost: none. Effort: one visibility
  rule. Speed: a team's takeoff in one place, while a contractor guest never sees the office's quantities.
- **B-2** The agent keeps a Maß the person asked for at once (do, then show, with undo) rather than as a proposal card?
  *Yes.* Cost: none. Effort: reuses the „asked, so open at once“ precedent. Speed: one turn instead of a card to accept.
- **B-3** On a new Fassung, offer „Neu zählen“ rather than recount automatically? *Yes.* Cost: model sorting only when
  wanted. Effort: none extra. Speed: one click, with the change shown.
- **B-4** Make the table project-scoped (`project_id`), with the tab per document and „auch in …“ across documents?
  *Yes.* Cost: none. Effort: one column and one list. Speed: a storey per PDF still gives one total.
- **B-5** Retire „Alle als Befund markieren“ for „Anmerkung“ on a hit or a selection of hits? *Yes.* Cost: none.
  Effort: removes code (`count-findings.tsx`). Speed: one issue for three sockets instead of fourteen.
- **B-6** Deductions by hand only, with no ÖNORM B 22xx rule until the pilots' trades are known? *Yes.* Cost: none.
  Effort: small. Speed: no wrong automatic deduction.
- **B-7** Recompute value caches with a job on every calibration set or withdraw, so no screen shows a stale value?
  *Yes.* Cost: a few ms per Maß. Effort: one job. Speed: the list stays a plain read.
- **B-8** Change today's gestures: a drag on paper is the lasso, and a click on a symbol selects instead of counting?
  *Yes, with the shell.* Cost: no accidental model call per click. Effort: in the shell's slice. Speed: one more click
  to count, and every action is named on the bar.
- **B-9** Allow an unnamed Maß kept as „Strecke n“ or „Fläche n“? *Yes.* Cost: none. Effort: trivial. Speed: measuring
  stays two clicks and Enter.

## B.9 Not built, and why

- **Volumes (m³).** A plan has no heights.
- **An ONLV or ÖNORM A 2063 export.** Unverified need; XLSX carries an empty LV-Pos. column.
- **Trade deduction rules (Übermessungsregeln).** Unverified, and they differ per trade.
- **Counting across documents in one action** („auf allen Elektroplänen“). Per document first; totals already span
  documents.
- **Measuring lengths on a scan.** There is no scale on a scan (build spec, „Not built“).
- **A count of symbols at another scale or rotation beyond quarters.** The engine's limit; the person adds by click.
- **Private Maße.** Decision B-1.
- **Offline measuring on site.**
- **Showing a Maß to guests.** Decision B-1.
- **A „Summe aus Räumen“ Maß.** The room export by Belag serves it without a copy that goes stale.
