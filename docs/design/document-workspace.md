# The document workspace

Status: accepted, 2026-12-10, as [ADR-0218](../adr/0218-a-document-opens-into-a-workspace-of-four-objects-and-only-the-anmerkung-is-an-issue.md).
Replaces the review as one list of Anmerkungen („Prüfansicht“,
`apps/workspace/ui/features/documents/components/review/document-review.tsx`).

A document opens into its workspace: the page in the middle, one panel beside
it. The panel holds four kinds of things, each its own object with its own
shape. Only one of them is an issue. Each can become one with a click, and that
link is how the four stay in one place without wearing one shape.

Nothing in it is taught. There is no legend, no tour, no „So funktioniert“
dialog and no intro of the keys. Each behaviour below names what makes it
explain itself.

## The four objects

| Object | The question it answers | Made by | Ends | Is not |
|---|---|---|---|---|
| **Anmerkung** (issue) | What has to be settled, and whose move is it? | a person, or the agent in triage | resolved or dismissed | a number, a fact read off the plan, a difference between revisions |
| **Raum** | Which rooms does the plan hold, and how large are they? | read from the plan when it opens; a person corrects | never; it is what the plan says, at its Fassung | an issue; a person's measurement |
| **Maß** | What did I measure or count? | a person | deleted by its author | an issue; a room |
| **Änderung** | What did this Fassung do, and was it asked for? | read when a new Fassung arrives | seen by each person, or turned into an Anmerkung | an issue until someone makes it one |

A question to the agent is not a fifth object. It is an Anmerkung that starts
private („Nur für Sie“) and is shared with one click (below, „Asking the agent“).

### How they connect

| From | To | How a person meets it |
|---|---|---|
| Raum, Maß, Änderung | Anmerkung | „Anmerkung setzen“ on the row or the selection: the Anmerkung opens at that place with the fact as its first line („1.05 Zimmer: 13,10 m², Fenster 1,20 m²“) and keeps a link back; the row shows the Anmerkung's number |
| Änderung | Anmerkung of the earlier Fassung | the verdict on each asked Anmerkung: „Eingearbeitet“, „Hier nichts geändert“, „Anderswo geändert“, „Bitte ansehen“ |
| Änderung | Raum, Maß | a room or a measurement whose walls or points the Fassung moved says „Wände geändert“ and names the change |
| Anything selected | the agent | „{productName} fragen“ on the selection: the thread knows the object (the room's number, name and area; the change's before and after), not only a box |

Each link is stored on the object that points (`about: {kind, id}` on the
Anmerkung, `change_id` on the room), so every list can show what points at it
without a search.

## Select, then act

The page does one thing on a click: select what is under the pointer. Hover
shows it first (the room lights up, the symbol, the pin, the change). Each
selection shows a small bar at the selection with what can be done with it,
and the panel turns to that object's tab with its row in view.

| Gesture | Selects | The bar offers |
|---|---|---|
| Drag on empty paper | a free shape (the lasso) | „{productName} fragen“ · „Anmerkung“ · „Hier zählen“ |
| Click a room | the room | „{productName} fragen“ · „Anmerkung“ · „Teilen“ · „Umbenennen“; „An der Tür teilen“ when the outline holds two room stamps |
| Click a symbol | the symbol | „Alle gleichen zählen“ · „{productName} fragen“ |
| Click a pin, a measurement, a change | that object | its own actions (below) |
| Shift-click a second room | both | „Zusammenfügen“ |

Two tools stay for speed, both in the bottom bar and on a key: **Anmerkung**
(C, each click sets a pin) and **Messen** (M, each click sets a point; a closed
shape is an area). Everything else starts from a selection.

*What makes it explain itself:* the bar names every action where the person is
looking, and the panel following the selection teaches the tabs by use. The
precedent is the selection bar of Google Docs and Notion („Kommentar“,
„KI fragen“).

The panel's tabs appear only when they have something: Räume once rooms were
read, Änderungen once an earlier Fassung exists, Maße once something was
measured. Anmerkungen is always there.

## Asking the agent

One gesture: select (drag a lasso, or click an object) and choose „{productName}
fragen“, or press Enter. A composer opens at the place with the agent as the
addressee. The question and the answer are a thread at that place, the same
thread an Anmerkung has.

