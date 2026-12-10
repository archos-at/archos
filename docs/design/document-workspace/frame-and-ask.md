# The frame, and asking

Part of [the document workspace](../document-workspace.md), proposed with
ADR-0218 on 2026-12-10. The frame is how a document opens and what surrounds
the plan. Asking is how a person puts a question about a place to the agent.

## The frame

### Job

An architect opens a plan to read it, and the plan is all they should have to
find. What is new in this Fassung, what is still open on it, and how large its
rooms are sit beside it without a second door.

### Evidence

- 477 opens in 90 days; 316 (66 %) from a chat card, 113 from Dateien, 24 from
  the archive, 22 from the shelf, 1 from the inbox. All on a desktop; 470 PDFs
  and 7 images.
- „Prüfansicht öffnen“ was clicked 4 times by 3 people. What lay behind it was
  seen by almost nobody.
- No paint timing exists, so the speed of dense plans is unknown. The
  Schulbau sheet on dev (`b231ea72`) has about 500k segments.

### What stays

**Opening.** Every paged document opens as the plan. From Dateien it opens at
full width; from a chat card it opens beside the chat, in the chat's side pane,
with „Groß öffnen“. An inbox row or a link opens it at its Anmerkung.

**The screen.**

| Part | Holds |
|---|---|
| Header | ← · the drawing's name („A-101 Grundriss EG“) · the Fassung („Index C ▾“) · the faces of who is here, oneself first · ⋯ |
| Plan | the page; the page rail and search on every document, whatever the reader's role (the drawing chrome's `compact` mode goes) |
| Tools, on the plan | Auswählen (V), Anmerkung (C), Messen (M); zoom; ⤢ for full width |
| Column | Neu in Index C · Anmerkungen · the Flächen line · the composer „Frage zum Plan …“ |

⋯ holds „Einladen“ (the round, behind `review-invites`), the Protokoll export
(`review-export-menu.tsx` today), download and „Im Browser öffnen“.

**Gestures.**

- A drag on empty paper draws a lasso. Pan by wheel, space, the middle button,
  or one finger on touch. No drag pans today, so no habit breaks.
- A finished lasso shows a small bar at its edge: „Fragen · Anmerkung“. Enter
  means Fragen.
- A click selects and starts no backend work: a pin opens its thread in the
  column, a cloud opens its change card, a room is selectable only inside the
  Flächen table.
- Escape steps back (card, lasso, selection) and never closes the document.

**Kinds of document.**

| Kind | What the column holds |
|---|---|
| vector PDF, DXF | everything |
| scanned PDF, image (JPG, PNG, WebP) | Anmerkungen and asking (read from the image); Neu says „nicht verglichen“; no Flächen line |
| text PDF, Office rendition | Anmerkungen and asking; no Flächen line, no Messen |
| IFC | the model viewer, not this frame |

**Devices.** The desktop is the design case. A tablet gets everything, with no
target under 44 px and the column as a bottom sheet. A phone gets everything
but Messen.

**Speed.** `document_page_painted` records the first paint and every zoom
repaint, on every paint for 30 days. A lasso reads vectors only in its own
window, at most 40,000 segments, so a dense page never blocks it.

**Links.** A link names a document and, at most, an Anmerkung. Every
`review=1&mark=<id>` link ever sent resolves forever.

### What is cut

- The preview and „Prüfansicht öffnen“: the plan is the workspace.
- Tabs and the panel toggle: one column holds four short sections.
- „Einladen“ in the header: it moves into ⋯.
- The legend (`review-key.tsx`), „So funktioniert ein Planlauf“
  (`how-reviews-work.tsx`) and the tools intro (`review-tools-intro.ts`): they
  taught by interruption, and nothing measured them.
- Cursor chat (`cursor-chat.tsx`): nothing it said reached the agent or was
  kept.
- Eleven ways to ask, among them „{productName} prüfen lassen“ in the header
  and ⋯, the ask tool and „Hier fragen“ in the paper menu: one lasso replaces
  them.
- Click-to-count and drag-to-measure in select mode: a click selects.
- A shared selection between people, and a selection bar for anything but the
  lasso.
- Links to anything but an Anmerkung.
- The banner for a new Fassung that arrives while a document is open. Nothing
  switches under the reader's hand; the Fassung picker lists it, and the inbox
  row says it came.

### What brings a cut back

