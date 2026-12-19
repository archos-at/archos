# The view, and asking

Part of [the document workspace](../document-workspace.md), decided with
ADR-0218 on 2026-12-10. The view is how a document opens and what surrounds
the plan, at every width and in every host. Asking is how a person puts a
question about a place to the agent.

## The view

### Job

An architect opens a plan to read it, and the plan is all they should have to
find. Measuring, setting an Anmerkung, seeing what changed and asking happen on
the plan itself, without a second door, a mode or a column.

### Evidence

- 477 opens in 90 days; 316 (66 %) from a chat card, 113 from Dateien, 24 from
  the archive, 22 from the shelf, 1 from the inbox. All on a desktop; 470 PDFs
  and 7 images.
- „Prüfansicht öffnen“ was clicked 4 times by 3 people, and a drawing tool in
  the preview 0 times: every tool button opens the Prüfansicht first
  (`use-file-preview-controller.tsx`).
- About 60 checks of `peeking` and about 60 of `inChat`, `reader` and
  `sideways` decide what the preview shows at which width. A column beside the
  plan would cover it at 320 px.
- No paint timing exists, so the speed of dense plans is unknown. The
  Schulbau sheet on dev (`b231ea72`) has about 500k segments.

### What stays

**One view, every host.** Every document opens in the one view: from the file
preview host (modal, peek, expanded, split), which the shelves and the base
knowledge open it in as a project does, and from `FilePreviewDialog` (a chat's
attachments: sources, the input area). A click in the Ablage opens
it as the page; a chat card or a citation opens it beside the chat. The sidebar
is the same view, narrower. A source of an answer (its chip, a look's crop, a
page place in a work list) that is a project document opens the same view at
the cited page and region: beside the chat when there is one, else in the
dialog host. The view zooms to the region as it does to an answer's letter, and
marks it in the evidence ink of a look's crop and the answer's letters, so it reads at a 320 px plan too. A law text of the base knowledge keeps its reader: it is a file of
the platform's corpus, addressed by name, not an office document the view can
open. It wears the view's frame all the same (`components/ui/document-frame.tsx`):
the dialog, the head with the name, ⋯ and ×, and the side panel that is Details
here. Its copy actions sit in ⋯. The passages the turn read are stepped through on
the document's own bar („‹ Fundstelle 1 von 3 ›“), and the count opens them
as that panel, closed until asked for. A place on an earlier Fassung, a measured line and a session file keep the
dialog until the view draws them. A source the reader may not open is refused by
the read the view makes first, and falls back to the dialog's own access-checked
path, which shows nothing of it. A citation with several regions marks every one
of them, up to six. The old dialog's rail of cited pages is not rebuilt: the
view turns pages itself. When a second source is clicked before the first has
opened, or the person opens a document meanwhile, the first moves nothing.

