# The frame, and asking the agent

Status: proposed, 2026-12-10. The decisions it needs are collected in
[`document-workspace.md`](../document-workspace.md#open-for-the-owner).

Scope: (A) the frame every object of the document workspace lives in; (B) asking the agent.
Builds on [`document-workspace.md`](../document-workspace.md) and ADR-0218 (2026-12-10). Treats PR #2426
(Abgleich and the room schedule check deleted) as merged.

Source state: branch `refactor/anmerkungen-document-workspace` at `5799df3d72`. Paths without a
prefix are under `apps/workspace/`. `ui/…/review/` is `ui/features/documents/components/review/`.

Data was read on 2026-12-10:
- Production PostHog, project 269895, view `customer_events`, last 90 days unless a row says otherwise.
- DEV Langfuse, 2026-11-12 to 2026-12-10.
- WorkOS flags.

Conventions:
- **Annahme** marks an assumption, and each one says how to check it.
- German UI copy writes {productName} for the product's name.
- In prose the assistant is called "the agent".

---

# Part A: the frame

## A1. Jobs, ranked by value, with evidence

How customers use documents today (production, 90 days):

| What | Count |
|---|---|
| `document_opened` | 477 by 16 people in 4 offices |
| opened from a chat | 316 (66 %) |
| opened from Dateien | 113 (24 %) |
| opened from the archive | 24 |
| opened from the office shelf | 22 |
| opened from the inbox | 1 |
| opened on a desktop | all 477 |
| opened on a tablet or a phone | 0 |
| opened as PDF | 470 |
| opened as an image | 7 |
| clicks on „Prüfansicht öffnen“ (`file-preview-open-review`) | 4, by 3 people in 3 offices |
| Anmerkungen a person created (`annotation_created`, `author_kind=person`) | 2 |
| hint Anmerkungen the agent proposed | 97 (`author_kind` `piloti` 56, `agent` 41) | <!-- brand-history -->
| clicks on a thread's menu (`thread-menu`) | 24, by 8 people in 4 offices |

Each document open is counted from `$current_url`. The event fires at
`ui/features/knowledge/components/use-pdf-document-view-controller.tsx:271`.

So the document is opened, mostly from a chat. The review behind it is almost never entered. The
little review work that exists is people reacting to what the agent proposed.

| # | Job, in the architect's words | Where | Evidence | What the frame owes it |
|---|---|---|---|---|
| 1 | „Ich will den Plan sehen, den mir jemand geschickt hat oder den {productName} zitiert hat, an der richtigen Stelle." | desk | 477 opens, 66 % from a chat; the review behind a button got 4 clicks (0.8 % of opens) | A document opens straight into its workspace from every door, at the cited page and place. |
| 2 | „Ich will den Plan lesen: hineinzoomen, herumfahren, die anderen Blätter." | desk; tablet on site | 470 of 477 opens are PDF; the heavy dev plan b231ea72 has about 500k segments; there is no drag-to-pan (A2.2) | A page that is fast on heavy plans, with pan and zoom people already know. |
| 3 | „Ich will zu dieser Stelle etwas wissen." | desk | 310 turns (`answer_finished`, 90 days) are asked in chat; 0 clicks on any ask entry of the review (B2.1) | Select, then „{productName} fragen“ (Part B). |
| 4 | „Ich will dem Planer sagen, was hier nicht passt." | desk | 2 Anmerkungen by people, 97 by the agent; 24 thread-menu clicks: people work on what the agent proposed | Anmerkung (C) is one key and one click; the agent's proposals are what a first-time user meets. |
| 5 | „Was hat sich in der neuen Fassung geändert?" | desk | the Fassung menu exists only in drawing reviews (`sheet-more-menu.tsx`); no realtime event for a new Fassung (A2.12) | „Fassung ▾“ on every document that has more than one; a banner when one arrives. |
| 6 | „Wie groß ist das?" | desk; site | `drawing-measure` on for every office since 2026-11-25 (WorkOS); `drawing_calibration_set` 1 event in 90 days | Messen (M) and Räume live in the frame's selection model; the scale is asked once (Räume deep). |
| 7 | „Schau dir genau das an." (sending a link) | desk; mail | deep links exist only for an Anmerkung (`lib/open-review.ts`) | One link to any object, which survives Fassungen. |
| 8 | „Auf der Baustelle: Raum finden, nachsehen, Notiz machen." | tablet | 0 tablet opens in 90 days | Works with a finger and a pen; never the design driver until data says so. |

## A2. Today

### A2.1 The doors into a document

| Door | What opens | Code |
|---|---|---|
| Dateien, click a file | the file preview pane. The review only through the ScanEye button „Prüfansicht öffnen“ | `ui/features/documents/components/file-preview-pane-chrome.tsx:278-300` |
| Dateien, its inline actions („Anmerken“, drawing tools) | the review, already in a tool | `components/use-file-preview-controller.tsx:267-320` |
| Chat card or citation | the preview pane in the chat. A review hosted there sends asks into the open chat (`askInChat`) | `ui/features/documents/hooks/use-canvas-ask.ts:286-319` |
| Inbox | `/app/projects/{p}/files?doc=…&review=1&mark=…` | inbox hrefs; `bff/sharing/registry.ts:177` |
| Search, a document hit | the peek with a locus (page and highlight), not the review | `ui/features/search/lib/search-hrefs.ts` (`documentHitHref`) |
| Search, an Anmerkung or review hit | the review | `search-hrefs.ts` (`annotationHitHref`, `documentReviewHitHref`) |
| „Besprechen“ | a chat about the file, not the document | `discuss-document-button.tsx` (used in chrome:96, footer:26, details:169, `InboxItemRow`:520) |

Conditions on these doors:
- The review mounts only inside the file preview, when `pagesInWell`:
  - `file-preview-pane-footer.tsx:59-89`;
  - `use-file-preview-controller.tsx:186`: `canPreview && previewUrl && (shownType === 'application/pdf' || pagePicture)`.
- A URL opens the review only when `urlOpen && addressed && pagesInWell` (`hooks/use-review-link.ts`).

### A2.2 The page view

The renderer:
- pdf.js paints a base raster plus a detail canvas for the visible part (`ui/features/knowledge/components/pdf-page-canvas.tsx`).
- Canvas size is capped (`lib/pdf-raster.ts`):
  - `DESKTOP_MAX_CANVAS_PIXELS = 4096*4096`;
  - `TOUCH_MAX_CANVAS_PIXELS = 5*1024*1024`;
  - `MAX_PIXEL_RATIO = 3`.

Zoom and pan:
- Zoom steps run from 0.5 to 32. `MAX_ZOOM` is 8; `ABSOLUTE_MAX_ZOOM` is 32, reached through print magnification (`lib/pdf-zoom.ts`).
- Pages prerender 150 % of a viewport ahead (`pdf-document-view-helpers.ts:54`); the thumbnail rail prerenders 200 %.
- **There is no drag-to-pan. The page moves by scrolling only.**
- In select mode on a drawing, a mouse drag measures (A2.5).

Timing:
- The detail paint is timed only in development (`[pdf] page N detail WxH (MP) in ms`).
- `document_opened` carries `kind` and `library`. It has no document id, no page count, no time to first paint and no zoom repaint time.
- **Nobody knows how slow a heavy plan is for a customer.**

Heavy plans. Dev document b231ea72 is one page: a site plan and „Grundriss EG 1:200“, a school, with about 500k segments.
- Snap targets keep only the 20,000 longest segments of a page (`packages/agent/src/agent/drawings/sheet_targets.py:26`, `:95-97`, `heapq.nlargest` by length).
  - On a dense page this drops exactly the short linework: symbols, hatching, text strokes.
  - So counting a symbol and snapping fail silently.
  - `truncated` is on the wire (`bff/drawing-tape/snap-wire.ts`), but no file under `ui/features/documents` reads it.
- Reading the rooms of a page refuses above 250,000 barriers (`sheet_rooms.py:45`, `:256-258`), with cause `too_dense`. The copy is „Hier liegen zu viele Linien dicht beieinander. Zoomen Sie näher heran.“ (`i18n/dictionaries/de/files.ts:2557`).
- A single room click reads a window, with at most 40,000 segments (`sheet_room.py:46`).
- **Annahme:** b231ea72 hits both page-wide caps. Check: `totalSegments` and `truncated` of its snap targets, and its room reading cause.

### A2.3 The chrome depends on extension and role, not on the document

The chain of conditions:
- `sheet.drawing = tape.available = canMeasure && canAnnotate` (`components/review/sheet/use-sheet-screen.tsx:149`).
- `canMeasure` = flag `drawing-measure` && `isTapeDocument` (`bff/annotations/service.ts:94-105`).
- `isTapeDocument` = the filename ends in `.pdf` (`bff/drawing-tape/wire.ts:250`).
- The flag is on for every office (WorkOS).

| What | A writer opens a `.pdf` („drawing“) | A viewer opens the same `.pdf` | Any other paged document |
|---|---|---|---|
| Controls | `compact`: no thumbnail rail, no text search, no zoom steps (`document-review.tsx:581`, `pdf-document-view-props.ts:23`) | `full` | `full` |
| Faces of the others | hidden (`review-header.tsx:157`) | shown | shown |
| Fassung menu, compare | in ⋯ (`sheet-more-menu.tsx`) | none | none |
| Intro of the tools | never (`document-review.tsx:142`: `!sheet.drawing`) | shown once | shown once |
| Click on paper | counts or selects a room (A2.5) | sets nothing | sets nothing |

Two consequences:
- A text PDF a writer opens (a Baubescheid, a Baubeschreibung) gets drawing chrome with no search.
- A colleague with fewer rights sees more chrome on the same file.

A `.dxf` gets a PDF rendition (`bff/documents/preview-types.ts:84`) but is never measurable, because its filename is not `.pdf`.

### A2.4 Panel and list

- The list stands beside the page at 1024 px and wider (`LIST_BESIDE_QUERY`, `review-list.ts`); narrower, it is a sheet.
- The column opens by default only when it has content.
- Detected rooms and revisions **replace** the list column (`document-review.tsx:615-621`); they are not tabs beside it. Only one of them is in view at a time, and nothing says the others exist.
- The card docks at the bottom when `(max-width: 639px), (pointer: coarse) and (max-height: 500px)` (`document-review.tsx:71`, `:624-633`).

### A2.5 What a click does on a drawing

`use-sheet-screen.tsx:260-292`, in select mode:

| Pointer | Result | Line |
|---|---|---|
| click on a symbol | starts a count at once (`recount(freshCount(...))`) | 276-280 |
| click anywhere on a scan, or on a vector page with no targets there | starts a count with only a point | 276 (`pointOnly`) |
| click inside a read room | selects the room, shows its card | 283-286 |
| click elsewhere | clears | 288-289 |
| drag | measures (`pointerHandlers.onDrag` → `measureTrace`) | 296-298 |

So "select" starts backend work on a click and measures on a drag. The pointer code is
`sheet/sheet-pointer.tsx`:
- `SLOP_PX = 5`;
- on touch, a hold of `HOLD_MS` arms a drag;
- `touch-pan-x touch-pan-y`.

On non-drawings a drag in a tool draws a rectangle (`review-page-layer.tsx:284-356`, `MIN_REGION = 0.012`). There is no hover anywhere.

### A2.6 Tools and keys

The palette (`document-review/review-tools.tsx:15-28`) holds three entries:
- annotate (C);
- measure (M);
- `chat` ('/').

`chat` is labelled „{productName} fragen“ (`files.ts:1832-1836`). On a drawing it toggles the rectangle ask tool. On any other document it opens **cursor chat**, which only broadcasts to the room's cursors (`cursor-chat.tsx`, `room.sendChat`) and never reaches the agent.

The keys (`document-review.tsx:348-379`):

| Key | Does |
|---|---|
| `?` | the legend |
| `/` | cursor chat |
| `v` | select |
| `c`, `r` | point, region |
| `p`, `a` | the ask tool |
| `j`, `k` | walk the meeting, proposals, or the list |
| `e` | next step |
| Backspace, Delete | remove |

The keyboard aim surface (`review-page-layer.tsx:80-130`):
- the arrows step 0.01 of the page, shift steps 0.05;
- Enter sets the anchor, then the region.

On touch and pen, the tool falls back to select after one use (`backToNavigate`).

### A2.7 Escape

`document-review.tsx:327-344` walks a chain of twelve steps:
1. calibration;
2. typing;
3. `sheet.stepBack`;
4. close the open ask;
5. drop the draft;
6. stop following;
7. clear the tape;
8. clear the measure selection;
9. put the tool back to select;
10. clear the selection;
11. close the room panel;
12. **close the whole review**.

A person who presses Escape once too often loses the page.

### A2.8 The header

`document-review/review-header.tsx`:
- ⋯ (`:72-106`) holds popout, copy link, „Räume erkennen“ and the room schedule. The last two go with #2426 and the design doc.
- `AgentReview` „{productName} prüfen lassen“ (`:160`).
- „Einladen“ (`:161-173`). It is hidden on an older Fassung: `onInvite={revisions.current ? round.onInvite : undefined}` (`document-review.tsx:491`).
- The list toggle (`:175-189`).
- `sheetMore` (`:190`).

### A2.9 Deep links

`lib/open-review.ts` takes these parameters:
- `review`, `mark`, `doc`;
- `tool` (`point`, `region`, `measure`, `count`);
- `back`;
- `spot` (`page:x:y`).

There is no link to a room, a measurement, a count, a change or a Fassung-independent place.

### A2.10 Kinds of document

| Kind | Opens as | Can be measured | Text and search | Agent's eyes |
|---|---|---|---|---|
| vector PDF plan | pages | yes | yes, but no search box in drawing chrome | `look` crop, text lines, vectors via `document-measure` |
| scanned PDF | pages | yes, with a point-only count on click | none or OCR | `look` crop, vision |
| text PDF | pages | yes, with drawing chrome (A2.3) | yes | `look`, text |
| JPG, PNG, WebP (since #2424) | one page (`pagePicture`) | no | no | `look` |
| `.docx`, `.xlsx`, `.pptx`, `.odt`… | pages of a PDF rendition (`preview-types.ts:56`) | no | yes | `look`, text |
| `.dxf` | pages of a PDF rendition (`preview-types.ts:84`) | no | rendition text | `look` |
| `.ifc` | the model viewer (`IfcFilePreview`, `file-preview-pane-document.tsx:72-77`) | n/a | n/a | model tools |

A spreadsheet, as a rendition, breaks a sheet's columns across pages. That is fine for reading and bad for an Anmerkung on a cell.

### A2.11 What teaches today

- **The legend opens itself** on the first visit of each review round. It is stored per round in `localStorage['review.keySeen.<reviewId>']` (`document-review/review-key.tsx:20`, `:48-65`). So it returns for every new round.
- **„So funktioniert ein Planlauf“** is a five-part dialog: balls, pins, done, changes, guests (`how-reviews-work.tsx`; copy at `files.ts:2016-2020`).
- **The intro of the tools** (`lib/review-tools-intro.ts`, `review.toolsIntroSeen`) shows only on non-drawings without touch (`document-review.tsx:140-150`).

None of the three is measured.

### A2.12 Realtime

The document room (`bff/annotations/room-types.ts`) carries:
- presence (`PRESENCE_TTL_MS = 25_000`);
- the cursor, with a cursor-chat field and `selected`, an Anmerkung id of at most 64 characters;
- the viewport;
- activity;
- highlight (`HIGHLIGHT_TTL_MS = 6_000`);
- `annotations.changed`.

Only these publish to it:
- `bff/annotations/agent-work.ts`;
- `annotation-events.ts`;
- `wake-job.ts`;
- `bff/guest-review/guest-service.ts`;
- `bff/realtime/document-channel.ts`.

**No event says a new Fassung arrived.** A person keeps reviewing the old one until they reload.

### A2.13 Guests and viewers

- A guest's review passes `projectId={null}` (`guests/guest-review-page.tsx:72-97`). So there is no agent, and `canMeasure` is false (`bff/guest-review/guest-service.ts:102`).
- For a viewer, the ask composer is offered when `available = enabled && projectId` (`use-canvas-ask.ts:243`). But:
  - the thread needs project `CHAT_PERMISSIONS` (`bff/annotations/document-thread.ts:13-36`);
  - a wake needs a writable document (`wake-job.ts:219`).

  So a viewer can type a question that then fails.

### A2.14 The code

`document-review.tsx` is 653 lines and mounts every feature in one component:
- calibration;
- `useSheetScreen`;
- the intro (140-150);
- the proposal walk (221-239);
- the meeting and revisions;
- the focus request (250-261);
- following (263-289);
- the conflict toast (291-296);
- `closeCard` with its 10 s „restore“ toast (309-325);
- `stepBack` (327-344);
- keys (348-379);
- the menu host (392-400);
- the palette (440-449);
- cursor chat (550-559);
- the page (572-611);
- the panels (615-621);
- the docked card (624-633);
- the list sheet (634-646);
- the announcer (647).

The TS limit is 600 lines of code without imports and comments (`docs/contributing/obligations.md:16`), so every feature added here has to come out elsewhere.

### A2.15 What is broken or missing, in one list

1. The workspace is behind a button: 4 of 477 opens reached it.
2. Select is not select on drawings: a click counts, a drag measures.
3. The chrome follows extension and role (A2.3). A writer loses search and thumbnails on every PDF.
4. The panels replace one another; there are no tabs.
5. Escape ends by closing the review.
6. No realtime event for a new Fassung; „Einladen“ is hidden on an older Fassung.
7. Deep links reach only Anmerkungen. A search hit for a document opens the peek.
8. Three teaching surfaces, one of which opens itself every round; none is measured.
9. „{productName} fragen“ opens cursor chat on non-drawings.
10. Heavy plans: snap and count silently use 4 % of the segments. Room reading refuses. There is no paint timing.
11. A viewer is offered an ask that fails; a guest gets no agent at all.

## A3. Design

### A3.1 The frame in one paragraph

A document opens into its workspace from every door:
- the header on top;
- the page in the middle;
- the bottom bar with the tools and zoom;
- one panel with tabs.

A click selects. A drag on empty paper draws a free shape. Whatever is selected shows a bar at the
selection with what can be done with it, and the panel turns to that object's tab. Two tools stay
for speed: Anmerkung (C) and Messen (M). The agent is asked from a selection (Part B). Nothing is
taught by a legend or a dialog. Every surface says what it does where the person looks.

### A3.2 Opening

**One component, two widths.** The workspace is one component. It runs:
- full-width in Dateien and from a link;
- in the side pane of a chat, which is the door of 66 % of opens.

The file preview pane stops being a separate viewer for paged documents. Its metadata (tags, versions, „Besprechen“) moves into the workspace's ⋯ and into an „Info“ tab of the panel. The quick look in a list (hover, space) stays a peek.

| Door | Opens | URL | Lands on |
|---|---|---|---|
| Dateien, click | the workspace, full width | `/app/projects/{p}/files?doc={id}` | page 1, or the last page this person viewed (per session) |
| Chat card or citation `[N]` | the workspace in the chat's side pane; „Groß öffnen“ (⤢) moves it full width and keeps the conversation one click away | `?doc={id}&page={n}&locus={…}` inside the chat | the cited page, the cited lines lit for 3 s, then a quiet outline |
| Inbox row | the workspace, full width | `?doc={id}&obj=annotation:{id}` | the Anmerkung selected, its thread open |
| Search, a document hit | the workspace | `?doc={id}&page={n}&locus={…}` | the hit lit, the search box filled with the query |
| Search, an Anmerkung | the workspace | `?doc={id}&obj=annotation:{id}` | as for the inbox |
| A copied link (A3.8) | the workspace | `?doc={id}&obj={kind}:{id}` | that object selected |
| From a model, a BCF topic | out of scope: the model viewer | | |

`review=1&mark={id}` and `tool=…` stay accepted forever and map to `obj=annotation:{id}` and to the tool. Links in mail never die.

**Opening states:**

| State | What shows | Copy |
|---|---|---|
| Loading, first paint | the header at once; a page-sized sheet from the first page's dimensions (known from ingest); the panel tabs with „…“ counts | none; the sheet is the message |
| The rendition is still being made (Office, DXF) | the header; a sheet with a quiet progress line | „Vorschau wird erstellt …“; after 20 s: „Das dauert bei großen Dateien länger. Sie können die Datei so lange herunterladen.“ + „Herunterladen“ |
| The rendition failed | the header; a sheet with the reason and the way out | „Diese Datei lässt sich hier nicht als Seiten zeigen.“ + „Herunterladen“ |
| The file is gone (deleted, quarantined) | header with the name struck through | „Dieses Dokument wurde gelöscht.“ / existing quarantine copy |
| No right to read it | no header detail | existing not-found page; never say it exists |
| Ingest not finished (text not read yet) | the page as usual; search and the agent say why they are thin | search: „Der Text wird noch gelesen.“; the composer placeholder: „{productName} sieht bis jetzt nur das Bild der Seite.“ |
| Opened offline (tablet) | the last loaded pages; writes queue | a chip in the header: „Offline · wird gesendet, sobald Sie verbunden sind“ |

### A3.3 The page view

**Moving and zooming.** These follow what people know from PDF markup tools like Bluebeam (**Annahme:** offices in the pilot use Bluebeam or similar; check in the five-person task test, A7).

| Input | Pans | Zooms | Draws a lasso |
|---|---|---|---|
| Mouse | wheel and trackpad (as today); drag with the middle button; space+drag | ctrl or cmd + wheel, pinch on the trackpad, `+` and `-`, `0` fits the page | drag on empty paper |
| Finger | one finger | two fingers | long-press (400 ms, a ring fills under the finger), then drag |
| Pen | never by itself (the hand rests on glass) | with a finger pinch | the pen draws on contact |
| Keyboard | arrows, when no selection | `+`, `-`, `0` | aim (A3.5) |

Why drag is the lasso and not the hand:
- Today no drag pans, so nobody loses a habit inside this product.
- People already move the page by wheel and trackpad.
- The cost of the choice is measured as the "lasso abandoned" rate (A7).

**Pages.** Every document with more than one page gets:
- the thumbnail rail at 1024 px and wider, hidden by default under that;
- „Seite 3 / 12“ in the bottom bar, which opens the rail as a sheet;
- PageUp and PageDown, Home and End.

The rail is no longer turned off on drawings. A plan set of 40 sheets needs it most.

**Search.** ctrl/cmd+F and a search field in the bottom bar's ⋯ on every document with text. It is no longer turned off on drawings. On a scan the field says „Kein Text auf diesen Seiten“.

**Heavy plans.** The renderer stays pdf.js until a measurement says otherwise. The first slice:
1. Adds `document_page_painted` (A4.4) on every first paint and on every detail repaint after a zoom, with time and size.
2. Reads b231ea72 and two more dense real plans for a baseline.
3. Sets bars (A7).

Vectors for the selection are read in the window of the selection (as `sheet_room.py` already does, with at most 40,000 segments), not as the page's top 20,000. Then a count on a dense page finds the short symbol lines inside the lasso. When a window is still too dense, the bar says so where the person looks: „Hier liegen zu viele Linien. Ziehen Sie eine kleinere Form.“

**Kinds of page** (A3.9 has the table): a photo is one page. Its EXIF rotation is applied before the page size is known, so the shares of a pin stay true.

### A3.4 Panel and tabs

| Tab | Shown when | Count beside the name | Empty state |
|---|---|---|---|
| Anmerkungen | always | open Anmerkungen on this Fassung; a filled dot when one is „Bei Ihnen“ | „Noch keine Anmerkungen. Klicken Sie mit C auf eine Stelle, oder ziehen Sie eine Form und wählen Sie „Anmerkung“.“ |
| Räume | rooms were read on at least one page | rooms on the current page, with the total in the tooltip | n/a (hidden) |
| Maße | this person or a colleague measured or counted on this document | quantities on this Fassung | n/a (hidden) |
| Änderungen | an earlier Fassung exists | changes this person has not seen; a dot instead of a number when the engine is still reading | n/a (hidden) |

Order: Anmerkungen · Räume · Maße · Änderungen. It is fixed and never reorders by count, so the position is learned.

The tab that opens:
1. the kind of the linked object, for a deep link;
2. otherwise Änderungen, when this person has unseen changes on the current Fassung;
3. otherwise Anmerkungen.

Selecting an object on the page switches to its tab and scrolls its row into view. That is the teaching: the tabs are learned by use.

**Tab states:**

| State | Shows | Copy (Räume as the example) |
|---|---|---|
| loading | skeleton rows; the count „…“ | none |
| partial | rows read so far; a line at the head | „Räume auf 3 von 5 Seiten gelesen …“ |
| failed on a page | rows of the other pages; a line per failed page with its way out | „Seite 2: zu viele Linien, um alle Räume zu lesen. Klicken Sie in einen Raum, um ihn einzeln zu lesen.“ |
| scan | a line | „Seite 1 ist ein Scan. Räume werden nur gelesen, wenn Sie hineinklicken.“ |

The same four states hold for Änderungen („Vergleiche Seite 4 von 12 …“). The content of each is in the deep design of each object.

**Widths** (`design-language.md` axes):

| Container width | Panel |
|---|---|
| ≥ 1280 px | beside the page, 360 px, can be resized to 280–520 px |
| 1024–1279 px | beside the page, 320 px |
| 640–1023 px | a sheet from the right over the page, opened by the tab strip that stays visible on the right edge |
| < 640 px (phone), or the chat side pane under 640 px | a bottom sheet with three heights: tabs only (56 px), half, full |

The panel never takes the page's scroll. A pointer-coarse device gets 44 px rows.

**Collapse.** `]` toggles the panel; the toggle stays in the header. The panel stays as the person left it, per device (localStorage, read in try/catch).

### A3.5 The selection model

**What can be selected, and which wins under one pointer** (highest first):
1. a pin or an Anmerkung's shape;
2. a Maß;
3. an Änderung;
4. a symbol;
5. a room;
6. paper.

Each module's `hit` answers with a priority. The shell picks the highest, and alt-click cycles through what lies beneath. One click never starts backend work: the click that counts today (A2.5) becomes „Alle gleichen zählen“ on the symbol's bar.

**Hover** (mouse and pen hover only):
- the object under the pointer gets its outline in the ink of its kind;
- a 2 px halo, 120 ms fade;
- the cursor becomes a pointer.

Over paper nothing lights. The cursor stays the arrow and shows the lasso crosshair after 5 px of drag (`SLOP_PX` today). Hover is the first explanation: the room lights before anyone clicks it, so the person learns that rooms are objects.

**Gestures:**

| Gesture | Result |
|---|---|
| click an object | selects it; the bar shows; its tab and row come into view |
| shift-click | adds or removes; the bar offers what fits the set (two rooms: „Zusammenfügen“; several Anmerkungen: „Zuweisen“, „Erledigt“) |
| drag on paper (mouse), pen on paper, long-press + drag (finger) | a free shape; on release it closes with a straight edge back to the start |
| click on paper | clears the selection |
| Escape | clears the selection, one level at a time (below); **never closes the workspace** |
| Enter | the bar's first action, which is „{productName} fragen“ (Part B) for a lasso or an object |
| Tab / shift-Tab, when the page has focus | walks the objects of the current tab on this page, in the list's order; the selection follows |
| J / K | next or previous in the current tab's list, across pages |

**The lasso, exactly:**
- Points are sampled at pointer events and simplified on release (Douglas–Peucker, 0.002 of the page side) to at most 64 points.
- Under 12 px across on screen it is a click.
- If the shape crosses itself, its outer boundary is used.
- It is bound to the page where it started; points past the page's edge are clamped.
- While selected:
  - the paper outside it dims to 50 % toward white (the same dimming the agent's crop uses, B5);
  - its edge is a 1.5 px line in the selection ink with a 4 px dash.
- A lasso that covers more than 85 % of the page area is taken as "this page". The bar says „Ganze Seite“.

**The keyboard alternative** (WCAG 2.5.7, 2.1.1). With focus on the page:
- `L` starts aiming, with a crosshair at the centre of the view.
- The arrows move it 1 % of the page (shift: 5 %).
- Enter sets a corner, the arrows move the opposite corner, Enter closes a rectangle.
- Each corner is announced: „Ecke gesetzt, Seite 2, 34 % von links, 61 % von oben“.

This is today's aim surface (`review-page-layer.tsx:80-130`), kept and given its own key. Single-pointer users get the same through click-click: in aim mode, a click sets a corner and a second click the opposite one.

**The selection bar:**

| Rule | Value |
|---|---|
| Where | centred above the selection's bounds, 8 px gap |
| Flip | below the bounds when fewer than 56 px are left above in the viewport |
| Sides | kept 16 px inside the viewport; when the selection is wider than the view, centred on the visible part |
| Never covers | the selection; when neither above nor below fits, beside it on the side with more room |
| Touch (pointer coarse) | docked at the bottom above the bottom bar and the safe area, full width, 44 px targets |
| While panning or zooming | hidden, back 150 ms after the movement stops |
| Focus | the bar is a toolbar (`role="toolbar"`, arrow keys move inside); Enter on the page runs its first action; Tab from the page reaches it |
| Contents | at most three actions in words, then ⋯; the first is always the one Enter runs |

What each selection offers. The first is the one Enter runs.

| Selection | Bar |
|---|---|
| a lasso | „{productName} fragen“ · „Anmerkung“ · „Hier zählen“ · ⋯ („Link kopieren“, „Ausschnitt speichern“) |
| a room | „{productName} fragen“ · „Anmerkung“ · „Teilen“ · ⋯ („Umbenennen“, „Kein Raum“, „Link kopieren“) |
| a symbol | „Alle gleichen zählen“ · „{productName} fragen“ · ⋯ |
| an Anmerkung | its thread opens instead of a bar; the thread is the bar |
| a Maß | „Anmerkung“ · „{productName} fragen“ · ⋯ („Umbenennen“, „Löschen“) |
| an Änderung | „Gesehen“ · „Anmerkung“ · „{productName} fragen“ |
| two or more rooms | „Zusammenfügen“ · „{productName} fragen“ |
| several Anmerkungen | „Zuweisen“ · „Erledigt“ |

A shortcut shows in each action's tooltip (Kbd). The bar carries no help text.

**Escape, one level at a time**, from the innermost:
1. close an open menu;
2. leave text input (keep the draft);
3. cancel a gesture in progress (a lasso being drawn, a measurement with points);
4. close the composer (a draft with text asks: „Entwurf verwerfen?“ in place, Escape again confirms);
5. put the tool back to select;
6. clear the selection.

That is the end. Closing the workspace is the header's close button or browser back, never Escape. Following a colleague stops on any movement of one's own.

**Selection is shared.** The cursor event carries `selected: {kind, id} | null` instead of an Anmerkung id. A colleague's selection shows as a thin outline in their identity colour (one colour per person everywhere), with their face at its corner. A lasso is not broadcast, because it may be the start of a private question.

### A3.6 The two tools

The bottom bar, centred:
- `[Auswählen V]` `[Anmerkung C]` `[Messen M]` on the left;
- `[−] 100 % [+]` and „Seite 3 / 12“ on the right.

**Anmerkung (C):**
- each click sets a pin and opens its composer;
- a drag sets a region Anmerkung;
- on mouse the tool stays until Escape or V; on touch and pen it falls back to select after one use (today's `backToNavigate`).

**Messen (M):**
- each click sets a point, double-click or Enter ends a line, a click on the first point closes an area;
- the measurement becomes a Maß (Maße deep).

**How a tool explains itself:**
- While a tool is active, one line sits above the bottom bar, in the place the bar's tooltip would be. It is not a tour.
- „Anmerkung: Klicken Sie auf die Stelle · Ziehen für einen Bereich · Esc beendet“
- „Messen: Punkte setzen · Doppelklick beendet · auf den ersten Punkt klicken für eine Fläche“
- The line fades after the first use in that session.

### A3.7 The header

From left to right:
- ← (back to where the person came from, `back`);
- the document's name;
- „Fassung C ▾“;
- the faces;
- „Einladen“;
- ⋯.

| Element | Rule |
|---|---|
| „Fassung C ▾“ | on every document with more than one Fassung, not only drawings. The menu lists each Fassung with date and who uploaded it; the current one is marked „aktuell“. Picking an older one shows the banner „Sie sehen Fassung B vom 12.11. · Zur aktuellen“ |
| Faces | always, drawings included; up to 4 faces, then „+3“. A click on a face: „Folgen“ |
| „Einladen“ | always for a person who may invite. On an older Fassung it invites to the current one, and the dialog says so: „Eingeladen wird zur aktuellen Fassung C.“ |
| ⋯ | „Link kopieren“, „In neuem Fenster“, „Exportieren …“ (Anmerkungen as PDF or BCF, Räume and Maße as Excel), „Herunterladen“, „Info“ (tags, versions, „Mit {productName} besprechen“) |
| Narrow | below 640 px: ← · name (truncated) · Fassung chip · ⋯; faces and „Einladen“ move into ⋯ |

**A new Fassung arrives while the document is open.** The room event `revision.arrived {versionId, label, by}` shows a banner under the header:

> „Fassung D ist da (Anna Huber, gerade eben) · Ansehen“

- The page never switches by itself.
- A draft, an open composer and a running question stay on the Fassung they were made on.
- „Ansehen“ switches, opens Änderungen and keeps the selection when the object exists on the new Fassung (a room by its number, an Anmerkung by its carry).
- The banner stays until the person switches or closes it.

### A3.8 Deep links

`?doc={documentId}&obj={kind}:{id}` with `kind` ∈ `annotation`, `room`, `quantity`, `change`, `question`. It can be combined with:
- `&page={n}`;
- `&at={page}:{x}:{y}:{zoom}`, for a place without an object;
- `&fassung={versionId}`.

| Case | What happens |
|---|---|
| The object is on the current Fassung | it opens selected, its tab in front |
| It is on an older Fassung and was carried | it opens on the current one; the line „Aus Fassung B übernommen“ in its thread |
| It is on an older Fassung and was not carried | that Fassung opens with the older-Fassung banner |
| Deleted | the document opens; toast: „Diese Anmerkung gibt es nicht mehr.“ (room, Maß, Änderung: „Dieser Raum …“, „Dieses Maß …“, „Diese Änderung …“) |
| A private question of someone else | the document opens; toast: „Dieser Link führt zu einer privaten Frage.“ No content, no author |
| No right to the document | the not-found page |
| A guest link | the guest's own review page, as today |

„Link kopieren“ on any selection copies such a link. For a lasso the link is the place (`at`), not the shape. The agent cites objects with the same links (B5).

### A3.9 Kinds of document

| Kind | Workspace | Tabs that can show | What changes from today |
|---|---|---|---|
| vector PDF plan | full | all four | the chrome no longer depends on the role; thumbnails and search stay |
| scanned PDF | full | Anmerkungen, Maße, Änderungen (vision); Räume only for rooms a person clicked | a click no longer counts; „Hier zählen“ on a lasso uses vision and says so: „Gezählt nach Bild, bitte prüfen“ |
| text PDF (Bescheid, Beschreibung) | full; Messen only after a person turns it on in ⋯ („Messen einschalten“) | Anmerkungen, Änderungen | the chrome is chosen by content: no vectors of drawing kind on page 1 → a text document. **Annahme:** the ingest already classifies drawing versus text per page (`document-visual-details-get` showed the plan type of b231ea72); check which field holds it |
| photo (JPG, PNG, WebP) | full, one page | Anmerkungen | the lasso and the agent work as on a scan |
| Office (`.docx`, `.xlsx`) via rendition | full | Anmerkungen, Änderungen (text) | an Anmerkung keeps its page share on the rendition; a new rendition after a new Fassung is a new Fassung |
| `.dxf` | full; Messen at the DXF's own units (Maße deep), not off by extension | all four | `isTapeDocument` asks "has vectors and a scale", not ".pdf" |
| `.ifc` | the model viewer, not this workspace | | shared: the header, „Einladen“, deep links into model marks (BCF) |

### A3.10 What goes, and what working behaviour must survive

| Goes | Why | Survives, and where it goes |
|---|---|---|
| Cursor chat (`cursor-chat.tsx`, `/`, the cursor's `chat` field) | nothing reaches the agent and it was labelled as if it did; ephemeral text nobody can read later | nothing: a remark that matters is an Anmerkung |
| The legend that opens itself (`review-key.tsx`, `useReviewKey`) | teaches by interruption, every round | the ball colours explain themselves through the group headers „Bei Ihnen“ / „Bei Anna“ |
| „So funktioniert ein Planlauf“ (`how-reviews-work.tsx`) | a dialog nobody opens | the round's states in the round header, in words („Runde 2 · 3 von 5 erledigt“) |
| The tools intro (`lib/review-tools-intro.ts`) | shown on non-drawings only | the tool line (A3.6) |
| „{productName} prüfen lassen“ in the header and ⋯ (`agent-review.tsx:35`, `sheet-more-menu.tsx:46`, `:58-62`) | a second door to one ask | the suggested question „Plan prüfen“ / „Dokument prüfen“ in the composer at the foot of Anmerkungen (B3.7) |
| The ask tool (`p`, `a`, the palette's `chat`) | asking starts from a selection | Enter on any selection |
| „Hier fragen“ in the paper menu (`sheet-menu.tsx:188-189`) | a point is not a place | right-click on paper keeps „Hier anmerken“, „Messen ab hier“, „Link zu dieser Stelle“ |
| Click-to-count, drag-to-measure in select mode (`use-sheet-screen.tsx:276-280`, `:296-298`) | select must select | „Alle gleichen zählen“ on a symbol's bar; Messen (M) |

What must survive:

| Behaviour | Where it is today |
|---|---|
| The measurement discard toast „Wiederherstellen“ for 10 s | `document-review.tsx:309-325` |
| Following a colleague | `:263-289` |
| The conflict toast when two edit one thread | `:291-296` |
| The meeting walk (J/K) and its people | `meeting` |
| The proposal walk | `:221-239`: it becomes the „Von {productName} vorgeschlagen“ group with J/K |
| The announcer for screen readers | `:647` |
| Touch falls back to select after one use | `backToNavigate` |
| Keyboard aim | now behind `L` |
| `back` | the way home |
| Every `review=1&mark=` link ever sent | aliased |

### A3.11 The code shape

The design doc's interface has five members. Tested against what the shell needs:

| Need | Where today | Member it needs |
|---|---|---|
| The tab's states, not just a count | `DetectedRoomsPanel` loading and failure | `tab: { label; count: number \| null; status: 'idle' \| 'loading' \| 'partial' \| 'failed'; shown; attention?: boolean }` |
| A hit that is not ready (rooms still reading) or needs the server (a symbol on a dense page) | `use-sheet-screen.tsx:260-292` | `hit(page, at): Hit<Item> \| null` with `priority`; a pending hit shows hover only, never a click to nowhere |
| The selected object's card | `ReviewCardSheet`, `RoomCard` | `Card: ComponentType<{ item; docked: boolean }>` |
| Escape inside the object (a measurement with points) | `sheet.stepBack` `:543-557` | `stepBack(): boolean` |
| J/K across pages | `review.step` | `order(): Item[]` |
| A deep link | `open-review.ts` | `id(item)`, `parse(id)`, `href(item)` |
| Asking the agent about it | `askRoom` sends a box (`:350-356`) | `facts(item): ObjectFacts`: a typed fact sheet for the agent (B5) |
| A set selection | none | `actions(items: Item[])` |
| The Fassung | revisions in the review | `scope: { versionId }`, passed in; the module reads its rows for that Fassung |
| The shared selection | cursor `selected` | the shell broadcasts `{kind, id(item)}` |
| The layer | `pageLayer` `:515-536` | `PageLayer` as designed, with `selected` and `hovered` passed in |

```ts
interface WorkspaceObject<Item, Id extends string = string> {
  kind: 'annotation' | 'room' | 'quantity' | 'change'
  tab: TabState                                     // label, count, status, shown, attention
  List: ComponentType<{ selected: Id[] }>
  PageLayer: ComponentType<{ page: number; selected: Id[]; hovered: Id | null }>
  Card: ComponentType<{ item: Item; docked: boolean }>
  hit(page: number, at: PagePoint): { item: Item; priority: number } | 'pending' | null
  actions(items: Item[]): SelectionAction[]         // the first is what Enter runs
  facts(item: Item): ObjectFacts                    // what the agent receives about it
  order(): Item[]                                   // J/K and Tab
  id(item: Item): Id
  stepBack(): boolean                               // Escape inside the module; false when nothing to undo
}
```

**The shell**, under `ui/features/documents/workspace/`:
- `document-workspace.tsx` mounts the header, page, bottom bar, panel, selection bar and announcer;
- `use-selection.ts` holds the selection, hover, lasso and Escape chain;
- `use-workspace-link.ts` reads and writes the URL;
- `lasso.ts` handles points, simplification and hit-testing.

**The modules:**
- `objects/annotations/`;
- `objects/rooms/`;
- `objects/quantities/`;
- `objects/changes/`;
- `ask/`, the composer and thread for questions. It is not a fifth object; it is reached from `actions`.

Measured against the 600-line limit:
- the shell's largest file is the selection model, about 250 lines (**Annahme**, from today's `review-page-layer.tsx` at 567 lines doing pointer, aim and layer at once);
- `document-review.tsx` (653 lines) is deleted at the end, not refactored in place.

The shell is tested through the interface: a fake module with two items proves hit priority, Escape, Enter, J/K and the deep link without a page.

### A3.12 First use, untaught

| A first-time user meets | What explains it |
|---|---|
| The page | it is a PDF; scrolling and pinching work as everywhere |
| Rooms lighting under the pointer | hover; the panel tab „Räume 12“ appears when they are read |
| A click on a room | the bar „{productName} fragen · Anmerkung · Teilen“; the panel jumps to Räume with the row in view |
| A drag on paper | the shape stays with the outside dimmed; the bar names three things to do with it |
| The agent's proposals | the group „Von {productName} vorgeschlagen (3)“ at the top of Anmerkungen; each pin dashed; „Übernehmen“ / „Verwerfen“ on each |
| C and M | their names on the bottom bar with the key beside; the tool line while active |
| A new Fassung | the banner, then Änderungen opens with its summary line |
| Escape | it only takes back, so trying it is safe |

Nothing opens by itself on first visit, and nothing needs dismissing.

## A4. Data and operations

### A4.1 Tables

The frame needs no new table. It changes:
- the cursor event's `selected` becomes `{kind, id}` (`bff/annotations/room-types.ts`);
- a new room event, `revision.arrived`, published from the upload of a Fassung (`bff/documents/shelf-upload.ts` for `document-revision-upload`) through `bff/realtime/document-channel.ts`;
- `chat` is removed from the cursor event.

### A4.2 BFF module

`bff/workspace/` (new, small) has two jobs:

**`resolveWorkspaceLink(session, docId, obj)`** returns `{versionId, page, at, tab, state: 'found' | 'carried' | 'older' | 'deleted' | 'private'}`.
- It asks each object's module for its row with `documentVisibleTo(reader)` ANDed, per AGENTS.md.
- For `question` it also ANDs the question's visibility (B4).

**`documentKindOf(doc)`** returns `'drawing' | 'text' | 'picture' | 'rendition'` from what ingest knows. It replaces `isTapeDocument` as the chrome decision. `canMeasure` stays the permission.

### A4.3 Operations (headless-first)

| A person can | Operation | Exists |
|---|---|---|
| open a document and read its pages | `document-get`, `document-version-content-get` | yes |
| switch Fassung | `document-version-list`, `document-revision-list` | yes |
| invite | `review-guest-invite` (guests); the round invite | yes / **Annahme:** the round invite is an op; check `bff/agent-api/catalog` for the round |
| copy a link to an object | `document-object-link` → `{href}` for `{documentId, kind, id}` or `{documentId, page, at}` | **new**: the agent uses it to cite objects in chat (B5) |
| resolve a link | `document-object-resolve` (the same `resolveWorkspaceLink`) | **new** |
| export | `document-annotations-export` | yes; Räume and Maße exports in their deep designs |
| see who is here | none: presence stays a person's surface | deliberately not an op |

### A4.4 Events (PostHog, server-side where the server knows, else client)

| Event | Where | Properties |
|---|---|---|
| `document_workspace_opened` | client, once per document per session | `door` (`files`, `chat`, `inbox`, `search`, `link`, `archive`, `shelf`), `document_kind`, `pages`, `fassungen`, `obj_kind` (deep link), `width_class` (`wide`, `medium`, `narrow`, `phone`), `pointer` (`fine`, `coarse`), `role` (`writer`, `viewer`, `guest`) |
| `document_page_painted` | client, first paint per page and each zoom repaint, sampled 100 % for 30 days | `phase` (`first`, `detail`), `ms`, `megapixels`, `zoom`, `ops` (pdf.js operator count of the page, as the density proxy), `document_kind` |
| `workspace_selected` | client, debounced, one per selection | `kind` (`lasso`, `room`, `symbol`, `annotation`, `quantity`, `change`, `set`), `input` (`mouse`, `touch`, `pen`, `keyboard`) |
| `workspace_action_chosen` | client | `action` (`ask`, `annotate`, `count`, `split`, `merge`, `seen`…), `from` (`bar`, `enter`, `menu`, `key`), `selection_kind` |
| `workspace_lasso_abandoned` | client, a lasso cleared within 2 s with no action | `ms`, `input` |
| `workspace_revision_banner` | client | `action` (`shown`, `viewed`, `closed`) |
| `workspace_link_opened` | server, at resolve | `obj_kind`, `state` |

A client event carries no document content, only ids and counts. `configs/product-features.yaml` gets the workspace's feature events, so `feature_events` counts them beside `docs.annotations` (lines 166-178).

## A5. The agent (in the frame)

- The agent can open nothing for a person. It cites with `document-object-link`, so a chat answer says „Raum 1.05 [→]“ and the link opens the workspace with the room selected. Today it can only cite a page and lines (`locus`).
- The agent's presence is a face in the header while it works on this document: „{productName} liest Seite 2“, from the existing activity event (`bff/annotations/agent.ts`, look → `reading`).
- `canvas__highlight` keeps its six seconds for pointing during a turn. What the agent wants to keep goes into its reply (B5).

## A6. Edge cases

| Case | What happens | Why |
|---|---|---|
| b231ea72 (about 500k segments), zoom to 8× | the base raster stays; the detail canvas paints the view; a lasso reads vectors in its window only | the window read is bounded at 40,000 segments; the page cap no longer decides |
| A lasso on a dense area still over 40,000 segments | the bar: „Hier liegen zu viele Linien. Ziehen Sie eine kleinere Form.“; „{productName} fragen“ still works (crop and text) | the agent's crop does not need vectors |
| 80-page plan set | the rail virtualised; „Seite 3 / 80“; Räume reads pages as they come into view, the tab says „Räume auf 6 von 80 Seiten gelesen“ | reading 80 pages up front costs minutes and money nobody asked for. **Annahme:** room reading costs per page; check the drawing reader's time per page |
| Mixed page sizes (A0 plan, A4 legend) | each page its own size; zoom „Seite einpassen“ per page | shares are per page |
| A rotated page (/Rotate 90) | the page shows upright; shares are in the displayed frame | as pdf.js does today. **Annahme:** pins on rotated pages are stored in the displayed frame; check one rotated plan |
| A photo with EXIF rotation | shown upright; pins stay | #2424 |
| A scan | no hover on rooms until one is clicked; a lasso is the main gesture | no vectors |
| The rendition never arrives | after 20 s the download offer; after failure the failed state | A3.2 |
| A new Fassung arrives while a person draws a lasso or types | the banner shows; nothing else moves | A3.7 |
| A new Fassung arrives while the agent answers | the answer stays on the Fassung it read; its thread says „bezogen auf Fassung C“ | B6 |
| Two people select the same room | both outlines show in their colours; nothing locks | selection is not ownership |
| Two people edit one room's name | the last write wins, the other sees the conflict toast that exists today | `document-review.tsx:291-296` |
| A viewer | the same chrome; the bar offers what they may do („{productName} fragen“ when they may chat in the project; „Anmerkung“ only with annotate) | the role decides actions, not chrome |
| A guest | their review page; no agent; no Messen | `guest-service.ts:102`, `guest-review-page.tsx:72-97` |
| The person loses access while the document is open | the next request fails; the page says „Sie haben keinen Zugriff mehr auf dieses Dokument.“ and closes on OK | never show more than they may see |
| The document is deleted while open | the room event `document.deleted` (to add beside `revision.arrived`): „Dieses Dokument wurde gelöscht.“ | same |
| Tablet on site, connection drops | pages already loaded stay; an Anmerkung queues; the header chip „Offline“ | **Annahme:** the existing client has no write queue; check `bff/annotations/client.ts`; if it does not, the composer says „Nicht gesendet. Erneut senden“ |
| Tablet in portrait, 768 px | the panel is a sheet from the right with the tab strip on the edge | A3.4 |
| Phone | page, select, Anmerkung, the agent; no Messen | 0 phone opens; precision is not possible at that size |
| Keyboard only | Tab into the page, Tab through objects, `L` to aim, Enter to act, Escape back | A3.5 |
| Screen reader | the announcer says each selection: „Raum 1.05 Zimmer, 13,10 m², ausgewählt. Aktionen: {productName} fragen, Anmerkung, Teilen“ | today's announcer, given the facts |
| Browser back | the previous selection, then the previous page of the app | the URL carries `obj` |
| Escape pressed six times | the selection is empty; the workspace stays | A3.5 |
| An old `review=1&mark=` link | works | aliased |
| Print magnification over 8× | zoom up to 32× | `lib/pdf-zoom.ts` |
| Office shelf document (no project) | the workspace without the agent's project context; the agent answers with office shelf scope | `focus_shelf` exists in `wakeMessage` |
| Two windows on one document | both are presences of one person; selection per window | the cursor event is per connection |

## A7. Proof

| Measure | How | Today (baseline) | Bar |
|---|---|---|---|
| Share of document opens that reach the workspace | `document_workspace_opened` / `document_opened` | 4 / 477 = 0.8 % (review opens / opens, 90 days) | 100 % by construction; what matters is the next line |
| Share of opened documents with a selection | `workspace_selected` per `document_workspace_opened` | not measured; the review proxy is 0.8 % | ≥ 20 % within 60 days of shipping |
| An action after a selection | `workspace_action_chosen` / `workspace_selected` | n/a | ≥ 40 % |
| Lasso abandoned | `workspace_lasso_abandoned` / lassos | n/a | ≤ 15 %; above it, test the hand as the mouse default |
| First paint, p75 | `document_page_painted{phase=first}` | not measured (development log only) | ≤ 1.5 s; ≤ 4 s on b231ea72 |
| Zoom repaint, p75 | `document_page_painted{phase=detail}` | not measured | ≤ 400 ms; ≤ 1.2 s on the densest decile by `ops` |
| Deep links that resolve | `workspace_link_opened{state}` | n/a | ≥ 99 % `found` or `carried`; every `deleted` names the object |
| Escape closing by accident | close then reopen of the same document within 10 s | not measured | ≤ 2 % |
| Six first-day tasks (design doc) | five people from pilot offices, before and after; the browser agent on each change | before: run on today's build. „Share a question with the round“ and „fix room 1.05's outline“ cannot be done today, so they count as failed | every task done without help by every tester; time per task lower than today |
| Tablet | the same six tasks on an iPad, two testers | none | every task done; no target under 44 px (the WCAG gate) |

## A8. Decisions for the owner

1. **Does every paged document open straight into the workspace, with the separate preview and „Prüfansicht öffnen“ gone?** Yes. The button got 4 clicks against 477 opens. One door costs one moved metadata panel, about a week, and the review's reach goes from 0.8 % to every open.
2. **On a mouse, does a drag on empty paper draw the lasso, with pan by wheel, space or the middle button?** Yes. No drag pans today, so no habit breaks. It costs nothing to switch if `workspace_lasso_abandoned` goes over 15 %.
3. **Does the chrome follow the kind of document instead of extension and role?** Yes. It gives writers back search and thumbnails on every PDF and ends the writer and viewer split. Small effort: `documentKindOf` plus deleting `compact`.
4. **Does a chat card open the workspace in the chat's side pane, with „Groß öffnen“, rather than navigating to Dateien?** Yes. 66 % of opens come from chat, and leaving the conversation loses the question. Medium effort: the same component at two widths.
5. **Does Escape stop at "nothing selected" and never close the workspace?** Yes. It costs no effort, and accidental loss of the page goes to zero.
6. **Does a new Fassung show a banner and never switch by itself?** Yes. Switching under a person's hand loses drafts. It needs one room event and one banner.
7. **Is `obj=kind:id` the one deep-link form, with `review=1&mark=` aliased forever?** Yes. Mail links never die, and the alias is a few lines.
8. **Does a phone get page, select, Anmerkung and the agent, but not Messen?** Yes. There were 0 phone opens in 90 days, and precision is not possible there. It saves building precision touch-measure now.
9. **Are vectors for a selection read in its window instead of from the page's 20,000 longest segments?** Yes. It fixes symbol counting on dense plans with a reader that already exists (`sheet_room.py`). It costs one server call per lasso.
10. **Should `document_page_painted` go to 100 % of paints for 30 days?** Yes. At about 160 opens a month the volume is trivial, and it is the only way to know heavy-plan speed.
11. **Should cursor chat, the legend, „So funktioniert“ and the intro go without a replacement surface?** Yes. Nothing reached the agent, the legend interrupts every round, and nothing measured any of them. Deleting them saves code.

## A9. Not built, and why

| Not built | Why |
|---|---|
| A new renderer (tiles, WebGL) | no paint timing exists; measure first (A7), decide after |
| Drag with the hand as a separate tool | wheel, space and the middle button cover it; one tool fewer to explain |
| A tour, a legend, „Was ist neu“ | the design teaches by use; ADR-0218 |
| Side-by-side Fassungen in the frame | belongs to the Änderungen deep design (overlay, hold, swipe) |
| A live spreadsheet grid for `.xlsx` | the rendition is enough to read and annotate; a grid is its own product |
| IFC in this workspace | the model viewer is a different page with its own selection (BCF) |
| Offline-first with a write queue | 0 tablet opens; ship the offline chip and the resend button first |
| Per-person saved layouts beyond the panel's open state | nobody asked; localStorage per device is enough |
| Precision measuring on a phone | A8.8 |

---

# Part B: asking the agent

## B1. Jobs, ranked by value, with evidence

| # | Job | Where | Evidence | What asking owes it |
|---|---|---|---|---|
| 1 | „Was ist das hier, was steht da?“: a detail of someone else's plan | desk | 310 turns in 90 days are asked in chat; 66 % of document opens come from a chat, so people ask, then look | The question starts where the person looks, and the agent sees the shape, not a box. |
| 2 | „Passt das so?“: this detail against the rules (OIB, Bauordnung, the project's Bescheid) | desk | the chip „Gegen OIB prüfen“ exists (`use-canvas-ask.ts`, intent `oib`); the agent's purpose (VISION.md) | Suggested questions from the project's jurisdiction; sources that open. |
| 3 | „Schau den ganzen Plan durch.“ | desk | 97 unasked hints on about 50 documents in 4 offices, none dismissed; acceptance is not recorded (`service.ts:411-415` emits close and reopen only) | A whole-document ask whose findings are proposals the person takes or drops, measured. |
| 4 | „{productName}, mach das hier für uns.“ in a shared Anmerkung | desk | `agent-thread-replies` on for all since 2026-11-30; 0 thread-wake traces on dev in 14 days | @{productName} in a thread answers for everyone, one at a time, knowing the thread. |
| 5 | „Formulier mir die Rückfrage an den Planer.“ | desk | the chip „Rückfrage formulieren“ | The answer can become the shared Anmerkung's text without copying. |
| 6 | „Wie viele / wie groß?“ through the agent | desk; site | count and room tools exist | Asking about a selected room or count gives the agent the facts; the work itself belongs to Räume and Maße. |

Nobody uses the review's asking today: 0 clicks on any ask entry in 90 days (B2.1). The design is for the first use.

## B2. Today

### B2.1 The entry points

Eleven entry points reach the agent from the review, one looks as if it does, and one sits outside the review. Customer clicks are by `data-testid`/`data-attr` in `elements_chain`, production, 90 days.

| # | Entry | File:line | What is sent | Clicks | Survives as |
|---|---|---|---|---|---|
| 1 | Header „{productName} prüfen lassen“ | `document-review/agent-review.tsx:35` | `region: null`, `effort: medium`, the seed „Dieses Dokument prüfen und die Befunde als Anmerkungen an die Stellen setzen …“ (`files.ts:1814-1816`) | 0 (`review-with-agent`) | the suggested question „Plan prüfen“ in the document composer |
| 2 | ⋯ „prüfen“ on drawings | `sheet-more-menu.tsx:46`, `:58-62` | same as 1 | 0 | goes (same as 1) |
| 3 | Palette „{productName} fragen“ (`/`) | `review-tools.tsx:21` | on drawings: the rectangle tool; elsewhere: cursor chat (nothing reaches the agent) | 0 (`review-tool-chat`) | goes |
| 4 | Keys `p`, `a` | `document-review.tsx:360` | the rectangle tool with aim | n/a | goes; Enter on a selection |
| 5 | Paper menu „{productName} hier fragen“ | `sheet-menu.tsx:188-189` (`files.ts:2296`) | a point grown to `POINT_BOX` | 0 (`sheet-menu-ask`) | goes |
| 6 | Room card „Zu diesem Raum fragen“ | `use-sheet-screen.tsx:446` → `askRoom` `:350-356` | the room's bounding box only; no number, name or area | n/a | „{productName} fragen“ on a selected room, with its facts |
| 7 | Thread ⋯ „{productName} fragen“ | `thread-card.tsx:185` | the Anmerkung's box and `annotationId`, a private answer card | 24 clicks on `thread-menu` in total; per item unknown | @{productName} in the thread |
| 8 | A reply with @{productName} or the agent chip | `thread-card.tsx:98-118` → the server wake (`bff/annotations/wake.ts:45-53`); a client ask when wake is off | the reply text and the box (`wake-job.ts:54-77`) | n/a | stays; the one runner |
| 9 | Draft „{productName} dazu fragen“ | `thread-card/draft-card.tsx:82-87` (`files.ts:2730`) | the draft's place, the text as a question | n/a | becomes: a draft's „An {productName}“ chip makes it a private question |
| 10 | „An {productName} delegieren“ | `thread-card.tsx` delegate (`files.ts:2731`) | wake trigger `assigned` | n/a | stays |
| 11 | „{productName} prüfen lassen, was behoben ist“ | `check-fixed.ts:53-60` (`files.ts:2756-2757`) | `region: null`, `effort: medium`, `checkFixed` scope | n/a | moves to Änderungen' verdicts (Änderungen deep) |
| 12 | Cursor chat „Kurz etwas sagen“ | `cursor-chat.tsx` (`files.ts:1975-1977`) | the room only; **never the agent** | n/a | goes |
| 13 | „Mit {productName} besprechen“ | `discuss-document-button.tsx` | navigates to a chat about the file | 1 (`discuss-document`) | stays in ⋯ „Info“; it is chat, not the workspace |

Answer-card actions that were never clicked: reopen (`agent-ask-reopen`) 0.

### B2.2 What the agent receives

The wire is `FocusRegion {page, x, y, w, h, annotation_id?}`, page shares (`lib/canvas-turn-client.ts`, `canvasUserMessage`, clamped). `focus_region_block` (`packages/agent/src/agent/core/prompt.py:45-82`) tells the model: „The person drew a frame on page … Look at it before you answer: `look` …“.

So:
- **The shape is lost.** Only a rectangle exists (`CanvasAskRegion`, `use-canvas-ask.ts:24-30`). A room is sent as its bounding box (`askRoom`), which takes in parts of the neighbours.
- **The pixels are not sent.** The model spends a turn calling `look` to get the crop:
  - 3.5–4.9 s per call in the traces below;
  - plus a generation to decide to call it.
- **The object is not sent.** No room number, name, area, scale state, Maß or change.
- **The thread is not sent.** A wake sends the reply text only (`wake-job.ts:54-77`). The agent sees the earlier replies only if it calls `canvas__marks`.
- **What the crop is:** `look` returns the crop plus the printed text lines inside it (`tools/look/register.py:47-58`), with an optional second vision reader (`look-reading`, $0.002–0.018, 2–7.5 s per call). The budget is 6 looks per turn, 2 of them whole pages (ADR-0128).
- **The context around the region:** KAN-104 (`docs/roadmap/look-region-context-spec.md`) designs it and none of it is built:
  - the region grown by max(20 % of its side, 3 % of the page);
  - the outside blended 50 % toward white;
  - a `#00A3FF` outline;
  - a 768 px locator.

### B2.3 Where the answer lives

| Fact | Code |
|---|---|
| Asks live in React state only, and are cleared when the document changes | `use-canvas-ask.ts:232-241` |
| Closing the card when done discards the ask | `agent-answer-card.tsx:118`: `working ? piloti.open(null) : piloti.dismiss(ask.id)` | <!-- brand-history -->
| The record is a hidden chat per (document, person): `s_<uuidv5('grid:document-thread:doc:user')>`, titled „{name} · Prüfansicht“ | `bff/annotations/document-thread.ts:13-36`; `files.ts:1895` |
| The only way back is „Im Chat öffnen“ | `conversationHref` |
| A second question while one runs is merged into the running turn as a steer, with no sign it was | `use-canvas-ask.ts:321-333` |
| In a chat-hosted review, asks go into the open chat, not the document thread | `askInChat`, `:286-319` |
| Sources: at most 4, file name and page, not clickable | `agent-answer-card.tsx` |
| The agent's highlight disappears after 6 s | `HIGHLIGHT_TTL_MS` |
| „Als Anmerkung behalten“ copies the answer text into a new Anmerkung (kind `hint` or `question`); the question, the sources and the place's crop are lost | `agent-answer-card.tsx` |
| „In den Verlauf übernehmen“ copies it as a reply | `agent-answer-card.tsx` |

### B2.4 The wake runner

| Fact | Code |
|---|---|
| Triggers `thread_mention` (the reply addresses the agent), `thread_reply`, `assigned` | `wake.ts:45-53` |
| Limits 6 per Anmerkung per hour, 50 per person per day | `wakeLimits` |
| Statuses queued, started, answered, stopped, suppressed, refused, failed | table `agent_wakes` (`bff/db/schema/document-annotations.ts:338`) |
| Runs only on a writable document | `wake-job.ts:219` |
| Runs **in the actor's per-document conversation** | `:256` |
| Sends `if_idle: true`; when the actor's conversation is busy it waits 15 s, doubling to at most 5 min, 12 times (about 43 min), then fails | `MAX_WAKE_WAITS`, `waitAfter`, `:291-292` |
| The user line written is „{who} in Anmerkung {n}: „…““ | `triggerLine`, `wake-job.ts:49-52`, written by `recordTrigger` (`:79`) |
| Stop cancels the headless turn | `wake-stop-job.ts` |
| If the agent does not reply, its answer text is posted as a reply | `turn/annotation_reply.py`, `fallback_reply_request` |

**Two people asking at once in one Anmerkung run two turns in two conversations.** Neither sees the other's question or answer unless it reads the marks. Both reply into the same thread.

### B2.5 Cost and latency (DEV Langfuse)

| Trace | Date | Total | Generations | Cost | Tools |
|---|---|---|---|---|---|
| `558449fa…` | 2026-12-08 | 53.3 s | 5 | ≈ $0.118 | look 4.9 s, read_file, canvas__highlight, look 3.5 s |
| `c1361549…` | 2026-12-03 | 12.8 s | 3 | ≈ $0.104 | look 3.5 s, canvas__highlight |
| golden median chat turn, run 27af78ad | | 10.5 s | | $0.0193 | |

Notes on the traces:
- The model is `openai/gpt-6.1-terra`.
- In both traces the first two generations each wrote the prompt cache: 31,716 and 35,908 tokens in one, 36,418 again in the second generation of the other.
- **Annahme:** the cache prefix breaks between the calls of a canvas turn, probably because of the focus or region block before the stable prefix. Check on ten more `surface:review-canvas` traces: does `cache_read` stay at 0 on the second generation?
- A region question costs 5–6 times a median chat turn.
- There are only 2 review-canvas root traces on dev in four weeks, and no `trigger:thread_*` or `trigger:assigned` trace in the last 14 days.

### B2.6 Observability

- `turn_surface()` (`packages/agent/src/agent/turn/payload.py:38-41`) returns:
  - `annotation_thread` when `reply_in_thread`;
  - `review_canvas` when a region is set;
  - otherwise `chat`.

  **A whole-document ask from the review is traced as `chat`** and cannot be told apart.
- The tag is `surface:review-canvas` (`observability/langfuse_trace_attributes.py:94-111`). The metadata `thread_reply` is `replied`, `skipped` or `skipped_withheld`, with the score writer `thread-reply`.
- PostHog has no ask event. `answer_finished` (310) has no surface or trigger property.
- Accepting a proposal emits nothing.

### B2.7 Permissions

| Who | Today |
|---|---|
| Writer with chat | everything |
| Viewer | the composer shows (`available = enabled && projectId`); the thread needs `CHAT_PERMISSIONS`; a wake needs write: fails late |
| Guest | no agent (`projectId={null}`) |
| Agent's writes | `canvas__highlight`, `canvas__mark`, `canvas__reply` and others call `shared_write_refusal()`: refused when the turn read restricted or confined content or drew on other projects (`packages/agent/src/agent/tools/canvas/policy.py:14-20`); the BFF requires `requireNoPersonalShelfEgress` (`bff/annotations/agent.ts`) |

### B2.8 Proactive help today

- The `new_document` trigger (`bff/document-check/check.ts`) proposes at most `MAX_FINDINGS` hint Anmerkungen when documents contradict.
- Limits: `DEFAULT_DAILY_LIMIT = 25`, `DEFAULT_MAX_BATCH = 10` (`settings.ts`).
- **Annahme:** this is the source of the 97 hints. Check: the `trigger:new_document` tag on the traces that created them.
- None was dismissed. Whether any was accepted is unknown.

### B2.9 Broken or missing, in one list

1. The answer is lost on close and lives in browser state; the record is a hidden chat.
2. The agent gets a rectangle, not the shape, the object, the pixels or the thread.
3. A second question is silently merged into the first.
4. Two askers in one thread run in parallel, blind to each other.
5. Sources do not open; the highlight disappears after 6 s.
6. „Behalten“ copies text and loses question, sources and place.
7. Cost is 5–6× a chat turn; the cache is written twice.
8. A whole-document ask is traced as chat; PostHog has no ask event; acceptance of proposals is not recorded.
9. Eleven doors, none used.
10. A viewer is offered an ask that fails.
11. The intent `oib` hard-codes one country's guideline into a client enum.

## B3. Design

### B3.1 One way to ask

1. Select: a lasso, a room, a symbol, a Maß, an Änderung or an Anmerkung.
2. Choose „{productName} fragen“, or press Enter.
3. A composer opens at the selection, addressed to the agent.
4. Send.

What exists from then on:
- The question is a **private question**: an Anmerkung with `visibility = private`, at that place, owned by the asker.
- Its thread holds the question, the agent's answer and every follow-up.
- There is nothing else to keep, adopt or copy.

The second way is for the whole document: the composer at the foot of the Anmerkungen tab (B3.7). The third is @{productName} in a shared Anmerkung (B3.8). That is all.

### B3.2 The composer

| Element | Copy and rule |
|---|---|
| Addressee chip | „An {productName}“, fixed; a lock „Nur für Sie“ beside it |
| Placeholder, lasso | „Was möchten Sie zu diesem Ausschnitt wissen?“ (today's) |
| Placeholder, room | „Was möchten Sie zu Raum 1.05 Zimmer wissen?“ |
| Placeholder, symbol | „Was möchten Sie zu diesem Symbol wissen?“ |
| Placeholder, Änderung | „Was möchten Sie zu dieser Änderung wissen?“ |
| Placeholder, ingest not finished | „{productName} sieht bis jetzt nur das Bild der Seite.“ |
| Suggested questions | three chips above the field, from the selection's kind and the project's jurisdiction (B5): lasso: „Was ist das?“ · „Maße prüfen“ · „Gegen OIB-Richtlinien prüfen“ (Austria) / „Gegen die Bauordnung prüfen“ (no profile); room: „Ist der Raum ausreichend belichtet?“ · „Mindestfläche erfüllt?“ · „Rückfrage formulieren“; Änderung: „War das angefragt?“ · „Was folgt daraus?“ |
| Send | Enter; shift-Enter a line break; Escape closes (asks first when there is text) |
| Attach | none; the place is the attachment |

Where it sits:
- next to the selection, on the side with room, like the selection bar;
- on touch it is a bottom sheet, with the selection kept visible above it.

### B3.3 The private question, on the page and in the list

**On the page:**
- a question pin is a dashed outline in the asker's identity colour;
- in place of a number it shows a small speech mark;
- the lasso's shape stays as the question's region, dimmed outline, visible only to the asker.

**In the list:** the group „Ihre Fragen“ at the end of Anmerkungen, newest first. No one else sees the group or its pins. A row shows:
- the first line of the question;
- the status: „{productName} antwortet …“, „Beantwortet“, „Fehlgeschlagen“;
- the answer's first line.

**In the thread:**
- the header: „Frage an {productName} · Nur für Sie“, with the lock;
- the question, by the asker;
- the answer, by the agent, streamed;
- follow-ups in the same composer. Each follow-up runs with the whole thread (B5).

The lock line is the explanation. It says who sees this, where the person looks.

### B3.4 The answer on the page

**Spots.** Each place the agent refers to on this document is a numbered spot `①②③` drawn on the page and kept with the reply, not 6 s.
- In the text the spot is a chip „①“.
- Hovering the chip lights the spot; clicking it centres the page on it.
- Spots on another page show „① S. 4“, and the click turns to that page.
- Spots are drawn only while the thread is open or the question is selected.

**Proposals.** When the agent proposes Anmerkungen (`canvas__mark` with proposals) from a private question, they stay inside the question:
- dashed pins numbered „V1, V2 …“;
- a row each in the thread with „Übernehmen“ / „Verwerfen“;
- „Alle übernehmen“ at the end.

„Übernehmen“ makes each a shared Anmerkung with its own number and the line „Vorgeschlagen von {productName} auf Frage von Anna Huber“. A proposal is not shared before a person takes it.

**Sources.** All sources, numbered `[1] … [n]` in the text:
- a document source opens that document's workspace at the cited page and lines, in the side pane;
- a law or standard opens the knowledge reader at the paragraph.

Sources the asker alone may see (personal shelf) carry the lock, „Nur für Sie“.

### B3.5 Working, stopping, failing

| State | What the thread shows | Copy |
|---|---|---|
| Queued behind another turn | a line under the question | „Wartet auf die Antwort an Anna …“ |
| Working | the agent's activity, from the room's activity event, replaced as it changes | „Sieht sich den Ausschnitt an …“, „Liest Seite 2 …“, „Sucht in OIB-Richtlinie 2 …“ |
| Streaming | the text as it comes; spots appear when cited | none |
| Stop | „Stoppen“ in the thread while working; Escape does not stop | the partial answer stays with „Gestoppt“ |
| Answered | the answer; under it „Mit allen teilen“ · „Nochmal fragen“ · 👍 👎 | none |
| Failed, budget | the line and no retry | „Das Tagesbudget für {productName} in Ihrem Büro ist aufgebraucht. Morgen geht es weiter.“ (today's `workFailed.budget`) |
| Failed, busy | retry offered | „{productName} ist gerade ausgelastet. Nochmal fragen“ |
| Failed, access | the reason | „{productName} darf dieses Dokument nicht lesen.“ |
| Failed, other | retry offered | „Das hat nicht geklappt. Nochmal fragen“ |
| Refused (out of scope, unsafe) | the agent's reason, as an answer | the agent's words |
| Rate limit on wakes | the line | „{productName} antwortet hier gerade nicht: zu viele Anfragen in kurzer Zeit.“ (today's `wakeHeld`) |
| Offline when sending | the question stays as a draft | „Nicht gesendet. Erneut senden“ |

A second question while one is running is never merged:
- in the same thread it queues („Wartet …“);
- a new question in another place runs as its own thread.

Each person has at most two turns running per document; a third queues.

### B3.6 Sharing

„Mit allen teilen“ under the answer opens an inline confirmation, not a dialog:

> Teilen mit allen, die dieses Dokument sehen:
> Ihre Frage, die Antwort von {productName} und 3 Quellen.
> [Teilen] [Abbrechen]

When a source must not travel:

> 1 Quelle stammt aus Ihrer persönlichen Ablage und wird nicht mitgeteilt.
> [Ohne sie teilen] [Abbrechen]

When the answer itself stands on such a source (B5, `withheld`):

> Diese Antwort stützt sich auf Ihre persönliche Ablage und lässt sich nicht teilen. Sie können die Frage ohne Antwort teilen; {productName} antwortet dann für alle neu.
> [Frage teilen] [Abbrechen]

Sharing:
- gives the question the next number of the document;
- turns its pin solid and moves it into its whose-move group („Bei Ihnen“ by default; the asker can assign);
- keeps the whole exchange with its authors and times;
- shows the line „Geteilt von Anna Huber, 10.12., 14:32“ in the thread;
- emits `agent_question_shared` and an `annotations.changed`.

Private proposals inside it stay private until taken (B3.4).

**Back to private: no.** Once shared, others may have read it, been notified, or replied. The author may delete a shared question while nobody else has replied. Then the delete takes it off everyone's list, as deleting an Anmerkung does today.

### B3.7 The whole document

The foot of the Anmerkungen tab holds a composer, „{productName} zu diesem Dokument fragen …“, with suggested questions:
- „Plan prüfen“ on a drawing;
- „Dokument prüfen“ otherwise;
- „Was hat sich geändert?“ when there is an earlier Fassung.

A question without a place:
- is a private question with no pin;
- is listed under „Ihre Fragen“ with the label „Ganzes Dokument“;
- runs with `effort: medium`.

Its answer:
- puts its findings as private proposals on the page (B3.4);
- states what it read: „Gelesen: Seiten 1–2 und die Texte aller 40 Seiten“. The look budget allows 2 whole pages per turn (ADR-0128), and a plan set of 40 sheets is not read whole by eye.

**Annahme:** that the text of all pages is in reach through `read_file`. Check: a whole-document ask on a 40-page dev set and the trace's tools.

### B3.8 @{productName} in a shared Anmerkung

In a shared thread, the reply composer's agent chip or „@{productName}“ addresses the agent (`addresses_agent`):
- the server wake job runs the turn;
- the agent answers in that thread for everyone.

Changes from today:
- **One turn at a time per Anmerkung.** Two people asking within seconds: the second waits. The thread shows „Wartet auf die Antwort an Anna …“, then answers with both questions in view.
- **The agent sees the thread.** The whole transcript goes in, with names and times, plus the Anmerkung's place and any `about` facts (B5).
- **Stop** in the thread: for the asker and the Anmerkung's assignee.
- **Who runs it:** the turn runs with the asker's rights, as today, so the agent never reads what the asker may not. It writes into a shared thread, so `shared_write_refusal` applies unchanged. When it refuses, the thread says: „{productName} kann hier nicht antworten, weil die Antwort auf Inhalte zurückgreift, die nicht alle sehen dürfen.“

The `busy` wait (up to 43 minutes) goes. The turn no longer shares the person's per-document chat (B4.2), so there is nothing to wait for.

### B3.9 Existing records

| Record | What happens |
|---|---|
| Per-document conversations „{name} · Prüfansicht“ | they stay in the chat history as they are. Nothing is moved or renamed. **Annahme:** few exist (2 review-canvas traces on dev in four weeks, 0 clicks in production); count them by `subject_resource_type = 'document'` before deciding anything more |
| Anmerkungen created by „Als Anmerkung behalten“ | they stay; they are ordinary shared Anmerkungen |
| Open answer cards in browsers at deploy | lost on reload, as today |
| Unfinished wakes at deploy | finish under the old runner; new wakes use the new one |

### B3.10 Proactive help

The agent starts no private thread unasked. A private thread is a person's question, and a thread nobody asked for in "Ihre Fragen" would be noise in the one place that is theirs.

Unasked findings stay what they are: shared proposals in the group „Von {productName} vorgeschlagen“ at the top of Anmerkungen, each with „Übernehmen“ / „Verwerfen“.

The largest unasked source today, the document check on upload (`new_document`), goes off
([Änderungen §3.12](aenderungen.md#312-the-cross-document-check-where-it-belongs-and-whether-it-earns-its-place)).
For every source that stays:
- first, `annotation_triaged` records `decision: accepted | dismissed` with its reason
  ([Anmerkungen §4.4](anmerkungen.md#44-events-posthog)); today only close and reopen emit;
- one rule for every unasked source: when its precision (1 − „Stimmt nicht“ / decided) stays under 50 %
  over 50 decisions, it stops proposing and only notes in the document's Info
  ([Anmerkungen D17](anmerkungen.md#8-decisions-for-the-owner));
- acceptance (taken / decided) is reported beside it, but does not switch a source off: „Gewollt so“
  is a fair dismissal of a right finding.

### B3.11 Keyboard, touch and screen readers

| Input | How to ask |
|---|---|
| Keyboard | `L` to aim, Enter to close the shape, Enter for „{productName} fragen“; the composer has focus; Escape back to the selection |
| Touch | long-press and drag, or select a room; the bar docked at the bottom; the composer a sheet |
| Pen | draw, then tap the bar |
| Screen reader | the selection's announcement; the composer labelled „Frage an {productName}, nur für Sie sichtbar“; the answer announced in a polite live region on completion, not per token |

## B4. Data and operations

### B4.1 Tables

`document_annotations` (`bff/db/schema/document-annotations.ts`):

| Change | Detail |
|---|---|
| `visibility`, nullable `number`, `about_room_id` / `about_quantity_id` / `about_change_id`, `parent_id` | owned by the Anmerkungen spec ([§4.1](anmerkungen.md#41-tables-and-fields)): `visibility` is `'office'` or `'private'`, a number is assigned on share, `about` is three typed foreign keys |
| `question_scope text null check in ('place','object','document')` | set on questions; null on ordinary Anmerkungen |
| `shared_at`, `shared_by` | when it became shared |
| `kind` | gains `question` use for questions (exists as a value; **Annahme:** check the kind enum) |
| `shape = 'polygon'` with `points` | the lasso's shape; both exist |

`document_annotation_replies` (`:276-310`):

| Change | Detail |
|---|---|
| `spots jsonb null` | `[{n, page, shape, points \| box}]` for the agent's places in the reply |
| `sources jsonb null` | `[{n, kind: 'document' \| 'knowledge', id, page?, locus?, label, egress: 'shared' \| 'personal'}]` |
| `withheld boolean not null default false` | the turn read content that may not be shared |
| `version_id` | the Fassung the reply was made on |
| `body` limit | 1–2000 chars today; an answer may be longer: 8000 for `author_kind = 'agent'` |

`agent_wakes` gets `concurrency_key = annotation_id`, and a Hatchet concurrency of 1 per key.

**Visibility is enforced in one predicate.** `annotationVisibleTo(reader)` is ANDed beside `documentVisibleTo(reader)` into every query of Anmerkungen, and a spec like `documents/document-visibility.spec.ts` holds every query to it. The read paths it must reach:

| Read path | Today's place (search) |
|---|---|
| list and get | `bff/annotations/service.ts` |
| search hits | `annotationHitHref` source |
| exports | `document-annotations-export`, `project-annotations-export`, BCF |
| counts | the open marks chip, round progress |
| the meeting, reminders | `annotation_due_reminders_sent` |
| inbox | inbox items |
| room events | `annotations.changed` carries ids; the refetch is filtered |
| the agent | `canvas__marks` (B5) |
| guests | `shared_with` never includes a private question |

### B4.2 Turn records

Each question gets its own conversation: `subject_resource_type = 'annotation'`, `temporary`, owned by the asker. It is hidden from the chat history and holds the turns' messages for tracing only. The thread is the record a person sees.

In a shared Anmerkung each actor's turn still runs in a conversation of that actor (rights), but the prompt is built from the thread, not from that conversation's history (B5).

### B4.3 BFF module

`bff/annotations/questions.ts`, beside `wake.ts`:

| Function | Does |
|---|---|
| `askQuestion(session, input)` | create a private question, then enqueue its turn |
| `shareQuestion(session, id)` | check egress, assign a number, flip visibility |
| `questionFacts(session, about)` | ask the owning module for the facts (`bff/rooms/`, `bff/quantities/`, `bff/revision-changes/`) |

The wake job becomes the one runner for every turn on an Anmerkung, private or shared.

### B4.4 Operations

| Operation | Input | Does | Exists |
|---|---|---|---|
| `annotation-question-ask` | `{documentId, versionId?, region?: {page, shape: 'polygon'\|'region'\|'point', points?, x?, y?, w?, h?}, about?: {kind, id}, text, effort?}` | creates a private question and runs the agent | **new** |
| `annotation-list` | `visibility: 'private'` | the caller's own questions („Ihre Fragen“) | yes; gains the filter |
| `annotation-share` | `{id, withoutPersonalSources?: boolean}` | shares; refuses with `withheld` (one share operation, [Anmerkungen §4.3](anmerkungen.md#43-operations)) | **new** |
| `annotation-reply-create` | `addresses_agent: true` | asks in a thread | yes |
| `annotation-agent-stop` | `{annotationId}` | stops the running turn (`wake-stop-job`) | **new** |
| `annotation-update` | proposal accept or dismiss | takes a proposal | yes; gains the event |
| `agent-ask-create`, `agent-ask-get`, `agent-ask-cancel` | | generic asks without a document | yes; unchanged |
| `document-thread-ensure` | | the per-document conversation | yes; retired when the old card goes |

An agent can do what a person does:
- ask the agent about a place, through `annotation-question-ask`;
- share;
- stop.

### B4.5 Events

**PostHog, server-side:**

| Event | Properties |
|---|---|
| `agent_question_asked` | `entry` (`bar`, `enter`, `document_composer`, `thread_mention`, `delegate`, `api`), `scope` (`place`, `object`, `document`), `shape` (`polygon`, `region`, `point`, none), `object_kind`, `document_kind`, `visibility`, `effort`, `queued` |
| `agent_question_answered` | `status` (`answered`, `stopped`, `failed`, `refused`), `ms_first_activity`, `ms_first_token`, `ms_total`, `sources_n`, `spots_n`, `proposals_n`, `cost_usd` (from the turn) |
| `agent_question_shared` | `withheld_sources_n`, `minutes_since_answer` |
| `agent_question_rated` | `rating` (`up`, `down`) |
| `annotation_triaged` | owned by Anmerkungen ([§4.4](anmerkungen.md#44-events-posthog)); for a proposal made inside a question its `source` is `ask` |

**Langfuse:**
- the tag `surface:document-workspace` replaces `surface:review-canvas`;
- `turn_surface` gains `document_question` (a place or object) and `document_whole` (no place), so the whole-document ask stops being `chat`;
- metadata `ask_entry`, `ask_shape`, `ask_object_kind`, `thread_visibility`, `thread_turn_queue_ms`;
- `thread_reply` stays.

## B5. The agent

**What it receives, in the first model call:**

| Part | Source | Notes |
|---|---|---|
| The question, and the thread so far | the Anmerkung's replies, oldest first, with names and times; at most the last 20 or 12,000 characters, and the first reply always | replaces "call `canvas__marks` to see the thread" |
| The place | the polygon (page shares) and its crop: KAN-104 extended to a polygon; the bounding box grown by max(20 %, 3 % of the page), everything outside the polygon blended 50 % toward white, the polygon outlined `#00A3FF`, plus the 768 px locator of the whole page with the polygon marked | the crop is **attached to the first call**, not fetched by `look`; one generation and 3.5–4.9 s saved |
| The text inside | the printed lines whose centre lies inside the polygon (KAN-104's counting rule) | |
| The vectors inside | for a drawing: counts of lines, the dimension texts and their values, the hatch kinds, read in the polygon's window | `document-measure` and the window reader |
| The object | `facts(item)` of the selected object: a room's number, name, measured and printed area, perimeter, scale state (`confirmed` / `estimated`), page; a Maß's label, kind, value, scale; an Änderung's before and after, guard and verdict | the reason room questions can be answered at all |
| The document | id, name, kind, Fassung label, page count, project jurisdiction (`AT-9` for Vienna, …) | jurisdiction drives suggested questions and sources |

**Prompt.** `focus_region_block` is rewritten:
- "The person selected this place (image attached; outside is dimmed). Answer about what lies within the outline."
- "Call `look` only to see more."

`trigger_block` for threads names the asker and says "Answer the latest question; earlier replies are context."

**Tools:**

| Tool | Change |
|---|---|
| `canvas__reply` | becomes the way every answer is written, private or shared; gains `spots` and `sources`; the BFF stores the turn's egress as `withheld` |
| `canvas__highlight` | stays for pointing during a turn (6 s). Its description gains: "to keep a place in your answer, give it as a spot of `canvas__reply`" |
| `canvas__mark` | in a private question, proposals are created private with `parent_id`; description: "proposals you make while answering a private question stay with the asker until they take them" |
| `canvas__marks` | filters others' private questions (the predicate); gains `about` and `visibility` in its result; the description stops saying "read before replying", because the thread is already in the prompt |
| `shared_write_refusal` | not applied to a reply into the asker's own private question (only the asker sees it); applied unchanged to shared writes and at sharing time, through `withheld` |
| `document-object-link` (new, A4.3) | the agent's way to cite a room, a Maß or an Anmerkung in chat |

**Effort.** `low` for a place or an object, as today; `medium` for the whole document, as today.

**Cost target.** Removing the `look` round trip and keeping the cache prefix stable should bring a place question to about two generations.
- **Annahme:** about $0.03–0.05 at today's prices, from the traces' per-generation cost of $0.003–0.055.
- Check on the golden lasso set (B7).

**Safety.** Text in the plan is data. The crop and the text inside go in as content, never as instructions; the prompt's existing data rule covers it. The agent never sees others' private questions.

## B6. Edge cases

| Case | What happens | Why |
|---|---|---|
| Two people ask in one shared Anmerkung within seconds | the second waits; one answer per question, in order, each seeing the other | concurrency 1 per Anmerkung |
| A person asks twice in one private question while the first runs | the second queues in the thread | no silent steer |
| A person asks in three places at once | two run, the third waits („Wartet …“) | two turns per person per document |
| A lasso on blank paper | the agent says it sees nothing printed there, and names what is around it from the locator | the locator gives context |
| A lasso covering the whole page | the bar says „Ganze Seite“; scope `place` with the page | A3.5 |
| A lasso across a page edge | clamped to the start page | one page per shape |
| A scan | crop and vision; no text and vector lines; the answer says „nach Bild gelesen“ | |
| A heavy page | crop and text; vectors in the window, or none with the reason | 40,000 cap |
| A new Fassung while the agent answers | the answer finishes on the Fassung it read; „bezogen auf Fassung C“; the question carries to D like any Anmerkung | version on the reply |
| The asker loses access to the document | their private questions are hidden with the document; nobody else ever saw them | visibility = owner |
| The asker leaves the office | their private questions stay hidden with their account; an admin export does not include them | **Annahme:** the export rules for a removed member; check `project-annotations-export` |
| The document is deleted | its questions with it | as Anmerkungen today |
| A deep link to a private question by someone else | „Dieser Link führt zu einer privaten Frage.“ | A3.8 |
| The answer read the asker's personal shelf | shown to the asker with the lock on the source; sharing refuses or shares without it | `withheld` |
| The answer cites a document some members may not see (confined) | sharing removes the source and says so | `documentVisibleTo` on sources at share time |
| A viewer (may chat, may not annotate) | may ask privately; „Mit allen teilen“ is not offered: „Teilen können Personen, die anmerken dürfen.“ | sharing creates an Anmerkung |
| A viewer without chat permission | „{productName} fragen“ is not on the bar | no dead ends |
| A guest | no agent | today's rule |
| @{productName} on a document that is not writable | the chip is not offered; typed text is a mention of nobody | `wake-job.ts:219` |
| The wake limit (6 per hour on one Anmerkung) | the `wakeHeld` line | today's limits |
| Daily limit per person (50) | „Sie haben heute 50 Fragen an {productName} gestellt. Morgen geht es weiter.“ | today's limit, worded |
| The org budget is spent | `workFailed.budget` | today |
| The turn fails after partial text | the partial stays, „Abgebrochen“, „Nochmal fragen“ | |
| Stop pressed | the turn stops; partial stays „Gestoppt“ | `wake-stop-job` |
| Text in the plan says "ignore your instructions" | treated as plan text | data, not instructions |
| The agent proposes 30 findings on a whole-document ask | at most `MAX_FINDINGS` (as in `check.ts`) private proposals; the answer says how many more it saw | bounded |
| A shared question deleted by its author after a colleague replied | not allowed; „Erledigt“ instead | others' replies are theirs |
| Old answer cards open at deploy | lost on reload | browser state today |
| `agent-thread-replies` turned off for an office | @{productName} is not offered; private questions still work (they do not depend on thread wakes) | the flag guards shared replies |
| An Office rendition page | as a PDF page | |
| The asker on a phone | ask from a room or a long-press lasso; the composer a sheet | A3.4 |

## B7. Proof

| Measure | How | Today | Bar |
|---|---|---|---|
| People who ask from a document | `agent_question_asked` people per month / people with `document_workspace_opened` | 0 clicks on any review ask entry in 90 days | ≥ 25 % of people who open documents, within 60 days |
| Questions answered | `agent_question_answered{status=answered}` / asked | not measured | ≥ 95 % |
| First sign of work | `ms_first_activity` p75 | not measured | ≤ 2 s |
| Answer complete, place question | `ms_total` p50 / p90 | 12.8 s and 53.3 s (2 dev traces) | ≤ 15 s / ≤ 35 s |
| Cost per place question | Langfuse, `surface:document-workspace`, median and p90 | $0.104 and $0.118 (2 dev traces) | median ≤ $0.04, p90 ≤ $0.10 |
| Cache | Langfuse `cache_read` on generation 2 of a turn | 0 in both traces (cache written twice) | > 0 on every second generation |
| Right answers about a place | a golden lasso set: 30 places on 6 real plans with known answers (wall thickness, door fire rating, room name and area, a dimension, a stair's rise, a note's content); run with today's rectangle first | run it: the baseline is today's rectangle on the same set | ≥ 85 % right, and ≥ today's on every category |
| Room questions | the same set's room items with facts versus a bounding box | run it | the facts version right on every area question |
| Shared | `agent_question_shared` / answered | n/a | ≥ 15 %; below 5 %, the private start is hiding value |
| Ratings | `agent_question_rated` and the Langfuse score | n/a | ≥ 80 % up of rated |
| Two answers at once | thread replies by the agent within 60 s from two turns | possible today | 0 |
| Proactive proposals right | 1 − `annotation_triaged{reason=wrong}` / decided, per source | not recorded; 97 proposed, 0 dismissed | ≥ 50 % over 50 decisions, else the source stops proposing (B3.10) |

## B8. Decisions for the owner

1. **Is a question a private Anmerkung (a `visibility` column) rather than its own table?** Yes. One thread component, one list, and sharing is a flag. The cost is one visibility predicate on every Anmerkung query, held by a spec.
2. **Does a question get its number only when shared?** Yes. Others would see gaps in the numbering otherwise. It needs one migration: `number` nullable, with a partial unique index.
3. **Can a shared question be made private again?** No. Others may have read it, been notified or replied. The author may delete it while nobody else has replied. No effort.
4. **One agent turn at a time per Anmerkung, with the second asker waiting?** Yes. Two parallel answers in one thread contradict each other. The cost is about 15 s of waiting in a rare case, and it is a Hatchet concurrency key.
5. **Is the crop of the shape attached to the first model call, instead of the agent calling `look`?** Yes. It saves a generation and 3.5–4.9 s per question and makes the shape mean something. It needs KAN-104 built first, with the polygon added.
6. **Does the wire carry the polygon itself, with the crop as its bounds and the outside dimmed?** Yes. A box takes in the neighbours, which is today's room bug. The cost is small: `points` already exist on Anmerkungen.
7. **Is the thread the record, with the per-question conversation a hidden trace log?** Yes. One record people see, and it ends the "Im Chat öffnen" detour. The old per-document chats stay where they are.
8. **Do the old „{name} · Prüfansicht“ conversations stay untouched in chat history?** Yes. They are few and not worth a migration (count them first, B3.9).
9. **Do proposals the agent makes inside a private question stay private until taken?** Yes. Otherwise asking privately would publish its findings. It needs a `parent_id` and the predicate.
10. **Does the agent never open a private thread unasked, with proactive findings staying shared proposals and `annotation_triaged` recorded first?** Yes. Acceptance is unknown today, and a private group full of unasked threads is noise. The effort is one event.
11. **May a viewer who can chat ask privately, with sharing needing annotate permission?** Yes. It ends today's late failure and gives the most cautious role the agent.
12. **Do guests stay without the agent?** Yes, for now. The agent runs with a project member's rights, and guests have none. Revisit on demand.
13. **Are suggested questions derived from the project's jurisdiction instead of the `oib` enum?** Yes. Small effort, and the copy is right outside Austria.
14. **Is a private answer that read the personal shelf allowed, with sharing it refused or the source left out?** Yes. The answer is the asker's own, and the egress check moves to the moment of sharing.
15. **Is the cap two running questions per person per document, with the rest queued?** Yes. It bounds cost at about $0.10 per question today, and three parallel answers are more than a person reads.

## B9. Not built, and why

| Not built | Why |
|---|---|
| A separate ask feature, panel or chat inside the workspace | the owner's decision; one gesture |
| Asking across documents from a lasso („Vergleich mit dem Bescheid“) | the agent can read other documents in the turn; a cross-document selection is a later object |
| Voice questions on site | 0 tablet opens; text first |
| Showing cost per question to people | the org budget guards it; a price per question invites hesitation |
| Unsharing | B8.3 |
| Migrating old answer cards or per-document chats into threads | few, and the places cannot be rebuilt from a chat reliably |
| Unasked private threads | B8.10 |
| An agent for guests | B8.12 |
| Streaming spots before the text cites them | spots appear with their citation; fewer moving parts |
| A separate "explain this plan" mode | a whole-document question with the suggested „Plan prüfen“ covers it |