- **Private until shared.** The thread is „Nur für Sie“, visibly. „Mit allen
  teilen“ makes it an Anmerkung of the review with the whole exchange and its
  sources. Nothing is copied or adopted.
- **Whole document.** The composer at the foot of the Anmerkungen tab asks
  without a place. „Plan prüfen“ is a suggested question there.
- **In a shared Anmerkung**, @{productName} or the agent chip in a reply: the agent
  answers in that thread for everyone. One runner, the server's wake job.
- **What the agent receives:** the lasso's shape (its crop, the outside dimmed),
  the selected object's facts, and the thread so far.

What goes: cursor chat (nothing in it reaches the agent, and its button is
labelled „{productName} fragen“ on a non-drawing document), the answer card that lives
only in the browser, „Als Anmerkung behalten“ and „In den Verlauf übernehmen“,
and five of the six entry points to the same ask. Today the lasso is a
rectangle (`CanvasAskRegion`, `hooks/use-canvas-ask.ts:24`), and the agent sees
neither the thread (only if it calls `canvas__marks`) nor which room was
clicked (`askRoom` sends a bounding box).

## Anmerkungen

The list stays grouped by whose move it is (ADR-0210): „Bei Ihnen“, then each
person. The round, the meeting and guests live in this tab, because they work
on Anmerkungen only. The person's private questions are a group of their own at
the end, „Ihre Fragen“, seen by nobody else.

What leaves the list: changes (to Änderungen), measurements, kept rooms and
kept counts (to Räume and Maße), and the findings filter (with Abgleich).

## Änderungen

When a new Fassung arrives, the tab answers three questions, in this order, and
its summary line says all three: „1 von 2 Anmerkungen erledigt · 3 Änderungen
ohne Anfrage · 1 Vermerk nicht gefunden“.

1. **Angefragt.** Each Anmerkung that was open on the earlier Fassung, with its
   verdict: „Eingearbeitet“ (changed there, and what changed matches the ask),
   „Hier nichts geändert“, „Anderswo geändert“ (the pin moved with it), „Bitte
   ansehen“. One click: „Erledigt“ resolves it, „Zurück an Anna“ sends it back.
   The Anmerkung moves to the new Fassung at the place the comparison found.
2. **Ohne Anfrage.** What changed that no Anmerkung asked for and the Planindex
   does not name. Guarded changes first (fire rating, levels, dimensions), each
   on its own; the rest can be seen together by area. Each: „Gesehen“ (per
   person) or „Anmerkung setzen“.
3. **Im Planindex vermerkt.** The lines of the title block's revision table
   („C · 05.12. · Tür Bad verbreitert“), each matched to a change: „gefunden“
   or „im Plan nicht gefunden“.

On the page: „Fassung B | Überlagert | Fassung C“, the overlay in two inks with
the key under it; hold B to see the earlier page, swipe to compare. A click on a
change shows its before and after.

A page that cannot be aligned still shows the overlay, says so („Ausrichtung
unsicher“), offers „An zwei Achspunkten ausrichten“, and still lists the asked
Anmerkungen for a look by eye. One page that fails never fails the others.

**One engine.** Three engines compare Fassungen today and each puts its result
somewhere else: the geometry diff that writes change items
(`packages/agent/src/agent/knowledge/revision_items.py`), the on-demand
„Vergleichen“ with a model triage that stores nothing
(`/api/documents/[id]/revision-compare`), and the vision notice that proposes
Anmerkungen (ADR-0130, flag `revision-suggestions`, on in Production). The
workspace keeps the geometry diff, adds the model only to word a change and to
decide a disputed place, and the vision model only for a scan. The other two
retire.

**Measured before it ships.** [`evals/revision-diff`](../../evals/revision-diff/README.md)
holds pairs of Fassungen with their true changes and asked Anmerkungen. It
measures, per engine:
- recall of changes and of guarded changes;
- false changes per sheet, and on re-exports with no change;
- place accuracy and the verdicts;
- failed alignments, seconds per page and model cost.

The committed pairs are written into copies of our generator's plan. Office
plans and real pairs on dev stay outside the repository. The bars are:
- every guarded change found;
- at least 95 % of all changes found;
- at most one false change per sheet, and none on a re-export;
- at least 95 % of verdicts right;
- no failed alignment left silent.

The first measurement (December 2026):
- The geometry diff behind change items and „Vergleichen“ meets every bar on
  the committed set and on 31 office pairs.