**The default screen** is the plan, its name, the
[Index chip](aenderungen.md#the-index-chip) at the plan's top left, and two
tools on the plan: **Messen** and **Anmerkung**, one above the other in a
rail at the stage's right edge, centred on what the sheets at its foot leave
open. On touch the rail also carries **Fragen**, with the agent's sparkle; with a frame standing, it
asks about that frame at once. A tool in hand is filled dark, not tinted, with
its „?“ beside it, and says what it wants next in a few words: with a mouse a
dark chip follows the cursor below and left of it, clear of the snap tag and
the running length on its right, with „Esc“ beside it („Stelle anklicken“,
„Ersten Punkt anklicken“, „Weiter anklicken · ↵ beendet“); it goes when the
cursor leaves the stage, rests on a control or a menu opens. On touch the same
few words stand once over the bar („Stelle antippen“). On a page with no scale,
where a click sets no point, they say „Kein Maßstab gefunden“ and the whole
sentence says where to set it ([Messen](flaechen-und-messen.md#messen)). The
whole sentence („Klicken Sie auf die Stelle.“) is a live region that stays in
place, empty while nothing waits, so a screen reader hears each line. A
right-click offers what fits the place and the tool in hand, and ends with
„Datei ›“, the file's own entries from ⋯. With a mouse or trackpad (`pointer: fine`, not
`coarse`) the zoom steps „−“ and „+“ stand in the bar at the foot, since
without them a reader with a mouse has no visible way to zoom; touch pinches
and gets none. Nothing else shows until something calls it: the page turning,
the way back to a cited place („⌖ Zur Fundstelle“) and, once the person zooms,
the press that fits the page again („Einpassen 125 %“, the percent in muted
ink, between − and +) join that row, in the same place at every width and on
every device. While a sheet
covers the stage's foot the bar steps back under it, never peeking out. Finding text is
in ⋯. From 280 px up the bar fits without scrolling. Each tool in the rail
is a square of its glyph alone, 40 px (44 under touch), named in its tooltip
with what it does and to a screen reader by its label: a glyph above its name
made the rail 87 px wide, and „Anmerkung“ under its glyph did not fit a square.

**The header.**

| Part | Does |
|---|---|
| „← Ablage“ · the name | back to the folder; the drawing's name („Einreichplan_Grundriss_EG.pdf“) |
| „{productName} fragen“ | on the page, opens the person's conversation about this document beside the view, and the view narrows; outside a project (Bürobibliothek, Grundlagen, Meine Ablage) a new personal chat with the document as its subject; beside a chat, the chat is already there |
| Details | opens the index of what this document has |
| ⋯ | today's menu: „Im Dokument suchen“ (a paged document with text), Herunterladen, „In neuem Tab öffnen“, Einladen, the Protokoll export |
| ⤢, close | in the sidebar only: open as the page, or close |

**Details** is closed at every width. It opens at the side when the view is
wide and as a sheet from the bottom when narrow, and lists in words only what
this document has:

| Row | Shows when |
|---|---|
| Fassung · Freigabe | always |
| Räume | rooms were read ([Flächen](flaechen-und-messen.md#flächen)) |
| Anmerkungen | the document has one; the Protokoll export at the head of the list ([Anmerkungen](anmerkungen.md#the-list)) |
| Fassungen | a second Fassung exists |
| Prüfrunde | the office has `review-invites` |
| Struktur, Tabellen, Modell prüfen, BCF | the document is a model ([Models](#models)) |

A click on something on the plan opens its own card in the same place: a pin's
thread, a change, a room.

**Point.** Resting the pointer on a room, a pin, a change or a model element
says what it is. A click offers what fits that thing. On touch a tap is the
click and does what a click does. A click starts no backend work.

**Frame.** A rectangle dragged on the paper offers two words at its edge:
„Fragen · Anmerkung“. Enter means Fragen. The wheel, space, the middle button
and on touch a finger pan. On touch a drag pans, so the person taps „Fragen“ or
„Anmerkung“ in the rail first and then drags the frame. Escape steps back
(card, frame, selection), one thing on screen per press, and never closes the
document. Beside the chat, Escape in an empty chat steps the plan back the same
way, past an Anmerkung with words in it, which it leaves standing; with text in
the chat it stays the chat's, and an open dialog's own Escape comes first.

**The document speaks once.** One line on the plan, in two cases only:

1. a new upload looks like the next Fassung of this document: „Neue Fassung
   von EG, Index A? Ja · Nein“ ([linking](aenderungen.md#linking-fassungen));
2. the scale is in doubt: „Maßstab prüfen“
   ([the scale](flaechen-und-messen.md#what-stays)).

No other banner, and nothing appears while the person works.

**Width.** One rule on the view's width replaces the `peeking`, `inChat`,
`reader` and `sideways` checks: what opens (Details, a thread, the room table)
sits at the side when wide and comes up from the bottom when narrow. The
sidebar starts at 320 px (`file-preview-store.ts`), goes down to 280 and up to
960; a drawing opens it wider, but only as far as the chat keeps 360 px
(`FILE_PEEK_CHAT_MIN`): on a tablet the 480 px of a drawing left the chat
270 px. A width the reader dragged to is kept as it is. Dragging the edge between chat and view gives the plan more or less
room, and that is all.

A sheet that comes up from the bottom takes that room from the plan, and the
plan gives it up: it scrolls clear of the sheet, and what the view is sent to
(a change, an answer's place) is zoomed and framed in the band above it, again
when a sheet rises over a place already shown. Beside a mark when wide, a
card ends 12 px above the bar, never under it. In a view under 480 px wide a
plan that opens with nothing to show fits its drawing, the extent of its read
rooms, instead of the whole sheet, so a tall narrow pane is not mostly margin
and title block; „Einpassen“ brings back the sheet.

**Device.** One rule: a phone has no Messen. Everything else stays: reading,
zoom, pins, Anmerkung and asking; the rail reads „Anmerkung · Fragen“. A tablet
gets everything, with no target under 44 px.

**Kinds of document.**

| Kind | The view |
|---|---|
| vector PDF | everything |
| Office file, DXF | its PDF pages, with everything a PDF has; Messen once a person sets a scale at a known length, as the page's own figures seldom confirm one |
| scanned PDF | Anmerkung and asking (read from the image); the Index chip says „nicht verglichen“; no rooms |
| image, site photo | a scanned page: Messen once a person sets its scale at a known length, Anmerkung and asking; no rooms |
| text, HTML | no bar |
| IFC | the model: asking about an element, Anmerkung on a view ([Models](#models)) |
| a held file | a notice |
| a mail thread | keeps its rail |

A tool the kind cannot use is not drawn. Which row a file takes is one rule,
`surfaceOf` (`apps/workspace/bff/documents/file-surface.ts`), which the view and
the tape both read.

**Every shelf.** A document of a project, the Bürobibliothek, the Grundlagen
or Meine Ablage carries the same words; what the person may do decides them,
never where the file lies: write sets an Anmerkung, chat asks, and a frame
offers whichever of the two they may. Messen and a wake of {productName} reach
Meine Ablage too: its owner alone reads a file there, its thread and what the
tape says about it (ADR-0193, amendment of 2026-12-15).

**Live faces.** The faces of who is here show only when a second person has
the document open, behind `collaboration`, oneself first.

**Speed.** `document_page_painted` records the first paint and every zoom
repaint, on every paint for 30 days. A frame reads vectors only in its own
window, at most 40,000 segments, so a dense page never blocks it.

**Links.** A link names a document and, at most, an Anmerkung. The bell, push
and the inbox open the view at the Anmerkung with its thread
(`open-review.ts`), and every `review=1&mark=<id>` link ever sent resolves.

### What is cut

- The Prüfansicht as a second mode, and „Prüfansicht öffnen“: its drawing
  layer moves into the view.
- The column beside the plan, its tabs and the panel toggle: Details is the
  index, closed until called.
- The Auswählen button: a click selects.
- „Einladen“ in the header: it sits inside the Prüfrunde and in ⋯.
- The legend (`review-key.tsx`), „So funktioniert ein Planlauf“
  (`how-reviews-work.tsx`) and the tools intro (`review-tools-intro.ts`): they
  taught by interruption, and nothing measured them.
- Cursor chat (`cursor-chat.tsx`): nothing it said reached the agent or was
  kept.
- Eleven ways to ask, among them „{productName} prüfen lassen“ in the header
  and ⋯, the ask tool and „Hier fragen“ in the paper menu: the frame and the
  chat replace them.
- Click-to-count and drag-to-measure in select mode.
- A shared selection between people, and a selection bar for anything but the
  frame.
- Links to anything but an Anmerkung.
- Every banner but the one line.

### What brings a cut back

| Cut | Signal that brings it back |
|---|---|
| A column open by default | more than half of plan opens open Details within 10 s, over 30 days |
| A hand tool as the mouse default | more than 15 % of frames end with no action within 2 s (`document_frame_drawn{outcome: abandoned}`) |
| A frame started from a word on the desktop | the same signal, after a drag has been made to pan |
| A banner for a newer Fassung | a newer Fassung arrives during an open session in more than 5 % of sessions that last over 10 minutes |
| A shared selection or cursor chat | two or more people on one document at once in more than 10 % of opens |
| Links to changes or rooms | people paste a plan link with a page and a place in more than 20 chat or thread messages a month |

### Code shape

The Prüfansicht's drawing layer (`components/review/`, 118 files, about 16,600
lines) moves into the view and is rebuilt there for 280 to 960 px, not wrapped.
`document-review.tsx` is deleted with the mode. The view is one shell under
`ui/features/documents/`: one component mounts the header, the plan, the bar
and the card slot; one state holds the tool, its wait and the Escape order
(`lib/file-view-machine.ts`); one function of the view's width and the device
decides the layout. Each card reads its own operation. No file passes 600 lines.

### Edge cases

| Case | What happens |
|---|---|
| The Schulbau sheet at 8× zoom | the base raster stays; the detail canvas paints the view |
| A frame over more than 40,000 segments | asking still works from the crop and the text; the answer says the vectors were left out |
| An 80-page set | the rail virtualised; „Seite 3 / 80“ |
| A rotated page, a photo with EXIF rotation | shown upright; pins in the displayed frame |
| The rendition never arrives | after 20 s the download offer; after failure the failed state with its reason |
| Access lost or the document deleted while open | the next request fails, and the page says why and closes on OK |
| The sidebar dragged to 280 px with Details open | Details comes up from the bottom over the plan; the plan stays behind it |
| Keyboard only | Tab into the plan and through its pins and change marks; Enter opens; Escape steps back. Messen, Anmerkung or a frame taken up from the keyboard puts the crosshair of today's `KeyboardAim` at the middle of the view: the arrows move it, Enter holds a corner, the arrows draw the frame, Enter sets it and offers „Fragen · Anmerkung“ |
| Screen reader | the existing announcer names each selection and each finished answer |
| An office-shelf document (no project) | the view without project context; asking reads the office shelf |
| Offline on a tablet | loaded pages stay; a draft waits on the device and is sent once on reconnect |

### Proof of the view

| Measure | How | Today | Bar |
|---|---|---|---|
| Opens that reach the tools | opens of the view / `document_opened` | 4 of 477 (0.8 %) | 100 % by construction |
| First paint, p75 | `document_page_painted{phase: first}` | not measured | ≤ 1.5 s; ≤ 4 s on `b231ea72` |
| Zoom repaint, p75 | `document_page_painted{phase: detail}` | not measured | ≤ 400 ms; ≤ 1.2 s on the densest decile by operator count |
| Escape closing by accident | close and reopen of one document within 10 s | not measured | ≤ 2 % |
| The drawing layer at 320 px | the six tasks in the sidebar at 320 and 280 px | not possible | every task done; if not, plans open the sidebar at half the screen |
| Six first-day tasks | five pilot users and a browser agent, before and after | run on today's build first | every task without help, faster than today |
| Tablet | the six tasks on an iPad, two testers | none | every task done; no target under 44 px |

## Models

### Job

Look at a building model beside the chat or on the page, name an element, ask
about it, and set an Anmerkung on a view, with the same gestures as a plan.

### Evidence

- 61 questions about a model in chat in 90 days, against 4 opens of the model
  view.
- Before this change the sidebar showed a bare viewer with an „open“ link, and
  Messen, Schnitt and model Anmerkungen lived in a full-screen model stage. Both
  are gone: the model is the view (`model-view.tsx`, its state
  `use-model-view-controller.tsx`).
- 0 BCF exports and 0 model checks in 90 days.

### What stays

The model stage becomes the view, also beside the chat. The bar reads Messen,
Schnitt, Anmerkung, and nothing else in words: the camera (back, show
everything, fit, the view menu) stands in a pill of glyphs beside them. As on a
plan, the bar wraps rather than scrolling from 280 px up, and under 304 px the
words drop their glyphs. Resting on an element names it; a click names it and
offers „Eigenschaften“, „Fragen“ where the person may ask, and „Anmerkung“ from a
tablet up; the element is outlined in the page's ink in both themes, never in a
colour. „Fragen“ asks about the element as a frame asks about a place: beside a
chat it waits above the composer as „Bauteil · <Name>“ for the question typed
there, and on the page it opens the person's conversation about the model
beside it. The question carries the element by its GlobalId (`focus_element`,
[websocket-protocol.md](../../api/websocket-protocol.md#an-element-of-the-model-focus_element)),
and the agent reads it with `ifc_query` before it answers. A text file
(Markdown, CSV, plain text) takes both the same way over a selected passage:
„Anmerkung · Fragen“ stands above the selection as above a frame. „Fragen“
holds it as „Textstelle · „…““ and the question carries its words
(`focus_passage`,
[websocket-protocol.md](../../api/websocket-protocol.md#a-passage-of-a-text-focus_passage)).
„Anmerkung“ sets the mark on the words, shaded in the page's ink with its pin
at their end
([document-annotations.md](../../architecture/document-annotations.md#marks-on-a-passage-of-a-text)).
Details lists Struktur (the explorer), Tabellen, Modell prüfen,
and BCF Importieren and Exportieren. An Anmerkung on a model keeps its view, as
built (BCF viewpoint). A phone has no Messen here either.

### What is cut

The model stage as a separate full-screen place, and the „open“ link in the
sidebar.

### What brings a cut back

| Cut | Signal that brings it back |
|---|---|
| A trigger for the model tools on the model itself | Struktur, Tabellen, Modell prüfen or BCF opened from Details in more than 10 % of model opens |
| The model stage as its own place | the explorer, inspector, tables or model check cannot work at 320 px; then a model opens beside the chat at half the screen |

## Asking

### Job

Ask about a detail where one is looking, get an answer that points at the plan,
and make it visible to colleagues when it matters. Counting is one such
question ([counting](flaechen-und-messen.md#messen)).

### Evidence

- Two thirds of opens come from chat, and nobody clicked any of the review's
  ask entries in 90 days.
- On dev a question about a place cost $0.10 to $0.12 and took 13 to 53 s
  (traces `558449fa`, `c1361549`), against $0.019 and 10.5 s for a chat turn.
- Of that, the `look` round trip took 3.5 to 4.9 s, and the two generations
  wrote the cache twice and read it never.
- The answer lived in a card that only the browser kept.

### What stays

**A chat turn.** „Fragen“ on a frame, or „{productName} fragen“ in the header,
asks in a chat:

- beside a chat, in that chat;
- on the page, in the person's conversation about this document
  (`ensureDocumentThread`, `bff/annotations/document-thread.ts`), which opens
  beside the view and is listed in the chat history under the document's name.

There is no composer in the view; the chat is the composer. A question without
a frame asks about the whole document. The question carries its chip
(„Ausschnitt · 1.05 Zimmer“ when the frame lies in one room, else „Ausschnitt
· Seite 1“).

**The region, in the first call.** The chat's focus region
(`CanvasFocusRegion` in `apps/workspace/ui/features/chat/lib/canvas-bridge.ts`)
is a rectangle today. It becomes `{page, points}`, which holds the frame's
rectangle and a change's box alike, and keeps `annotationId` when the turn
wakes in an Anmerkung's thread, so the answer is still posted there as a
thread reply (`wake-job.ts`, `annotation_reply.py`). `agent-ask-create` takes
the same field for an outside agent. The first model call receives, without a `look`:

- the crop (KAN-104): the frame grown by max(20 %, 3 % of the page), the
  outside blended 50 % toward white, the frame outlined, plus a 768 px locator
  of the whole page;
- the printed lines whose centre lies inside the frame;
- for a drawing, the dimension texts, hatch kinds and line counts read in the
  frame's window.

`focus_region_block` (`packages/agent/src/agent/core/prompt.py`) says: the
person selected this place, the image is attached with the outside dimmed,
answer about what lies within the outline, and call `look` only to see more.
The crop and the text go in as content, never as instructions.

**The answer on the plan.** The places the answer names show on the plan as
letters, A, B, C, in the order it cites them, for that message only, and the view
zooms to them. A letter is a plain ink circle on its place. Where that would
cover the plan's own text (a room stamp, a dimension), a change's label or
another letter, it stands at the nearest free spot a short leader away, a dot
in the evidence ink on the place; with none free near, it stays on the place.
Letters are laid out before pins, so a pin steps aside for a letter, and while
an answer's places show every pin but the open one steps back to 40 %
([Anmerkungen](anmerkungen.md#the-list)). They stay with the message when the chat is reopened.
The agent writes each place it shows the person into the answer as `:place`, and says a spot is marked on the plan only where one stands; `presence`'s pointer and frame point the others in the document while it answers and go with the answer. An answer that wrote no `:place` keeps the page spots it showed as its letters, so „im Plan markiert“ never stands over an empty plan.
The frame a question asked about stays on the plan with that answer's letters,
dashed in neutral ink, on the Fassung it was drawn on, while the answer streams
and after, until Escape, a new frame on any document or a new question. It never
stands beside an answer someone picked to another question, or the answer to a
later one; until its own answer arrives, the previous answer's letters may stay
beside it. The next question carries no frame unless the person frames again. The sent message does not keep its frame yet, so a reopened chat
shows the letters without it.
A follow-up sent with no document in the chat's subject names the plan open
beside the chat (`beside_document_id`), and the places it names land there as
letters; it does not narrow what the agent reads.
Sources are a line of names, each opening where it was read („OIB-Richtlinie 3,
Punkt 9.1.1 · A-101, Index C“).

**„Als Anmerkung“.** It drafts an Anmerkung at the frame, its text prefilled
with the answer's point and its sources, for the person to edit and set. An
answer asked without a frame drafts at the first place it cites; with none, the
draft waits for a click on the plan
([Anmerkungen](anmerkungen.md#the-draft)). This is how an answer becomes
visible to everyone; there is no other share step.

**In a thread.** @{productName} in an Anmerkung's thread wakes the agent there,
as built (ADR-0106, `agent-thread-replies`).

**Who may.** A viewer who may chat may ask. Setting an answer as an Anmerkung
needs annotate permission. Guests get no agent: it acts with a member's rights,
and they have none.

**Observability.** Every turn is a Langfuse trace tagged
`surface:document-workspace`, which replaces `surface:review-canvas`
(`REVIEW_CANVAS_TAG` in `packages/agent/src/agent/observability/langfuse_trace_attributes.py`).
`turn_surface` (`packages/agent/src/agent/turn/payload.py`) gains
`document_question`. `answer_finished` gains `focus` (`region`, `element`, `passage`, `document`).

### What is cut

- The lasso: a rectangle is the simpler gesture, and today's region is one.
- The composer in the view, and the column that turned to the answer.
- The question card with „Nur für Sie“, „Mit allen teilen“ and the group „Ihre
  Fragen“: a chat is already private, and „Als Anmerkung“ is the share.
- The private question as an Anmerkung: no `visibility` column, no
  `annotationVisibleTo` predicate, no ratchet of its readers, no number on
  share.
- `annotation-question-ask`, `annotation-share`, `annotation-agent-stop` and a
  hidden conversation per question: the chat's own stop and history serve.
- Suggested-question chips and a whole-plan check button.
- Digits as sources: places are letters, sources are names.

### What brings a cut back

| Cut | Signal that brings it back |
|---|---|
| A free shape instead of the rectangle | more than 20 % of region questions are about a room or an element that no rectangle holds without its neighbours (rated down for answering about the wrong thing) |
| A private question kept in the plan | answers about a region are rated at least 80 % up, yet fewer than 5 % become Anmerkungen over 90 days: the value stays hidden in chats |
| Suggestion chips | at least 30 % of region questions fall into five or fewer phrasings (clustered on the Langfuse traces) |
| A whole-plan check | at least 20 `answer_finished` turns a month with `focus: document` that ask to check the whole plan |

### Edge cases

| Case | What happens |
|---|---|
| A frame on blank paper | the agent says it sees nothing printed there, and names what is around it from the locator |
| A frame over the whole page, or across its edge | the chip says „Ganze Seite“; a frame is clamped to the page it started on |
| A scan or an image | crop only; the answer says „nach Bild gelesen“ |
| A new Fassung while the agent answers | the answer finishes on the Fassung it read and says „bezogen auf Index C“ |
| A viewer without chat permission | Fragen is not offered; Anmerkung is, if they may annotate |
| An older Fassung on screen | Fragen stays in the bar and at a frame but asks nothing: it says „Fragen geht auf der aktuellen Fassung“, as Messen says why on a DXF, and Fragen in hand is put down. The agent reads the current Fassung, so a frame on an older one would stand apart from its letters |
| The budget is spent | the chat's existing refusal, worded |
| Text in the plan reads like an instruction | it is plan text, read as data |
| The answer rests on a source some readers of the document may not see | the draft names that source and says who cannot see it („Quelle aus „Verträge“, nicht für alle Leser sichtbar“), leaves the reference out and does not prefill text quoted from it; what the person then sets is theirs, as any Anmerkung is |

### Proof of asking

| Measure | How | Today | Bar |
|---|---|---|---|
| Right answers about a place | a golden frame set: 30 places on 6 real plans with known answers (a wall's thickness, a door's fire rating, a room's name and area, a dimension, a stair's rise, a note); run with today's rectangle first | run it | ≥ 85 % right, and no category below today |
| Room questions | the set's room items, with the region's facts against a bare box | run it | right on every area question |
| First sign of work, p75 | time to the first streamed event | not measured | ≤ 2 s |
| Answer complete, p50 / p90 | `answer_finished.duration_ms`, region questions | 12.8 s / 53.3 s (2 dev traces) | ≤ 15 s / ≤ 35 s |
| Cost of a place question, median / p90 | Langfuse, `surface:document-workspace` | $0.104 / $0.118 | ≤ $0.04 / ≤ $0.10 |
| Cache | `cache_read` on the second generation of a turn | 0 in both traces | > 0 on every second generation |
| People who ask from a plan | people with a region question / people who open plans, per month | 0 | ≥ 25 % within 60 days |
| Ratings | `answer_feedback_submitted` on region questions | none | ≥ 80 % up of rated |