| Cut | Signal that brings it back |
|---|---|
| Tabs | the median opened document has more than 30 open Anmerkungen, so the column stops fitting |
| A hand tool as the mouse default | more than 15 % of lassos end with no action within 2 s (`document_lasso_drawn{outcome: abandoned}`) |
| The new-Fassung banner | a newer Fassung arrives during an open session in more than 5 % of sessions that last over 10 minutes |
| A shared selection or cursor chat | two or more people on one document at once in more than 10 % of opens |
| Links to changes or rooms | people paste a plan link with a page and a place in more than 20 chat or thread messages a month |

### Code shape

`document-review.tsx` (653 lines) is deleted at the end, not refactored in
place. The new shell lives under `ui/features/documents/workspace/`: one
component mounts the header, the plan and the column; one hook holds the lasso
and the Escape chain; each column section is its own component that reads its
own operation. No file passes 600 lines. The four-object `WorkspaceObject`
interface of the earlier design is not built.

### Edge cases

| Case | What happens |
|---|---|
| The Schulbau sheet at 8× zoom | the base raster stays; the detail canvas paints the view |
| A lasso over more than 40,000 segments | asking still works from the crop and the text; the answer says the vectors were left out |
| An 80-page set | the rail virtualised; „Seite 3 / 80“ |
| A rotated page, a photo with EXIF rotation | shown upright; pins in the displayed frame |
| The rendition never arrives | after 20 s the download offer; after failure the failed state with its reason |
| Access lost or the document deleted while open | the next request fails, and the page says why and closes on OK |
| Keyboard only | Tab into the plan and through its pins and clouds; Enter opens; Escape steps back |
| Screen reader | the existing announcer names each selection and each finished answer |
| An office-shelf document (no project) | the frame without project context; asking reads the office shelf |
| Offline on a tablet | loaded pages stay; a draft waits on the device and is sent once on reconnect |

### Proof of the frame

| Measure | How | Today | Bar |
|---|---|---|---|
| Opens that reach the workspace | opens of the frame / `document_opened` | 4 of 477 (0.8 %) | 100 % by construction |
| First paint, p75 | `document_page_painted{phase: first}` | not measured | ≤ 1.5 s; ≤ 4 s on `b231ea72` |
| Zoom repaint, p75 | `document_page_painted{phase: detail}` | not measured | ≤ 400 ms; ≤ 1.2 s on the densest decile by operator count |
| Escape closing by accident | close and reopen of one document within 10 s | not measured | ≤ 2 % |
| Six first-day tasks | five pilot users and a browser agent, before and after | run on today's build first | every task without help, faster than today |
| Tablet | the six tasks on an iPad, two testers | none | every task done; no target under 44 px |

## Asking

### Job

Ask about a detail where one is looking, get an answer that points at the plan,
and make it visible to colleagues when it matters.

### Evidence

- Two thirds of opens come from chat, and nobody clicked any of the review's
  ask entries in 90 days.
- On dev a question about a place cost $0.10 to $0.12 and took 13 to 53 s
  (traces `558449fa`, `c1361549`), against $0.019 and 10.5 s for a chat turn.
- Of that, the `look` round trip took 3.5 to 4.9 s, and the two generations
  wrote the cache twice and read it never.
- The answer lived in a card that only the browser kept.

### What stays

**A chat turn.** Fragen on a lasso, or the column's composer, asks in a chat:

- beside a chat, in that chat;
- at full width, in the person's conversation about this document
  (`ensureDocumentThread`, `bff/annotations/document-thread.ts`), listed in the
  chat history under the document's name.

The column turns to the answer: „← Übersicht“, the question with its chip
(„Ausschnitt · 1.05 Zimmer“ when the lasso lies in one room, else „Ausschnitt
· Seite 1“), the answer, a line of sources, „Als Anmerkung setzen“, the rating,
and the composer „Nachfragen …“. The composer without a lasso asks about the
whole document.

**The region, in the first call.** The chat's focus region
(`CanvasFocusRegion` in `apps/workspace/ui/features/chat/lib/canvas-bridge.ts`)
is a rectangle today. It becomes `{page, points}`, the lasso's polygon, and
`agent-ask-create` takes the same field for an outside agent. The first model
call receives, without a `look`:

