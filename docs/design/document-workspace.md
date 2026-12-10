# The document workspace

Status: the shape is accepted, 2026-12-10, as [ADR-0218](../adr/0218-a-document-opens-into-a-workspace-of-four-objects-and-only-the-anmerkung-is-an-issue.md).
The four specs under [`document-workspace/`](document-workspace/) are proposed. They were written on
2026-12-10 from the code, Production numbers and dev runs, and wait on the decisions in
[Open for the owner](#open-for-the-owner).
It replaces the review as one list of Anmerkungen („Prüfansicht“,
`apps/workspace/ui/features/documents/components/review/document-review.tsx`).

A document opens into its workspace: the page in the middle, one panel beside
it. The panel holds four kinds of things, each its own object with its own
shape. Only one of them is an issue. Each can become one with a click, and that
link is how the four stay in one place without wearing one shape.

Nothing in it is taught. There is no legend, no tour, no „So funktioniert“
dialog and no intro of the keys. Each behaviour names what makes it explain
itself, and every number it shows says where it came from.

## The specs

| Spec | What it settles |
|---|---|
| [The frame, and asking the agent](document-workspace/frame-and-ask.md) | the one door into a document, the page view and its speed on dense plans, the panel and its tabs, the selection model, the two tools, Escape, the header, deep links, kinds of document; one way to ask the agent, the private question, the answer on the page, cost and latency |
| [Anmerkungen](document-workspace/anmerkungen.md) | the issue, its thread, whose move it is, proposals and how they are decided, carrying to a new Fassung, the round and guests, private questions, export, the `about` link, and the migration of today's rows |
| [Änderungen](document-workspace/aenderungen.md) | what a new Fassung did: the one engine, linking Fassungen, how a person learns of it, the tab and the page, the Planindex, the cross-document check, the eval |
| [Räume und Maße](document-workspace/raeume-und-masse.md) | rooms stored per Fassung, read by walls and checked by labels, corrections on the page, the scale asked once; the Maß as a named quantity whose value is never frozen, counts that keep their hits |

Each spec has the same parts: the jobs ranked by evidence, today, the design,
data and operations, the agent, edge cases, proof, decisions, and what is not
built and why.

## What the numbers say

Production, `customer_events`, the 90 days to 2026-12-10:

| Fact | Number | What follows for the design |
|---|---|---|
| Documents opened | 477 by 16 people in 4 offices, two thirds of them from a chat card | the workspace is met from chat first, so a chat card opens it in the chat's side pane |
| „Prüfansicht öffnen“ clicked | 4 | a second door is not found: every paged document opens into the workspace |
| Anmerkungen a person set | 2 | design for the first use: nothing may need Anmerkungen to exist before it pays off |
| Uploads against comparisons and carries | 1,726 uploads; 0 `revision_compared`; 0 `annotation_carried` | Änderungen pay off on the upload with nothing prepared, and carrying happens without a press |
| Agent proposals (`hint`) | 97 in 4 offices on about 50 documents, 0 dismissed; acceptance not recorded in PostHog | record the decision first (`annotation_triaged`), then hold every unasked source to a precision |
| Team inbox | 118 uses by 14 people | members already look in the inbox; mail only where a missed message costs money |

On dev, an ask about a place cost $0.10 to $0.12 and took 13 to 53 s (two
traces). A chat turn cost $0.019 and took 10.5 s. The two generations of an ask
wrote the cache twice and read it never.

Three engines compare Fassungen today. PR #2428 measured them on a committed set
of generated pairs and on an office set:

| Engine | Changes found | Guarded changes | Verdicts on asked Anmerkungen | False changes | What it misses |
|---|---|---|---|---|---|
| change items (geometry, `revision_items.py`) | 15/15 · 24/25 | 7/7 · 8/8, guard named 7/7 · 6/8 | 29/30 · 39/41 | 0 | the title block, PDF ink markups |
| on-demand compare (`revision_geometry` and a model triage) | 15/15 · 25/25 | no guard | none | — | stores nothing; 7.39 s a page |
| vision notice (ADR-0130) | **0/7** | 0/4 | none | — | everything on vector plans |

The on-demand compare's geometry finds a superset of the change items' places:
its two extra readers (the title block, ink markups) are exactly what the change
items miss. The one engine is the change items' pipeline with those two readers
added ([Änderungen §3.2](document-workspace/aenderungen.md#32-the-engine-one-pipeline-two-triggers)).

## How it is built

Three layers, built from the bottom. The person sees only the top one, and the
top is the target. Foundations set the order of work, and the experience sets
what the work is for.

| Layer | What it holds | The rule it keeps |
|---|---|---|
| **The experience** | the page, the selection bar, the panel, the thread, the overlay | every action named where the person looks; every number explained one click away; every state designed; the motion and the planes of [`design-language.md`](design-language.md) |
| **The engines, measured** | the Änderungen pipeline, the room reader, the count, the agent's answer about a place | each ships only when it beats today on every line of its eval, and each number it reports carries its run count, its spread and what limits it |
| **The data model** | one table per object, `about` as typed foreign keys, rooms and changes stored per Fassung, `visibility` on the Anmerkung | a wrong state cannot be stored: an Anmerkung points at one object at most (`num_nonnulls(…) <= 1`), a private question has no number, a deleted Maß leaves its label and no dangling id |

Each slice of work cuts through all three. A slice that stores rooms also shows
them, finished, on the page. Nothing reaches a person half-drawn.

### Everything explainable

A person can ask „woher kommt das?“ of anything on the screen and get the answer
in one click, in the office's words. The explanation is never a help text. It is
the evidence itself.

| What is shown | The click shows | Spec |
|---|---|---|
| a room's area, „13,10 m²“ | the outline on the page, the scale and its evidence („Maßstab 1:100 · passt zu 7 von 7 Raumstempeln“), the interval („13,06 bis 13,14 m²“), the judgements („mit Nische“) | [Räume A.3.3–A.3.5](document-workspace/raeume-und-masse.md#a33-reading-every-state) |
| a scale, „1:100 geschätzt“ | the dimensions and stamps that agree or disagree, and „Bestätigen“ | [Räume A.3.4](document-workspace/raeume-und-masse.md#a34-the-scale-asked-once-with-evidence) |
| a count, „Steckdosen 14“ | every hit on the page, the unsure ones first under „Zu prüfen“, the example and the scope it was asked with | [Maße B.3](document-workspace/raeume-und-masse.md#b3-design) |
| a measured length, „≈ 18,4 m“ | its points, and that the „≈“ goes once the scale is confirmed | [Maße B.3](document-workspace/raeume-und-masse.md#b3-design) |
| a change, „Wand Küche/Bad: REI 30, war REI 60“ | before and after side by side, the overlay at its place, and why it is guarded | [Änderungen §3.6](document-workspace/aenderungen.md#36-the-page) |
| a verdict, „Sieht erledigt aus“ | the Anmerkung's text beside the two crops and what the comparison saw there | [Änderungen §3.5](document-workspace/aenderungen.md#35-the-tab) |
| a carried Anmerkung | from where to where it moved, why, and „Rückgängig“ | [Anmerkungen §3.6](document-workspace/anmerkungen.md#36-carrying-to-a-new-fassung) |
| a Planindex line, „im Plan nicht gefunden“ | the line as printed, and the changes it was held against | [Änderungen §3.11](document-workspace/aenderungen.md#311-multi-page-sets-and-the-title-block-together) |
| an agent's answer | numbered places on the page and its sources, each opening where it was read | [Asking B3.4](document-workspace/frame-and-ask.md#b34-the-answer-on-the-page) |
| an agent's proposal | its basis („Vorschlag von {productName} · {basis}“), and what was set aside before („3 früher verworfene Vorschläge nicht erneut gezeigt · Anzeigen“) | [Anmerkungen §3.5](document-workspace/anmerkungen.md#35-the-agents-proposals) |
| a failure („Ausrichtung unsicher“, „Seite zu dicht“) | the reason and the one action that helps („An zwei Achspunkten ausrichten“) | [Änderungen §3.7](document-workspace/aenderungen.md#37-every-state) |

Whatever acts on its own says what it did, and the person can undo it: the
carry, a correction applied again on a new Fassung, the scale carried to the
next Fassung.

### Stunning, as a gate

„Stunning“ is held to the rubric of
[Reviewing a reworked surface](design-language.md#reviewing-a-reworked-surface).
That rubric took Dateien from 5 to 10. A reviewer who sees only the
screenshots scores the eight lines, 0 to 10. They cover the six first-day
tasks, light and dark, at desk and tablet width. A slice merges at 9 or more on
every line.

The bars the screenshots cannot show:

| What | Bar | From |
|---|---|---|
| First paint of a page | p75 ≤ 1.5 s; ≤ 4 s on the 500k-segment Schulbau sheet | [Frame A7](document-workspace/frame-and-ask.md#a7-proof) |
| Zoom repaint | p75 ≤ 400 ms; ≤ 1.2 s on the densest decile | the same |
| Hover to highlight | within one frame; nothing on the page moves the layout | |
| Motion | the tokens of the motion vocabulary only, with no literal duration or curve; exits one step shorter than their entrance | [`design-language.md`](design-language.md#motion-vocabulary) |
| First sign that the agent works | p75 ≤ 2 s | [Asking B7](document-workspace/frame-and-ask.md#b7-proof) |
| Every state | each object's state table drawn and captured: empty, reading, partial, failed, offline, someone else editing | each spec's „Every state“ |
| Touch | no target under 44 px; a loupe under a dragged corner | [Räume A.3.10](document-workspace/raeume-und-masse.md#a310-people-and-devices) |

A clickable prototype is built in throwaway HTML before slice 2, from these
specs and the design language. It is judged on the same rubric. Production code
starts from it, not from the specs alone.

## The four objects

| Object | The question it answers | Made by | Ends | Is not |
|---|---|---|---|---|
| **Anmerkung** (issue) | What has to be settled, and whose move is it? | a person, or the agent in triage | resolved or dismissed | a number, a fact read off the plan, a difference between revisions |
| **Raum** | Which rooms does the plan hold, and how large are they? | read from the plan when it opens; a person corrects | never; it is what the plan says, at its Fassung | an issue; a person's measurement |
| **Maß** | What did I measure or count? | a person, or the agent when asked | deleted by its author | an issue; a room |
| **Änderung** | What did this Fassung do, and was it asked for? | read when a new Fassung arrives | seen by each person, or turned into an Anmerkung | an issue until someone makes it one |

A question to the agent is not a fifth object. It is an Anmerkung that starts
private („Nur für Sie“) and is shared with one click (below, „Asking the agent“).

### How they connect

| From | To | How a person meets it |
|---|---|---|
| Raum, Maß, Änderung | Anmerkung | „Anmerkung setzen“ on the row or the selection: the Anmerkung opens at that place with the fact as its first line („1.05 Zimmer: 13,10 m²“) and keeps a link back; the row shows the Anmerkung's number |
| Änderung | Anmerkung of the earlier Fassung | the verdict on each asked Anmerkung: „Sieht erledigt aus“, „Hier nichts geändert“, „Anderswo geändert“, „Bitte ansehen“ |
| Änderung | Raum | a room whose walls the Fassung moved says „Wände geändert · Änderung 1“; its row shows „12,64 m² · war 13,10 m²“. A changed area is not an Änderung of its own: the change is the wall |
| Änderung | Maß | a Maß whose points a change touches says „geändert · Änderung 1“ and offers „Neu messen“; a count offers „Neu zählen“ |
| Anything selected | the agent | „{productName} fragen“ on the selection: the thread knows the object (the room's number, name and area; the change's before and after), not only a box |

The link is stored on the object that points. The Anmerkung holds three typed
foreign keys, `about_room_id`, `about_quantity_id` and `about_change_id`, at most
one set. A polymorphic `{kind, id}` cannot carry a foreign key, and a deleted Maß
would leave a dangling link. The room holds `change_id`. Each module reads its
own rows, and Räume and Maße learn of a change only through
`changesTouching(pairId, page, box)` of the Änderungen module.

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
| Click a pin, a measurement, a change | that object | its own actions |
| Shift-click a second room | both | „Zusammenfügen“ |

Panning is the wheel, space-drag, the middle button or two fingers. No drag pans
today, so making a drag the lasso breaks no habit. Escape steps back one level
and stops at „nothing selected“. It never closes the workspace. Two tools stay
for speed, both in the bottom bar and on a key: **Anmerkung** (C, each click
sets a pin) and **Messen** (M, each click sets a point; a closed shape is an
area). Everything else starts from a selection.

*What makes it explain itself:* the bar names every action where the person is
looking, and the panel following the selection teaches the tabs by use. The
precedent is the selection bar of Google Docs and Notion („Kommentar“,
„KI fragen“).

The panel's tabs appear only when they have something: Räume once rooms were
read, Änderungen once an earlier Fassung exists, Maße once something was
measured. Anmerkungen is always there.

Detail, including the dense-plan reader and the kinds of document:
[the frame](document-workspace/frame-and-ask.md#a3-design).

## Asking the agent

One gesture: select (drag a lasso, or click an object) and choose „{productName}
fragen“, or press Enter. A composer opens at the place with the agent as the
addressee. The question and the answer are a thread at that place, the same
thread an Anmerkung has.

- **Private until shared.** The thread is „Nur für Sie“, visibly. „Mit allen
  teilen“ makes it an Anmerkung of the office with the whole exchange and its
  sources, and only then does it get a number. Nothing is copied or adopted. A
  shared question cannot be made private again.
- **Whole document.** The composer at the foot of the Anmerkungen tab asks
  without a place. „Plan prüfen“ is a suggested question there.
- **In a shared Anmerkung**, @{productName} or the agent chip in a reply: the
  agent answers in that thread for everyone. One runner, the server's wake job,
  one turn at a time per Anmerkung.
- **What the agent receives:** the lasso's polygon and its crop with the outside
  dimmed, attached to the first model call; the selected object's facts; the
  thread so far.
- **The answer** marks its places on the page with numbers and cites its
  sources. Proposals it makes inside a private question stay private until
  taken.
- **It never** opens a private thread unasked, closes an Anmerkung, or shares a
  question.

What goes: cursor chat (nothing in it reaches the agent), the answer card that
lives only in the browser, „Als Anmerkung behalten“ and „In den Verlauf
übernehmen“, and five of the six entry points to the same ask.

Detail: [asking the agent](document-workspace/frame-and-ask.md#part-b-asking-the-agent).

## Anmerkungen

The list stays grouped by whose move it is (ADR-0210): „Bei Ihnen“, then each
person. A new Anmerkung is held by its raiser until it is handed on. A proposal
is held by the person who asked or uploaded, not by everyone who may decide.
Proposals stand at the top as „Von {productName} vorgeschlagen“ with „Übernehmen“
and one „Verwerfen ▾“ whose reason is remembered: „Hier nicht relevant“,
„Gewollt so“, „Mit dem Bauherrn abgestimmt“, „Stimmt nicht“. What was set
aside is not raised again.

Every unasked source of proposals keeps a precision of at least 50 % („Stimmt
nicht“ against decided) over 50 decisions. Below it, the source stops proposing
and only notes in the document's Info.

The round, the meeting and guests stay in this tab, behind their flags. The
person's private questions are a group of their own at the end, „Ihre Fragen“,
seen by nobody else. Export adds a marked PDF and Excel to the Protokoll, for a
consultant without an account and for the Bauherr.

What leaves the list: changes (to Änderungen), measurements and kept rooms (to
Räume and Maße), and the findings filter (with Abgleich). Counts kept before
the switch stay, because nothing stored tells them from a typed hint.

Detail, with every reader that must apply the private predicate and the
migration of today's rows: [Anmerkungen](document-workspace/anmerkungen.md).

## Änderungen

When a new Fassung arrives, the tab answers three questions, in this order, and
its summary line says all three: „1 von 2 Anmerkungen sieht erledigt aus · 3
Änderungen ohne Anfrage, 1 an einer Brandschutzklasse · Planindex: 1 Vermerk
nicht gefunden“.

1. **Angefragt.** Each Anmerkung that was open on the earlier Fassung, with its
   verdict: „Sieht erledigt aus“, „Hier nichts geändert“, „Anderswo geändert“,
   „Bitte ansehen“. The words are the site photo's: a model's reading claims no
   more than it saw. „Erledigt“ is always a person's click, and „Zurück an Anna“
   sends it back.
2. **Ohne Anfrage.** What changed that no Anmerkung asked for and the Planindex
   does not name. Guarded changes first (fire rating, levels, dimensions), each
   on its own; the rest can be seen together by area. Each: „Gesehen“ (per
   person, with the faces of who has seen it) or „Anmerkung setzen“.
3. **Im Planindex vermerkt.** The lines of the title block's revision table
   („C · 05.12. · Tür Bad verbreitert“), each matched to a change: „gefunden“
   or „im Plan nicht gefunden“.

**Carrying happens on arrival.** Every open asked Anmerkung moves to the new
Fassung on its own, with „Rückgängig“ per row. Its pin moves only where the
place is sure. Until the verdict eval reaches its bar, a verdict is shown but
hands nothing on. That bar is 95 % right and no „Sieht erledigt aus“ on what
was not done.

**One engine, two triggers.** It runs on arrival and on demand (against any
earlier Fassung of the chain), and it writes one set of tables. The geometry
has no model. A small decision model words linework without text, answers the
asked Anmerkungen where the geometry says „changed here“, and matches the
Planindex lines. It never hides a change and never sets a guard. Changes are
numbered per pair, apart from the Anmerkung numbers. A suggested pair is
compared before anyone links it, so „Ist das die nächste Fassung?“ carries its
evidence. Scans show the overlay and „nicht geprüft“ until a scan eval exists.

**How a person learns of it.** The inbox row is written after the comparison
and says what it found. Mail goes in two cases only, when the row is unread
after 60 minutes: a guarded change, or a verdict on the reader's own Anmerkung.
The file list says „Index C · 3 Änderungen“ quietly, and „1 Brandschutz“ until
it is seen. An open document shows „Index D ist da“ and never switches by
itself.

On the page: „Fassung B | Überlagert | Fassung C“, the overlay in two inks with
the key under it; hold B to see the earlier page, swipe to compare. A page that
cannot be aligned says so („Ausrichtung unsicher“), offers „An zwei Achspunkten
ausrichten“, and still lists the asked Anmerkungen for a look by eye. One page
that fails never fails the others.

**The cross-document check on upload goes off.** It proposes Anmerkungen
where a new document contradicts another. It was never measured, and on dev it
read an unlinked earlier Fassung as a contradicting document. It returns as an
asked question on a selected change, „Passt das zu den übrigen Unterlagen?“,
and comes back unasked only after a measured run
([Änderungen §3.12](document-workspace/aenderungen.md#312-the-cross-document-check-where-it-belongs-and-whether-it-earns-its-place)).

Detail, with the pipeline step by step, the tables and the eval:
[Änderungen](document-workspace/aenderungen.md).

## Räume

Rooms are read when a drawing page first opens, and again when a new Fassung of
a document with rooms arrives. They are **stored per Fassung**, so the list is
the record: there is no „Behalten“ step, no kept copy and no duplicate.

| Column | Comes from |
|---|---|
| Nr., Raum, Nutzung | the room stamp; edited in the cell |
| Fläche | measured from the outline at the page's scale, with its interval; „≈“ until the scale is confirmed |
| Umfang | measured |

Sum rows close each group and storey. Balconies, loggias and terraces sit in a
group of their own, outside the sum. „Als Excel“ exports the page, all pages or
the whole project, with real numbers in the cells. No ÖNORM or MRG rule is
applied until the pilot offices' own Flächenaufstellungen have been read.

**The engine.** Two readers run: walls recognised as pairs of face lines, and
line weights. An outline holding exactly one room label is that room; with two
labels it is split along the door between them. Where the two readers give one
label different outlines, the decision model picks between the two outlines
drawn on the page, all of a page's disputes in one call. It never supplies a
number. Under 0.6 sure, both stay and the row says „Zwei Lesarten“.

**A person corrects on the page**, through the selection bar: split
(„An der Tür teilen“ when the outline holds two stamps), merge, move a corner
(it snaps to the wall's face), add („Raum hier“), remove („Kein Raum“), and
choose what counts where the outline is a judgement („mit Nische 13,10 m² ·
ohne 12,64 m²“). A correction belongs to the document and records who made it.
On the next Fassung it is applied again only where its premise holds (the same
label, the walls within 2 cm). Where the walls changed, the room says „Wände
geändert“ and links the change.

**Scale, asked once.** The tab's head says it once: „Maßstab 1:100 geschätzt“
with „Bestätigen“. Where the stamps print areas and they agree, it says so:
„Passt zu 7 von 7 Raumstempeln“. Where the plan's own dimensions say otherwise,
it names that too: Lacknergasse measures at 1:101.3, and confirming 1:100 would
put its areas 2.6 % off. Confirming is the person's calibration (ADR-0183). It
carries to the next Fassung where the dimensions it rests on are unchanged.

Detail: [Räume](document-workspace/raeume-und-masse.md#a-der-raum).

## Maße

A Maß is a named quantity: a label the person gives („Fassade Nord“,
„Steckdosen“), its kind (Länge, Fläche, Stück), its geometry, and a value the
geometry and the current scale give. The value is never frozen: confirming the
scale later turns „≈ 18,4 m“ into „18,42 m“.

- **Edit in place.** Select it and drag its points; rename it in its row. An
  unnamed Maß is kept as „Strecke 3“.
- **A count keeps its hits.** It starts from a selected symbol, „Alle gleichen
  zählen“. Reopened, it shows every hit; a click on a hit takes it out, a click
  on a missed symbol adds it. „Zu prüfen“ hits come first. The example, the
  scope and the words it was asked with are kept.
- **One label, one total, across the project.** „Steckdosen“ on three sheets is
  one row with its sum and the sheets it comes from. Totals count the current
  Fassung only.
- **A new Fassung** carries a Maß whose geometry is unchanged, and offers
  „Neu zählen“ for a count, with the same example and scope.
- **Shared** with every project member; guests see none.
- „Als Excel“: label, value, unit, sheets, scale, and an empty LV-Pos. column.

„Alle als Befund markieren“ goes. One Anmerkung on a hit or a selection of hits
replaces it.

Detail: [Maße](document-workspace/raeume-und-masse.md#b-der-maß).

## Who sees what

| Who | Anmerkungen | Änderungen | Räume | Maße | The agent |
|---|---|---|---|---|---|
| Project member who writes | all office rows, their own private questions | all, with the faces of who has seen a change | all; corrects | all; makes and edits | asks; shares with annotate permission |
| Project member who views | the same; comments if allowed | the same | reads, exports | reads, exports | asks privately when they may chat |
| Guest of a round (`review-invites`) | the round's Anmerkungen; raises and replies | the pair's changes and Vermerke, their own „Gesehen“; no faces of office members | none | none | none in this slice |

A private question is read by its author only, through one predicate,
`annotationVisibleTo(reader)`, which is ANDed beside `documentVisibleTo(reader)`
into every reader of Anmerkungen. A ratchet test lists the files allowed to
select from `document_annotations`, and a new reader fails until it uses the
predicate.

## Operations

Every person action is one operation, the same for the UI, the agent in the
product and an outside agent ([`headless-first.md`](../contributing/headless-first.md)).
The full lists are in each spec. The new ones:

| Object | New operations |
|---|---|
| Frame | `document-object-link`, `document-object-resolve` |
| Asking | `annotation-question-ask`, `annotation-agent-stop` |
| Anmerkungen | `annotation-share`, `document-annotations-carry`; `annotation-update` gains `place`; `document-annotations-export` gains `xlsx` and `marked_pdf` |
| Änderungen | `revision-changes-get`, `revision-change-seen`, `revision-changes-compare`, `revision-changes-rerun`, `revision-suggestion-get` |
| Räume | `document-rooms-list`, `document-rooms-read`, `document-room-update`, `document-room-split`, `document-rooms-merge`, `document-room-add`, `document-room-corrections-list`, `document-room-correction-revert`, `document-rooms-export`, `project-rooms-export` |
| Maße | the `document-quantity-*` operations of [Maße B.4](document-workspace/raeume-und-masse.md#b4-data-and-operations) |

Confirming the scale stays a person's operation (`drawing-calibration-set`). The
agent proposes it. `document-rooms-keep` retires. `document-measure` stops
writing the page's symbol sorting from a read-only operation.

## Data

| Table | Holds | Replaces |
|---|---|---|
| `document_annotations` (narrower) | the issue; `visibility` (`office`, `private`), nullable `number`, `about_room_id`, `about_quantity_id`, `about_change_id`, `about_label`, `proposed_for`, `agent_source` | measurements, kept rooms, kept counts and changes stored as Anmerkungen |
| `annotation_moves`, `annotation_forwards` | every carry and every moved pin, with undo; a forward from an old id to the object it became | a carry that kept no record; links that would break |
| `revision_pairs`, `revision_changes`, `revision_change_seen`, `revision_asked`, `revision_declared` (and `revision_comparisons`, kept) | the pair, each change with its guard, before and after and its place on both Fassungen, who saw it, the verdict per asked Anmerkung, the Planindex lines | Anmerkungen of kind `change`, `annotation_notes`, `annotation_bulk_notes` |
| `document_room_pages`, `document_rooms`, `document_room_corrections` | per Fassung and page: the reading's state, the rooms, and every correction with its premise | kept rooms as polygon `hint` Anmerkungen (`drawing-tape/kept-rooms.ts:37`) |
| `document_quantities` | per project: label, kind, geometry or hits, the count's example and scope, author | measurements as Anmerkungen of shape `line`, `path`, `polygon`; counts as `hint` Anmerkungen „{label}: {count}“ |

Each moves by expand, switch, contract (`ci/migration_contract.py`). A row that
someone discussed is converted in place, so no conversation is lost. Discussed
means it has a reply, a photo, an assignee, a mention, a carry or a meeting
record. It becomes an Anmerkung about its new Maß, Raum or Änderung, keeping its
id, number and thread. An untouched row is copied to its new table and leaves a
forward behind, so mail links and outside agents still land
([Anmerkungen §4.6–4.7](document-workspace/anmerkungen.md#46-migration)).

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
the Anmerkungen module, `setAnnotationAbout`. A module owns its table, its BFF
folder (`bff/rooms/`, `bff/quantities/`, `bff/revision-changes/`, the existing
`bff/annotations/`), its tab and its layer, and reads no other module's rows.

## Telemetry

Each question the design must answer has its event. Every event is listed in
[`posthog-events.md`](../observability/posthog-events.md) and counted in
`configs/product-features.yaml`. Every model call is a Langfuse trace with the
tag `surface:document-workspace`.

| Question | Events |
|---|---|
| Do people reach the workspace and act in it? | `document_workspace_opened`, `workspace_selected`, `workspace_action_chosen`, `workspace_lasso_abandoned`, `workspace_link_opened` |
| Is it fast on real plans? | `document_page_painted` (first and detail), on every paint for 30 days |
| Is asking used, and is it good? | `agent_question_asked`, `agent_question_answered` (with `ms_first_activity`, `ms_total`, `cost_usd`), `agent_question_shared`, `agent_question_rated` |
| Are the agent's proposals right? | `annotation_triaged` (decision, reason, source), `proposals_held_back` |
| Does the correction loop close? | `annotation_ball_moved`, `annotation_carried` (with `auto` and `verdict`), `annotation_moved` |
| Do Änderungen reach people? | `revision_compared_on_arrival`, `revision_changes_opened`, `revision_change_seen`, `revision_change_annotated`, `revision_asked_settled`, `revision_link_answered`, `revision_overlay_used` |
| Are rooms right without a correction? | `document_rooms_read`, `document_room_corrected`, `document_rooms_carried`, `drawing_calibration_set` (with its evidence) |
| Are Maße kept and trusted? | `document_quantity_created`, `_edited`, `_deleted`, `_recounted`, `document_quantities_carried` |
| Does the work leave the product? | `report_exported` (kinds `xlsx`, `marked_pdf`, `room_list`, `room_list_project`) |

## Order of work

Two tracks run side by side. The engines need no new UI to be measured, and the
UI needs no new engine to ship. Each slice ships its measurement before and
after, captures on its PR, and its doc in the same commit.

| # | Slice | Track | What it ships | Gate |
|---|---|---|---|---|
| 0 | Stop the noise, count the decisions | both | the cross-document check on its own flag `document-check`, off, after the split of the 97 Production hints is read; the vision notice stops for two vector Fassungen; `annotation_triaged`; `document_page_painted` on every paint; `document-measure` stops writing from a read-only operation | the hint split and the flag state in the PR |
| 1 | Delete Abgleich and the room schedule check | — | PR #2426, then the contract PR #2427 once Production runs it | the reading-drawings golden cases before and after |
| 2 | The frame | UI | one door into every paged document; tabs; select then act with hover; the lasso as the drag; the selection bar; Escape; header; `obj=kind:id` links with the old form aliased; the chat card opens the side pane; cursor chat, the legend, the dialog and the intro go | the prototype first; the six tasks by a browser agent before and after; paint bars; the rubric at 9 or more |
| 3 | Anmerkungen and asking | UI | the expand migration; the private question with one runner and the crop attached; share; one „Verwerfen“; holders; export; draggable pins | the golden lasso set (30 places on 6 plans) before and after; the AT golden run on dev before and after; the cost and latency bars; the visibility ratchet |
| 4a | Änderungen eval | engines | the dev end-to-end script in an eval organization; the committed, office and new sets with sheet insertions, title blocks and small symbols | every bar of [§7.1](document-workspace/aenderungen.md#71-bars-with-todays-baseline) has a measured today |
| 4b | Änderungen engine and tab | both | one pipeline, its tables, the three questions, the carry on arrival, the inbox after the comparison, mail in two cases, the Planindex | every bar met; the vision notice and the on-demand triage retire |
| 5a | Räume eval | engines | today's reading labelled on the five dev plans and the 17-sheet ground-truth set | a measured today on every line of [A.7](document-workspace/raeume-und-masse.md#a7-proof) |
| 5b | Räume | both | stored per Fassung, the read job, corrections and undo, the scale line, the wall engine with the referee, the carry, the export | ≥ 95 % rooms right without a correction; every wrong one fixed in two actions or fewer |
| 6 | Maße | UI | its table, editable geometry, counts that keep their hits, project totals, export; measurements move out of Anmerkungen; new counts are kept as Maße | the count eval of [B.7](document-workspace/raeume-und-masse.md#b7-proof) |
| 7 | Contract | — | the old columns and tables dropped, labelled `migration:contract` | Production has run the switch release |

Slices 4a and 5a start at once. Slice 4b's tab waits for slice 2's shell, and
its carry waits for slice 3's `annotation_moves`.

## How it is proven

Every step ships with a measurement before and after, on the same set, and
replaces what it replaces only when it is better on every line of its table.
The first run of each eval states where today stands against the bars. Each
number is reported with its run count, its spread, and what limits it.

**Änderungen.** Pairs of Fassungen whose true changes are known: real vector
plans with changes written into a copy (a wall moved, a dimension, a fire
rating, a level, a door added or removed, a room stamp, a small symbol), the
same plans re-exported with nothing changed, sets with sheets inserted, removed
or reordered, and real pairs from offices labelled by hand. Each pair carries
Anmerkungen that were asked, some done and some not. The end-to-end run on dev
goes by script, never by typing. The full table, with today's baseline, is
[Änderungen §7.1](document-workspace/aenderungen.md#71-bars-with-todays-baseline).

| Measure | Bar | Today (change items, committed · office set) |
|---|---|---|
| guarded changes found | every one | 7/7 · 8/8 |
| guard named on what was found | every one | 7/7 · 6/8 |
| all changes found | at least 95 % | 15/15 · 24/25 |
| title block and PDF ink markups seen | every one | 0/1 · 0/1; one markup missed |
| changes reported that are not there | at most 1 per sheet, 0 on an unchanged re-export | 0 |
| placed within 10 mm | at least 90 % | 80 % · 75 % |
| verdict on an asked Anmerkung right | at least 95 % | 29/30 · 39/41 |
| „Sieht erledigt aus“ on what was not done | 0 | 2 of 71 |
| pages that fail to align | named with their reason, never silent | none silent |

**Räume.** The five dev plans (Lindengasse, Horben, Lacknergasse, the Schulbau,
a scan) and the 17-sheet ground-truth set of
[`drawing-measurement-build-spec.md`](../roadmap/drawing-measurement-build-spec.md).
A room is right when its outline has an IoU of at least 0.95 with the truth, the
true area lies in its interval, and its number and name are right. Bar: at least
95 % right without a correction on the real plans, every wrong one fixed in two
actions or fewer, no non-room in a sum, and the scale evidence names 1:101.3 on
Lacknergasse.

**Asking.** A golden lasso set: 30 places on 6 real plans with known answers
(a wall's thickness, a door's fire rating, a room's name and area, a dimension,
a stair's rise, a note). Run with today's rectangle first. Bar: at least 85 %
right and no category below today. The median cost of a place question is at
most $0.04, and the p90 at most $0.10.

**The workspace.** Six tasks a person meets on the first day, done with no
word of instruction:

1. find what the new Fassung changed and send a correction back;
2. ask the agent about a detail;
3. say how large room 1.05 is, and fix its outline;
4. count the sockets;
5. share a question with the round;
6. set an Anmerkung for a colleague.

They are run before and after by five people from pilot offices, and on every
change by a browser agent given only the tasks. Bar: every tester does every
task without help, with fewer steps and less time per task than today, and the
screenshots score 9 or more on every line of the rubric.

## Risks

| Risk | What holds it |
|---|---|
| The workspace replaces a surface a few people use; a regression there is felt | the six tasks before and after; the old deep link form stays an alias forever |
| A private question leaks through a reader that forgot the predicate | one predicate, a ratchet test of the readers, the agent's `canvas__marks` behind the same predicate |
| The migration moves rows that mail links, the inbox, meetings and outside agents point at | discussed rows converted in place; forwards for the rest; `annotation-get` answers 410 with where it went; the backfill is idempotent and counts per group |
| An automatic carry moves a pin to the wrong place | the pin moves only where the place is sure; every move has a row and „Rückgängig“; the verdict moves no ball until its eval passes |
| A wrong „Sieht erledigt aus“ makes a raiser close what was not done | its own bar of 0; „Erledigt“ is always a person's click |
| Dense plans (500k segments) stall the page or the room reader | the paint bars on the Schulbau sheet; a selection reads vectors in its window; a page that runs past its time fails with its reason |
| Mail becomes noise | two cases, sent only when the row is unread after 60 minutes |
| Room areas are taken as authoritative for a submission | the interval and the scale evidence on every area; „≈“ until the scale is confirmed; no norm rule until the offices' lists are read |
| PR #2428's eval harness loads `tests/fixtures/plan_checks/generate_fixture.py`, which PR #2426 moves to `tests/fixtures/drawing_sheets/` | whichever merges second updates the path |

## Open for the owner

Every recommendation is yes. These ten shape the product most, and two of them
are hard to undo:

| # | Decision | Recommendation | Why | Spec |
|---|---|---|---|---|
| 1 | Every paged document opens straight into the workspace; the separate preview and „Prüfansicht öffnen“ go | yes | 4 clicks against 477 opens; one door takes the review from 0.8 % of opens to all of them | Frame A8.1 |
| 2 | A chat card opens the workspace in the chat's side pane, with „Groß öffnen“ | yes | two thirds of opens come from chat, and leaving the conversation loses the question | Frame A8.4 |
| 3 | A drag on empty paper is the lasso; a click on a symbol selects instead of counting | yes | no drag pans today, so no habit breaks; no accidental model call per click | Frame A8.2, Maße B-8 |
| 4 | Asked Anmerkungen carry to the new Fassung on arrival, with undo; the verdict moves no ball until its eval passes | yes | 0 carries in 90 days: a press is not made, and the place is already computed | Änderungen 1, Anmerkungen D7 |
| 5 | A model's verdict reads „Sieht erledigt aus“, never „Eingearbeitet“ | yes | „Eingearbeitet“ is the drafter's own claim; a model claims only what it saw | Änderungen 2 |
| 6 | The cross-document check on upload goes off on its own flag, and returns as an asked question on a change | yes, after reading the split of the 97 hints | a reproduced false finding, never measured, no seen use | Änderungen 5 |
| 7 | Mail to members in two cases: a guarded change, a verdict on their own Anmerkung, each unread after 60 minutes | yes | a fire-rating change reaches nobody outside the app today | Änderungen 4, Anmerkungen D13 |
| 8 | A question is a private Anmerkung, numbered only when shared, never made private again | yes | one thread, one list; sharing is a flag. **Hard to undo:** others may have read it | Asking B8.1–3, Anmerkungen D5, D9 |
| 9 | Migrate by converting discussed rows in place and forwarding the rest; drop closed measurements at contract | yes | keeps every thread and every outside link. **Hard to undo:** the contract deletes | Anmerkungen D10, D11 |
| 10 | A confirmed scale carries to the next Fassung where the dimensions it rests on are unchanged (amends ADR-0183's „no carry“) | yes | no recalibration per Fassung; the evidence is shown each time | Räume A-6 |

The rest, each with its reason in its spec:

- **Frame** ([A8](document-workspace/frame-and-ask.md#a8-decisions-for-the-owner)):
  - the chrome follows the kind of document, not its extension and role;
  - Escape never closes the workspace;
  - a new Fassung shows a banner and never switches by itself;
  - `obj=kind:id` is the one deep-link form;
  - a phone gets everything but Messen;
  - a selection reads vectors in its window;
  - paint timing on every paint for 30 days;
  - cursor chat, the legend, „So funktioniert“ and the intro go without a replacement.
- **Asking** ([B8](document-workspace/frame-and-ask.md#b8-decisions-for-the-owner)):
  - one agent turn at a time per Anmerkung;
  - the polygon's crop goes with the first model call;
  - the thread is the record;
  - old „· Prüfansicht“ chats stay as they are;
  - proposals inside a private question stay private until taken;
  - no unasked private threads;
  - a viewer who may chat asks privately;
  - guests get no agent;
  - suggested questions follow the project's jurisdiction;
  - a private answer may read the personal shelf, and sharing it then refuses or leaves the source out;
  - two running questions per person per document.
- **Anmerkungen** ([§8](document-workspace/anmerkungen.md#8-decisions-for-the-owner)):
  - three kinds stay;
  - the raiser holds a new Anmerkung;
  - the asker or uploader holds a proposal;
  - one „Verwerfen“ with a reason, including „Stimmt nicht“;
  - revision-notice proposals stop being Anmerkungen;
  - `about` as three typed foreign keys;
  - notify the holder and the people mentioned;
  - marked PDF and Excel export;
  - the round, the meeting and guests unchanged behind their flags;
  - one precision rule for unasked sources;
  - pins can be dragged by the raiser and the holder.
- **Änderungen** ([§8](document-workspace/aenderungen.md#8-decisions-for-the-owner)):
  - compare a suggested pair before linking;
  - scans show the overlay only until a scan eval exists;
  - the 40-per-page cut and the 12-page limit go;
  - changes are numbered per pair;
  - a consultant's plan laid on ours keeps its operation with no new UI;
  - each person sees a guarded change for themselves;
  - the end-to-end eval runs by script in a dev eval organization.
- **Räume** ([A.8](document-workspace/raeume-und-masse.md#a8-decisions-for-the-owner)):
  - read on first open;
  - both readers, the label rule and a referee;
  - no ÖNORM or MRG rule yet;
  - the stroke width leaves the interval if residuals allow;
  - „Bestätigen“ in one click;
  - corrections are the document's;
  - balconies outside the sum;
  - grouping by person and number prefix;
  - a project-wide export;
  - kept rooms migrate to corrections or Maße;
  - a „Belag“ column when stamps print one.
- **Maße** ([B.8](document-workspace/raeume-und-masse.md#b8-decisions-for-the-owner)):
  - shared with members and hidden from guests;
  - the agent keeps an asked Maß at once;
  - „Neu zählen“ on a new Fassung rather than a recount;
  - project-scoped totals;
  - „Alle als Befund markieren“ retires;
  - deductions by hand only;
  - values recomputed on every calibration;
  - an unnamed Maß is allowed.

## Decided on 2026-12-10

- Abgleich goes, code and data, including the Anmerkungen that were its
  findings.
- The room schedule check goes; Räume has no Raumbuch column.
- `agent-thread-replies` is on for every organization in Production, and has
  been since 2026-11-30.
- The vision notice (`revision-suggestions`) and the on-demand triage retire
  into the one Änderungen engine. The vision notice stops at once for two
  vector Fassungen, where it found 0 of 7 changes against the geometry's 15 of
  15. For scans it stays until a scan eval exists.