- The change items miss the title-block line and a hand-drawn markup.
- They name the guard on 6 of 8 guarded office changes.
- The vision notice proposed nothing on six generator pairs, each linked in a
  project of its own. It proposed six marks on the one real office pair where
  it spoke.

What is broken today and goes with it: the verdict on asked Anmerkungen is
computed but neither the carry nor the list uses it; the `placed` answer is
stored and read by nothing; „Neu platzieren“ never appears (`ball-row.tsx:131`
passes no `onPlaceAgain`); the page cap is 40 changes in `sheet_diff.py:28`
against 60 in `revisions.md`; the title block reading keeps only the code and
the date (`bff/documents/title-block-reading.ts`).

## Räume

Rooms are read when a drawing page opens and **stored per Fassung**, so the
list is the record: there is no „Behalten“ step, no kept copy and no duplicate.

| Column | Comes from |
|---|---|
| Nr., Raum | the room stamp; edited in the cell |
| Fläche | measured from the outline at the page's scale; „≈“ until the scale is confirmed |
| Umfang | measured |

A sum row closes the table; „Als Excel“ exports it.

**A person corrects on the page**, through the selection bar:

| Correction | Gesture |
|---|---|
| Split | „Teilen“, then a line across the room, snapping to wall faces and door jambs; offered directly as „An der Tür teilen“ when the outline holds two stamps |
| Merge | shift-click two rooms, „Zusammenfügen“ |
| Move a corner | drag it; it snaps to the wall's face |
| Add a room | click inside an area nothing claimed, „Raum hier“ |
| Remove | „Kein Raum“ for a shaft, a void, the outside |
| What counts | where the outline is a judgement (a niche, piers, an open end), the row offers both areas: „mit Nische 13,10 m² · ohne 12,64 m²“ |

A correction is stored as a change to the room with who made it. On the next
Fassung the rooms are read again and each correction is applied again where its
walls did not change. Where they did, the room says „Wände geändert“ and links
the change.

**Scale, asked once.** The tab's head says the scale once: „Maßstab 1:100
geschätzt“ with „Bestätigen“. Where the stamps print areas and they agree with
the measured ones, it says so: „Passt zu 7 von 7 Raumstempeln“. Confirming is
the person's calibration (ADR-0183), with that evidence beside it.

What changes underneath: the rooms come from the wall reader (recognising
walls as pairs of face lines) rather than line weight, which merges rooms
across thin partitions today; the detection returns its judgements and its
reading, which the UI expects and never receives (`reading` in
`bff/drawing-tape/wire.ts`; judgements only from a single click in Room mode).

## Maße

A Maß is a named quantity: a label the person gives („Fassade Nord“,
„Steckdosen“), its kind (Länge, Fläche, Stück), its geometry, and a value the
geometry and the current scale give. The value is never frozen: confirming the
scale later turns „≈ 18,4 m“ into „18,42 m“.

- **Edit in place.** Select it and drag its points; rename it in its row.
- **A count keeps its hits.** Reopened, it shows every hit; a click on a hit
  takes it out, a click on a missed symbol adds it. „Zu prüfen“ hits come
  first. The example, the scope and the words it was asked with are kept.
- **One label, one total.** „Steckdosen“ on three sheets is one row with its
  sum and the sheets it comes from. Totals count the current Fassung only.
- **A new Fassung** carries a Maß whose geometry is unchanged, and offers
  „Neu zählen“ for a count, with the same example and scope.
- „Als Excel“: label, value, unit, sheets, scale.

## What goes

- **Abgleich** (plan checks), entirely, code and data: `ui/features/plan-checks`,
  `bff/plan-checks`, its routes and MCP operations, the agent's card and
  skill, „Abgleichen“ in Dateien and the review, the `plan_check_*` tables and
  the Anmerkungen that were a plan check's findings.
- **The room schedule check** („Mit Raumbuch abgleichen“), entirely: the
  panel, the picker, `project-room-schedule-compare`, and the readers behind it
  in `packages/agent/src/agent/drawings/` that nothing else uses.
- Cursor chat; the legend that opens itself on the first visit; „So
  funktioniert ein Planlauf“; the intro of the tools.
- The header's „{productName} prüfen lassen“ and its copy in ⋯; the ⋯ entries
  „Räume erkennen“ and „Vergleichen mit …“; „Behalten“ and „Alle behalten“
  for rooms.