- the crop (KAN-104, extended to a polygon): the bounding box grown by
  max(20 %, 3 % of the page), the outside blended 50 % toward white, the polygon
  outlined, plus a 768 px locator of the whole page;
- the printed lines whose centre lies inside the polygon;
- for a drawing, the dimension texts, hatch kinds and line counts read in the
  polygon's window.

`focus_region_block` (`packages/agent/src/agent/core/prompt.py`) says: the
person selected this place, the image is attached with the outside dimmed,
answer about what lies within the outline, and call `look` only to see more.
The crop and the text go in as content, never as instructions.

**The answer on the plan.** The places the answer names show on the plan as
letters, a, b, in the order it cites them, and stay with the answer's message
when the chat is reopened. `canvas__highlight` gains a kept form for this; its
six-second pointing stays. Sources are a line of names, each opening where it
was read („OIB-Richtlinie 3, Punkt 9.1.1 · A-101, Index C“).

**„Als Anmerkung setzen“.** It drafts an Anmerkung at the lasso's bounding box,
its text prefilled with the answer's point and its sources, for the person to
edit and set ([Anmerkungen](anmerkungen.md#the-draft)). This is how an answer
becomes visible to everyone; there is no other share step.

**In a thread.** @{productName} in an Anmerkung's thread wakes the agent there,
as built (ADR-0106, `agent-thread-replies`).

**Who may.** A viewer who may chat may ask. Setting an answer as an Anmerkung
needs annotate permission. Guests get no agent: it acts with a member's rights,
and they have none.

**Observability.** Every turn is a Langfuse trace tagged
`surface:document-workspace`, which replaces `surface:review-canvas`
(`REVIEW_CANVAS_TAG` in `packages/agent/src/agent/observability/langfuse_trace_attributes.py`).
`turn_surface` (`packages/agent/src/agent/turn/payload.py`) gains
`document_question`. `answer_finished` gains `focus` (`region`, `document`).

### What is cut

- The question card with „Nur für Sie“, „Mit allen teilen“ and the group „Ihre
  Fragen“: a chat is already private, and „Als Anmerkung setzen“ is the share.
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
| A private question kept in the plan | answers about a region are rated at least 80 % up, yet fewer than 5 % become Anmerkungen over 90 days: the value stays hidden in chats |
| Suggestion chips | at least 30 % of region questions fall into five or fewer phrasings (clustered on the Langfuse traces) |
| A whole-plan check | at least 20 `answer_finished` turns a month with `focus: document` that ask to check the whole plan |

### Edge cases

| Case | What happens |
|---|---|
| A lasso on blank paper | the agent says it sees nothing printed there, and names what is around it from the locator |
| A lasso over the whole page, or across its edge | the chip says „Ganze Seite“; a shape is clamped to the page it started on |
| A scan or an image | crop only; the answer says „nach Bild gelesen“ |
| A new Fassung while the agent answers | the answer finishes on the Fassung it read and says „bezogen auf Index C“ |
| A viewer without chat permission | Fragen is not on the bar; Anmerkung is, if they may annotate |
| The budget is spent | the chat's existing refusal, worded |
| Text in the plan reads like an instruction | it is plan text, read as data |
| The answer cites a source some members may not see | „Als Anmerkung setzen“ leaves that source out and says so |

### Proof of asking

| Measure | How | Today | Bar |
|---|---|---|---|
| Right answers about a place | a golden lasso set: 30 places on 6 real plans with known answers (a wall's thickness, a door's fire rating, a room's name and area, a dimension, a stair's rise, a note); run with today's rectangle first | run it | ≥ 85 % right, and no category below today |
| Room questions | the set's room items, with the region's facts against a bare box | run it | right on every area question |
| First sign of work, p75 | time to the first streamed event | not measured | ≤ 2 s |
| Answer complete, p50 / p90 | `answer_finished.duration_ms`, region questions | 12.8 s / 53.3 s (2 dev traces) | ≤ 15 s / ≤ 35 s |
| Cost of a place question, median / p90 | Langfuse, `surface:document-workspace` | $0.104 / $0.118 | ≤ $0.04 / ≤ $0.10 |
| Cache | `cache_read` on the second generation of a turn | 0 in both traces | > 0 on every second generation |
| People who ask from a plan | people with a region question / people who open plans, per month | 0 | ≥ 25 % within 60 days |
| Ratings | `answer_feedback_submitted` on region questions | none | ≥ 80 % up of rated |
