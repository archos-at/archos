# Änderungen

Part of [the document workspace](../document-workspace.md), decided with
ADR-0218 on 2026-12-10. When a new Fassung of a plan arrives, the Index chip on
the plan says how many changes it brought, a click lists them in words, and the
plan marks each place with a change mark.

## Job

See what a new Fassung changed and where, without comparing two plans by eye;
notice a fire-rating change even when nobody mentioned it; see whether the
corrections one asked for were made.

## Evidence

- 1,726 plans uploaded in 90 days, 0 `revision_compared`: nobody pressed
  compare. What is useful must be there without a press.
- 0 of 1,518 uploads made one at a time were linked to an earlier Fassung, with both offers live:
  the upload dialog (`use-upload-decision.ts`, `revisionOffers`) and the
  Fassungen section that opens itself on a suggestion
  (`document-revisions.tsx`, from `bff/documents/revision-candidates.ts`).
- The change engine is the strong part. On PR #2428's committed and office
  sets it found 15/15 and 24/25 changes, every guarded change (7/7, 8/8), and 0
  false changes, and judged asked Anmerkungen right 29/30 and 39/41.
- The vision notice (ADR-0130) found 0 of 7 changes on vector plans.
- The bookkeeping around the changes, „Gesehen“, Mit/Ohne Anfrage and the
  summary line, produced most of the faults the design review found.
- A fat red cloud reads as a toy and spends the colour meant for Brandschutz;
  a drafter's cloud reads as the office's own CAD markup and still says only
  where (the four variants the owner compared on 2026-12-10).
- A fire-rating change reaches nobody by mail today: `document.new_revision`
  sends no mail (`IN_APP_ONLY` in `bff/inbox/registry.ts`), only a low-urgency
  activity push to those who turned push on, which does not say what changed.

## What stays

### The Index chip

At the plan's top left, always: „EG · M 1:100 · Index A“, the sheet, its scale
and its Index.

- On the newest Fassung with changes, its Index part reads „Index B ·
  3 Änderungen“.
- On an older Fassung: „Index A · Index B ist neuer“, and a click opens the
  newer one. When the newer one is another document, its Index is read from
  that document's title block, never its file name; where none was read:
  „Index A · neuere Fassung vorhanden“.
- The Index never shortens. The sheet and scale give way first, both at once
  and never cut, and on a view narrower than 24rem they are left to the screen
  reader, so the chip holds its Index from a 280 px sidebar. One „·“ separates
  every clause.
- A chip that opens nothing is quiet text on the stage, with no edge or fill a
  press would have. Lying on the plan's paper in the dark theme, the chip is a
  sheet on that paper, never a dark slab on it.
- On a scan or an image: „Index B · nicht verglichen“.
- While the comparison runs: „Index B · wird verglichen …“.

A click opens the list, and its chevron turns down while the list stands open.

### The list

The chip opens the list in words, where Details opens (at the side when wide,
from the bottom when narrow):

> **Index C** · 4 Änderungen · verglichen mit Index B
> △ 0.05 Bad · 80 → 90 cm ›
> △ Wand Küche/Bad REI 60 → REI 30 **Brandschutz** ›
> △ Kaminofen im Wohnen neu ›
> △ 1.02 Zimmer · 1,40 → 1,60 m ›
> ▤ Planindex nennt „Schacht Küche ergänzt“ · im Plan nicht gefunden

- One row per change, in reading order (page, then top to bottom, left to
  right), each a triangle, its words and a „›“ that turns down while it is
  open. No numbers. A page heading („Seite 2“) stands only over a plan of
  more than one page.
- Words the fixed rule wrote say the place first, then the value as before →
  after: the area the rule read, else the read room the change lies in, as
  its stamp names it („0.05 Bad · 1,20 → 2,30“). A move and the decision
  model's words stay as written.
- When the fixed rule worded a change where step 5 wants the decision
  model's noun (linework without a printed value), that row says so on a
  muted line of its own, „nur aus der Zeichnung benannt“, as when the budget
  is spent. No note at the list's foot speaks for rows it does not name.
- The open row is set off by its fill, which bleeds by the row's inset; the
  hairline above it goes, so the fill never meets a line it overhangs. Its
  „Fragen“ and „Anmerkung“ are tonal presses 12 px apart, the first one's fill
  on the text edge.
- Details lists the changes as one row in the chip's own words, „△ Index C ·
  4 Änderungen“, never shortened; the whole row opens the list in Details'
  place.