- The header keeps: close, name, „Fassung ▾“, the faces, „Einladen“, and ⋯
  with export, link and window.

## Data

| Table | Holds | Replaces |
|---|---|---|
| `document_rooms` | Fassung, page, outline, number, name, measured and printed area, perimeter, provenance, judgement chosen, who corrected it | kept rooms as polygon `hint` Anmerkungen (`drawing-tape/kept-rooms.ts:37`) |
| `document_quantities` | Fassung, page, label, kind, points or hits, the count's example and scope, author | measurements as Anmerkungen of shape `line`, `path`, `polygon`; counts as `hint` Anmerkungen with the text „{label}: {count}“ |
| `revision_changes`, `revision_change_seen` | the change, its guard, before and after, its place on both Fassungen; who saw it | `document_annotations` of kind `change` and `annotation_notes` |
| `document_annotations.about` | what an Anmerkung points at besides its place | nothing |
| `document_annotations` visibility „Nur für Sie“ | the private thread of a question | the answer card and the per-document conversation as the only record |

Each moves by expand, switch, contract.

## Code shape

`document-review.tsx` mounts every feature in one component. The workspace is
a shell that knows a page, a selection and a panel, and one module per object
that the shell asks the same five things:

```ts
interface WorkspaceObject<Item> {
  tab: { label: string; count: number; shown: boolean }
  List: ComponentType            // the tab's body
  PageLayer: ComponentType<{ page: number }>
  hit(page: number, at: PagePoint): Item | null   // what a hover or a click selects
  actions(item: Item): SelectionAction[]          // the selection bar
}
```

„Anmerkung setzen“ is one action every module offers through one function of
the Anmerkungen module, which writes `about`. A module owns its table, its BFF
folder (`bff/rooms/`, `bff/quantities/`, `bff/revision-changes/`, the existing
`bff/annotations/`), its tab and its layer, and reads no other module's rows.

## Order of work

1. Delete Abgleich and the room schedule check.
2. The shell: tabs, select then act, the one way to ask; cursor chat, the
   legend, the dialog and the intro go.
3. Änderungen: the eval of real pairs, then one engine, its table, the three
   questions, the carry by verdict.
4. Räume: stored rooms, corrections, the scale asked once; the wall reader
   underneath.
5. Maße: its table, editable geometry, counts that keep their hits, export.

## How it is proven

Every step ships with a measurement before and after, on the same set, and
replaces what it replaces only when it is better on every line of its table.
The first run of each eval states where today stands against the bars.

**Änderungen.** An eval of pairs of Fassungen whose true changes are known:
real vector plans with changes written into a copy (a wall moved, a dimension,
a fire rating, a level, a door added or removed, a room stamp), the same plans
re-exported with nothing changed (reordered content, split lines, a shifted
sheet), and real pairs from offices labelled by hand. Each pair also carries
Anmerkungen that were asked, some done and some not. All three of today's
engines run on it first.

| Measure | Bar |
|---|---|
| guarded changes found (fire rating, level, dimension) | every one |
| all changes found | at least 95 % |
| changes reported that are not there | at most 1 per sheet, 0 on an unchanged re-export |
| verdict on an asked Anmerkung right | at least 95 % |
| pages that fail to align | named with their reason, never silent |

**Räume.** The 17-sheet ground-truth set and the real plans of
[`drawing-measurement-build-spec.md`](../roadmap/drawing-measurement-build-spec.md):
rooms right without a correction, and the actions a wrong room takes to fix.
Bar: at least 95 % right on the real plans, every wrong one fixed in two
actions or fewer.

**The workspace.** Six tasks a person meets on the first day, done with no
word of instruction: find what the new Fassung changed and send a correction
back, ask the agent about a detail, say how large room 1.05 is and fix its
outline, count the sockets, share a question with the round, set an Anmerkung
for a colleague. Run before and after by five people from pilot offices, and
on every change by a browser agent given only the tasks. Bar: every task done
without help by every tester; steps and time per task lower than today on
each task.

## Decided on 2026-12-10

- Abgleich goes, code and data, including the Anmerkungen that were its
  findings.
- The room schedule check goes; Räume has no Raumbuch column.
- `agent-thread-replies` is on for every organization in Production, and has
  been since 2026-11-30.
- The vision notice (`revision-suggestions`) and the on-demand triage retire
  into the one Änderungen engine, once its eval beats each of them.