- A fire-rating change carries the red word „Brandschutz“. Level and dimension
  guards are stored and said in the words, without red.
- Sheets that came or went in a set: „Blatt neu: A-103“, „Blatt entfallen:
  A-104“.
- When only the title block changed: „Nur Index und Datum im Schriftfeld
  geändert“. When nothing changed: „Keine Änderung gegenüber Index B gefunden“.
- A scan or an image: „Nicht verglichen: Index C ist ein Scan“.
- A page that failed says its reason and the one action that helps
  („Ausrichtung unsicher · An zwei Achspunkten ausrichten“).
- A page more than 15 % changed says „eher neu gezeichnet“ and lists no
  changes for it. The most an office revision in the eval changed is 9 %; a
  plan whose lines all moved against its texts changes 23 %. The limit is the
  change list's own: a question about two plans still compares up to 35 %
  changed, since a consultant's plan against ours changes 24 %.
- One change is one row. A room stamp's name and area are one row, a label
  goes with the outline it sits in, and whatever moved with a moved thing
  (its texts, its dimension, its opening in the wall) is that thing's row.

### Change marks

Each change is marked on the plan where it lies, in two steps:

1. **The patch**, always: a soft wash of ink over the change's box (about 7 %
   opacity, a thin edge at about 28 %, corners rounded 8 px) with a small dark
   label in words, „△ Tür 80 → 90 cm“. At sheet zoom the label shrinks to „△“,
   drawn light: the ink „△“ on paper inside a thin ink edge, so a sheet of them
   weighs less than its Anmerkungen; it fills dark under the pointer and while
   open, and resting the pointer on it says the words. A Brandschutz change is the
   only red one, in the light theme's red in both themes, since the page is
   paper in both: its white words and the red count of its „△“ hold 4.5:1.

   A label stands beside its patch, above it first, where it covers no other
   label, no pin and no other patch's middle; on a touch screen it keeps a
   finger's 44 px from each. With a mouse a label takes only the box it draws,
   so no invisible edge takes a click meant for its neighbour. Words that find
   no such place say „△“. Changes too close for even that share one „△“, drawn
   as a small stack with how many it holds on its corner, written „3×“ as a
   stack of pins is (a bare digit is an Anmerkung's), which lists each in
   words („3 Änderungen hier“); a press on one opens it. The count stands
   8 px out past the stack's corner, and a „△“ folds only where that corner
   is free as well. The open change is ringed, its patch and its label, or
   the stack that holds it, and the ring takes nothing from inside the patch,
   so its label does not move. On a touch
   screen a „△“ that takes in a neighbour stays inside the finger's room kept
   for the label it replaced. A change with no free place and no „△“ within a
   fold's reach keeps only its patch and its words on rest; it is never
   labelled over a pin, off the page or in a „△“ far from it. A press on a
   label opens the change it names, never a neighbour. Across a zoom a label
   keeps its place while that place is free and of the kind the zoom asks for:
   zooming in gives a „△“ its words again where they find room. A folded change
   takes its own label again only with room to spare, so labels do not hop
   between the two. The place a label keeps is the one it had when the plan
   last came to rest, and new marks or pins lay the page out afresh, so
   neither the sizes a zoom or a sliding pane passes through nor the order the
   marks arrive in moves a label: the same plan, at the same size and from the
   same rest, draws its labels in the same places, light or dark. A label stays
   under the cards, the frame's offer and an answer's letters, so it never
   takes their presses.
2. **The change itself**, after a click on a patch or a row: the older
   Fassung's ink inside the box is drawn dashed and faint in place, over the
   newer one, so the door that was 80 cm shows where it was. The change card
   opens beside it.

Marks show on the newest Fassung only, until the next Index arrives, and none
on a page more than 15 % changed. They are not a drafter's revision cloud: that
reads as the office's own CAD markup and says only where; the patch says what.

### The change card

A click on a row or a mark opens the card, and the plan zooms and pans to the
change, framed above any sheet that covers the plan's foot:

> **Tür Bad 80 → 90 cm**
> [Index B crop] [Index C crop]
> ✓ Passt zu Nr. 7 „Badtür auf 90 cm verbreitern“: sieht erledigt aus
> [Nr. 7 erledigt] [Fragen] [Anmerkung]

- Vorher/Nachher: two crops of the same place, side by side, aligned. They stay
  for a change the dashed ink cannot show (a text, a hatch, a moved sheet).
- When the change lies at an open Anmerkung and the verdict holds, the card
  names it and offers „Nr. 7 erledigt“, which is a person's resolve.
- „Fragen“ asks the agent about the change, with its box as the region and its
  before and after as facts ([asking](frame-and-ask.md#asking)).
- „Anmerkung“ drafts an Anmerkung at the mark, its first line the change's
  words.

### The Planindex

The title block's revision table is read into Vermerke `{index, date, text}`,
and each is matched against the changes. Only what does not match shows: „Planindex
nennt „Schacht Küche ergänzt“ · im Plan nicht gefunden“, and, when the table
has no row for the new Index although things changed, „Im Planindex steht für
Index C kein Vermerk“. A table printed as SHX linework is unread and says so.

### Linking Fassungen

A person sets which document is the next Fassung, as today (ADR-0216). The
upload dialog's offer stays, and the choice holds until the link does: it is
kept on the upload while the link waits for the upload to be read and known,
and a link that still does not go through is asked on the plan's one line,
„Als neue Fassung von „EG“ abgelegt, aber noch nicht verknüpft. Verknüpfen?“.
The choice goes only when the link can no longer be made: the older document
was archived or deleted, is held by screening or now lies in another
collection, or the document service refuses the pair (it would loop); the upload then stays as filed, and its suggestion may still ask. A link
the upload made compares and tells people as one set by hand does. When an upload looks like the next Fassung of
another document (same drawing number, higher Index, or a name series) and
nobody linked it, the newer document asks once, as the one line on its plan:
„Neue Fassung von EG, Index A? Ja · Nein“. It asks the person who is looking at
the plan, when they look, in one click. On „Ja“ the comparison runs and open
Anmerkungen carry over, with „Rückgängig“; on „Nein“ the line goes and is not
asked again for that pair. A set of sheets is asked once, not once per sheet.
The Fassungen section no longer opens itself on a suggestion.

### The engine

One BFF job runs per newer Fassung, as the person whose upload or link made it.
One backend route replaces `/v1/revision-items`, runs per slice of up to 12 page
pairs, and is a pure function of two PDFs, the open Anmerkungen and any picked
points. The geometry has no model; the decision model runs after it, only where
the geometry leaves a question open.

| Step | What | Model | Grows from |
|---|---|---|---|
| 1. Pair the sheets | by the drawing number printed in the title block; where none prints, by page order when the counts match and half the once-printed texts agree, else by the best shared-text match | no | `revision_items`, `sheet_diff` |
| 2. Lay on each other | by texts printed once, else the page frame, else two points a person picked | no | `sheet_diff.align` |
| 3. Diff | raster and figure diff, moves (also a move shorter than the thing that moved, and a run gone in one place and drawn again along its row), PDF ink markups, the title block split off and read, never dropped; past 15 % changed the change list calls the page „eher neu gezeichnet“ (`revision_changes.REDRAWN_SHARE`) | no | `sheet_diff`, `revision_geometry`, `revision_head` |
| 4. Classify | the guard by printed values; the area by the nearest room name; the kind; a markup is „Handnotiz im PDF“ | no | `revision_items` |
| 5. Word it | where figures give before and after, the rule („{area}: {after}, war {before}“); for linework without text, the decision model's noun from the two crops. It never hides a change, sets a guard or words a printed value | slot `revision:triage` | `revision_triage` |
| 6. Judge the asked | geometry places each open Anmerkung of the older Fassung; where the place changed, the model reads the two crops with the Anmerkung's text | slot `revision:verdict` | `revision_items`, `revision_recheck` |
| 7. Read the Planindex | the title block's added rows become Vermerke; each is matched to the sheet's changes, „auf einem anderen Blatt“ or „im Plan nicht gefunden“ | slot `revision:declared` | `revision_head`, `title_block.rs` |
| 8. Keep | the changes, the verdicts with their places, the Vermerke | no | `revision_comparisons` |
| 9. Carry | every open Anmerkung moves to the newer Fassung (below) | no | `carryToCurrent` |
| 10. Tell | one inbox row per recipient, after step 8, with its numbers | no | `notifyNewRevision` |

**Caps.** The 40 places per page in `sheet_diff` and the 12 pages in
`revision_items.py` go: they protected an Anmerkung limit that no longer
applies, and a cut list is a silent miss. All pages run, in slices of 12, with
a sanity bound of 400 changes per page. `MIN_CHANGE_MM = 4.0` stays until the
small-symbol cases measure it.

**Speed.** A pair of up to 12 pages is ready within 3 minutes (p95) of the
newer Fassung becoming readable. A page that runs past 45 s fails as
`too_heavy` with that reason, never silently; the Schulbau sheets on dev
(`b231ea72`, `134b2ac2`) are the stress case.

### The verdict and the carry

On arrival every open Anmerkung of the older Fassung moves to the newer one,
by itself, as a carry by the job's person, with „Rückgängig“ on the row:

- the pin moves to the verdict's place only where the comparison is sure;
  otherwise it keeps its share of the page and the row says „Ort nicht
  nachgeprüft“;
- the only verdict shown is „sieht erledigt aus“, on the row and on the change
  card; the others (moved, unchanged, look) are stored and not shown;
- „sieht erledigt aus“ stays hidden until the eval holds 0 of it on work not
  done;
- a person presses erledigt; no holder changes on a verdict;
- `revision_comparisons.answers` already stores `placed`, for the pair it
  compared. The carry uses it only when the Anmerkung lands on that pair's newer
  Fassung; when it crosses further links (B to D, because D was linked before
  the carry ran), it keeps its share of the page and says „Ort nicht
  nachgeprüft“ until the C to D comparison places it. Nothing asks the recheck
  again.

### Telling people

**The inbox row** (`document.new_revision`) is written after the comparison,
so it says what it found: „Anna Berger hat Index C von „A-101 Grundriss EG“
hochgeladen · 4 Änderungen, 1 Brandschutz · 1 Ihrer Anmerkungen sieht erledigt
aus“. If the comparison has not finished within 10 minutes, the row is written
without numbers and says so. Its action opens the view with the list open
(`?review=1&changes=1`), and so does the row `document.fire_rating_changed`.

**Mail, in two cases**, each a new inbox type with the policy
`{ send: 'if-unread', afterMinutes: 60 }`, as `agent.work_failed` has:

1. `document.fire_rating_changed`: „Index C von „A-101 Grundriss EG“: 1
   Änderung an einer Brandschutzklasse“;
2. `annotation.looks_done`: „Ihre Anmerkung 7 „Badtür auf 90 cm verbreitern“
   sieht in Index C erledigt aus“.

„Unread“ is the inbox row's `readAt`, still empty after 60 minutes; there is
no „Gesehen“. Opening that Fassung in the workspace marks the person's rows
about it read (`document.new_revision`, `document.fire_rating_changed`;
`markRevisionReadFor`, `bff/inbox/inbox-mutations.ts`), as opening a
conversation does; a row on one of its Anmerkungen is read where that
Anmerkung is opened. `isEmailDue`
(`bff/inbox/delivery.ts`) already decides when; what is missing is the one
`InboxEmailSender` implementation, since no mail is sent today.

### Data

- **`revision_changes`**, new: `id`, `organization_id`, `comparison_id`,
  `found_at` (unique with the comparison), `newer_box`, `older_box`, `kind`
  (`added`, `removed`, `changed`, `moved`, `markup`), `figures` (up to three
  `{kind, before, after}`), `guard` (`fire_rating`, `level`, `dimension`, null),
  `area`, `words`, `words_by` (`rule`, `model`), `move`, `annotation_id` (the
  open Anmerkung it is evidence for), `declared_row`, `from_annotation_id` (the
  old row it was migrated from).
- **`revision_comparisons`**, kept per page pair, gains `older_page` (pages
  pair by drawing number, not by index) and `declared` (the Vermerke with
  their state `found`, `not_found`, `elsewhere`, `unread`). Its `matrix` lays
  the older page on the newer one.
- **The marks** need nothing stored beyond these: the patch is `newer_box` and
  `words`; the change itself is the older page's ink inside `older_box`, drawn
  through the comparison's `matrix`. `revision-changes-get` returns both boxes
  and the matrix, and serves the older page's vectors clipped to the box.
- No seen table, no numbers, no pair table. `annotation_notes` and
  `annotation_bulk_notes` are dropped at contract
  ([the migration](anmerkungen.md#the-migration)).

### Operations

| Operation | Does |
|---|---|
| `revision-changes-get` | the list: what it was compared with, the changes, the unmatched Vermerke, the sheets that came or went, the state per page |
| `revision-change-align` | aligns a page by two picked points, as today |
| `document-revision-link-set` | links the Fassung, as today; the comparison runs on it |

`revision-change-note` retires with „Gesehen“.

### Events and traces

| Event | Answers |
|---|---|
| `revision_compared_on_arrival` (pages, aligned, failed, changes, guarded, declared, declared not found, asked, ms, engine version) | does it run, how often it fails, how fast |
| `revision_change_opened` (guard, from: list, mark, inbox, mail) | do people look, from where |
| `revision_change_annotated` (guard, kind) | which changes become issues |
| `annotation_carried` gains `verdict` and `place` | does the carry land |

Langfuse: a `revision-changes` trace per comparison with a span per page; the
decision slots `revision:triage`, `revision:verdict` and `revision:declared`;
the score `revision-verdict-agreed` when a person settles a carried Anmerkung.

## What is cut

- „Gesehen“ and „Alle gesehen“, the sections Mit/Ohne Anfrage, and the summary
  line.
- Revision clouds, red or drawn as a drafter draws them: the patch says what
  changed, and red stays for Brandschutz.
- Marks on an older Fassung, and on a page past 15 % changed.
- The Fassungen section opening itself on a suggestion: the one line on the plan
  asks instead.
- Numbers on changes, and the per-pair numbering that ate the sheet's
  Anmerkung numbers (`sheetNumberFloor`). Until the contract a `change` row
  still needs a number; it takes one from 1,000,001, which no list shows
  ([numbers](anmerkungen.md#the-migration)).
- The overlay modes: Überlagert, Wischen, „Halten: B“.
- Comparing against an earlier, non-adjacent Fassung (0 compares in 90 days).
- Comparing a suggested pair before anyone links it.
- The file list's hint („Index C · 3 Änderungen“).
- Vision on scans, the vision notice and the on-demand triage.
- „Eingearbeitet“ as a model's verdict, „Gilt weiter“, and the section „Mit
  Anfrage“.
- From the earlier design, never built: `revision_pairs`,
  `revision_change_seen`, `revision_asked`, `revision_declared`, the
  `revision-changes-compare`, `revision-changes-rerun` and
  `revision-suggestion-get` operations.

## What brings a cut back

| Cut | Signal that brings it back |
|---|---|
| An overlay mode | at least 20 % of opened change cards are followed within a minute by a zoom on the same place in both Fassungen |
| Comparing against an earlier Fassung | at least 10 chat questions a month comparing two Fassungen that are not adjacent |
| Change numbers | „Änderung 3“ or the like in 20 thread replies or chat questions in 90 days |
| Compare before linking | more than 30 % of uploads with a printed basis for the link stay unlinked after 7 days |
| Vision on scans | a scan eval with a bar met, and scans at least 10 % of new Fassungen |
| Marks on an older Fassung | at least 10 % of change lists are opened on a Fassung that is no longer the newest |
| A „Gesehen“ record | a fire-rating change mailed and still unread after 7 days, more than once a month |

## Edge cases

| Case | What happens |
|---|---|
| Same-name re-upload | this version against the version before; carry in place |
| The link question answered „Nein“ | the line goes and is not asked again for that pair; the upload dialog and Details still link |
| A change too small to read at sheet zoom | its patch stays at least 12 px with the label „△“ |
| Changes closer than a finger at sheet zoom, or a pin beside them | one „△“ for all of them, clear of the pin, listing each in words; a press on one opens it |
| The same file uploaded twice | „Keine Änderung gegenüber Index B gefunden“ |
| A link taken back | the comparison is hidden; carried Anmerkungen stay where they are, each with undo |
| The older Fassung archived or purged | no list; the reason said |
| Either Fassung held in screening | the job waits (ADR-0086) |
| Restricted folder, licensed copy | geometry only, no model step (ADR-0087, ADR-0064) |
| A sheet inserted, removed or reordered in a set | paired by drawing number; „Blatt neu“, „Blatt entfallen“ |
| A wall moved less than 1 mm on paper | not seen as linework; seen when its dimension changed; the list says the floor („erkennt Verschiebungen ab 10 cm“) |
| A dimension chain whose numbers shifted | the existing `on_chain` rule; no false change |
| A freehand ink note added to the PDF | a change „Handnotiz im PDF“ |
| A Planindex row that names another sheet | matched across the set, „auf einem anderen Blatt“ |
| An asked Anmerkung on a sheet that left the set | carried without a place, listed and not drawn, its row saying „Blatt entfallen · Ort nicht nachgeprüft“ ([Anmerkungen](anmerkungen.md#edge-cases)) |
| A delegated Anmerkung | its verdict is stored; it is not carried until the agent hands it back |
| Index D before anyone looked at C | C against D is the list and the marks; B against C stays stored |
| Engine version changes | stored lists are not rerun by themselves |
| A text PDF | no Änderungen; the text diff stays where it is |
| The uploader left the office before the job ran | the job ends quietly, as today |
| Budget spent | the geometry runs; model steps are skipped and the list says so („ohne {productName}-Auswertung“) |

## Proof

„Today“ is the change items (e1) on #2428's committed set · office set, unless
named.

| Measure | Bar | Today |
|---|---|---|
| Guarded changes found | every one | 7/7 · 8/8 |
| Guard named on what was found | every one | 7/7 · **6/8** |
| All changes found | ≥ 95 % | 15/15 · 24/25 (96 %) |
| Title-block change seen, as the declared block | every one | **0/1 · 0/1** (the on-demand compare: 1/1 · 1/1) |
| PDF ink markups | every one | **misses r03** (the on-demand compare finds it) |
| False changes per sheet | ≤ 1; 0 on unchanged re-exports | 0.00; 0 of 5 · 0 of 11 |
| Placed within 10 mm | ≥ 90 % (the carry lands there) | **80 % · 75 %** |
| Changes counted twice, each place counted for the true change nearest it | 0: one change is one row | **1/15** · 0/24 |
| A redrawn page lists nothing | every one | **3 changes on g10** · no redrawn page in the set |
| Sheets paired right in sets with inserted, removed or reordered sheets | every one | no such case in the set; page n to page n fails them by construction |
| Verdict right, four ways (looks done, moved, unchanged, look) | ≥ 95 % | 29/31 · 39/41 on a three-way truth; every miss is a truth `look` that geometry cannot say |
| „Sieht erledigt aus“ where the work was not done | **0**, before it is shown | 2 of 71 |
| Vermerke read, text title blocks | ≥ 95 % | 0 (not read) |
| Vermerk matched to the right change or „nicht gefunden“ | ≥ 90 % | 0 |
| Failed pages named | all, never silent | 0 silent |
| Ready after the Fassung is readable, ≤ 12 pages | p95 ≤ 3 min | unmeasured |
| Time per page | reported | 0.47 s (e1); 7.39 s (the on-demand compare) |
| Model cost per vector pair | ≤ $0.01 | $0 (e1), $0.0001 (the on-demand triage) |
| Online: the person's action agrees with the verdict | ≥ 90 % once 50 settlements exist | no data |
| Uploads with a likely predecessor that get linked | ≥ 30 % within 60 days of the line | 0 of 1,518, both offers live |
| Changes looked at: opens of the list or a mark per open of a newest Fassung with changes (`revision_change_opened`) | reported; below 20 % after 60 days, the chip's wording is checked | 0 compares in 90 days |
| First-day task 1 („find what changed and send a correction back“) | every tester without help, fewer steps than today | not run |

**Next eval steps on #2428.**

1. Fix the generator path with #2426 (`tests/fixtures/plan_checks/generate_fixture.py` moves).
2. A four-way verdict truth, with adversarial asks: the place changed, but not
   as asked („Tür verbreitern“ while the door moved).
3. Planindex truth in `truth.json`: each pair's revision-table rows and the
   change each names, including a row without a change and a change without a
   row.
4. Sets: the ArchiCAD office plan with a sheet inserted, one removed, two
   swapped; a 24-sheet set from the generator.
5. Small symbols for `MIN_CHANGE_MM`: a socket, a smoke detector, a floor drain
   at 1:100 and 1:50.
6. One AutoCAD export whose title-block text is SHX linework.
7. 30 real pairs from at least 3 pilot offices, labelled by hand, each with the
   Anmerkungen the office really set (today 3).
8. The heavy sheets for time per page.

**Running real pairs on dev.** #2428 typed base64 through the MCP door, and 4
of 9 transcriptions broke a file. Two layers instead:

- The engine in process against dev's models, traced to dev Langfuse with the
  tag `eval:revision-diff` and the pair's name; CI runs the same with recorded
  decisions.
- End to end on deployed dev by a script, never by typing: a dedicated eval
  user in a dev eval organization creates a project, uploads both PDFs through
  the browser's multipart route (the newer as a Fassung of the older), checks
  each digest, waits for the job, reads `revision-changes-get` and scores with
  the same `score.py`. It runs before and after every engine change, like the
  knowledge golden run.

**Assumptions to verify.** Austrian title blocks carry a revision table with
Index, Datum, Änderung and Name (read 20 pilot sheets); AutoCAD offices often
print it in SHX fonts (count text-less title blocks on dev); consultant sets
run 24 to 60 sheets (page counts of filed mail attachments).
