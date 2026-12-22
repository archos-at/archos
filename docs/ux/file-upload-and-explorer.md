# File upload, progress, and the document explorer

**Date:** 2026-08-11
**Status:** Implemented
**Surfaces:** project Files workspace, org Bürobibliothek (the same workspace, see the last section), chat-session uploads
**Preview:** `/dev/upload-tray` (one batch, drop to settled); `/dev/ingestion-states` (every state side by side: badge, card, list row, tray row)

## The complaint

> "The uploads progress bar is not really a progress bar. It always gets stuck on
> the same thing."

It was literally true. The bar's value was:

```ts
const value = file.progress > 0 ? file.progress : isFailed ? 0 : 15
```

`15` is not a measurement. It was a constant standing in for a number nobody had
taken, because the upload went out over `fetch`, and **`fetch` cannot report
request-upload progress** — the browser exposes no event for bytes leaving the
machine, only for bytes arriving. So for the entire upload the bar sat at 15%.
Then `progress` started arriving from the ingest job, which reports in bursts as
the backend works through a queue, so the bar held one value for a long time and
then jumped.

Two different unmeasurable phases were being drawn on one determinate track. That
is a modelling fault, not a rendering one, and no amount of easing fixes it.

## The rule

> **A percentage is drawn only where bytes are actually moving.**

Everything else — waiting for an upload slot, waiting for the backend to read a
document — gets motion and an elapsed time instead. That is not a smaller
promise; it is the true one. `lib/upload-progress.ts` encodes it as
`isDeterminate(phase)`, and every bar on the surface asks it before choosing a
track. The accessible half is the same: an indeterminate `role="progressbar"`
omits `aria-valuenow`, which is exactly what ARIA reserves it for.

The phase model:

| phase | what the user is waiting for | measurable? |
|---|---|---|
| `queued` | a free upload slot | no — elapsed only |
| `uploading` | bytes leaving the machine | **yes** — real byte percentage |
| `processing` | the backend reading and indexing | no — sweep + elapsed |
| `ready` / `held` / `stored` / `failed` / `canceled` | nothing | terminal |

Three terminal phases are neither a success nor a failure:

- **`held`**, „Zurückgehalten“ (“Held back”), in the warning colour: the content
  check held the file back (ADR-0086). The row lists what was found
  (`QuarantineFindings`, without page buttons, because the tray cannot show
  the document) and offers „Prüfung anfragen“, the uploader's request for a
  review (`RequestReviewButton`, as in the upload summary and the preview). It
  can be dismissed and is **never** retried, not by the row
  and not by „Fehlgeschlagene wiederholen“: a re-upload onto a held file is
  refused (409), and nothing went wrong to repeat. A batch with a held file in
  it does not retire itself, the header says „1 Dokument zurückgehalten“ or
  „2 hinzugefügt · 1 zurückgehalten“, and its glyph is a warning shield unless
  something also failed.
- **`stored`**, „Abgelegt“ (“Filed”), muted: the bytes are kept and nothing
  read them (the document's `uploaded` / `stored` status). Not „Zitierbar“,
  because the agent cannot cite it. The header counts it as added.
- **`canceled`**, „Abgebrochen“ (“Cancelled”), muted: the reader stopped it. Two
  acts land here and read the same. While the bytes are still moving the row's
  ✕ aborts the transport. Once the server holds them and is reading the file the
  row offers „Lesen abbrechen“ instead (a struck circle, not an ✕): that calls
  `POST /api/documents/{id}/cancel` and settles the document `cancelled`. Either
  way nothing was indexed, the bytes stay, and a re-ingest reads them again —
  never a failure, so never red, and offerable to retry (`retryFile`) because
  reading the same bytes again can work.

A fresh file the server refuses because the document it would replace waits in
the Quarantäne (409, `details.reason: quarantined`, `assertMayReplaceHeld`)
ends `failed`, but with `retryable: false` on the row and the sentence in the
reader's language („… ersetzt eine Datei, die in der Quarantäne wartet …“). A
retry would meet the same 409 until somebody deletes or releases that file, so
`retryFile` refuses it, and every surface that offers a retry asks
`mayRetryUpload` (`features/documents/types.ts`), the same rule that keeps a
held row from being retried.

Every path that settles a row agrees on these. The ingest job poll reads a
`failed` file that carries a `quarantine` verdict (or, from a job before the
field, an error starting `quarantined:`) as held (`trackedStatusOfJobFile` in
`features/documents/utils.ts`, through `reportsQuarantine`); a status read maps
by the status's read family (`trackedPatchFromStatus`), so a `quarantined`
document is held and an `uploaded` one stored; the upload response's
`uploaded` is stored unless the answer is *unchanged*. The chat says the same:
the attachment card and the composer chip show a held file with a warning
shield and the quarantine sentence and offer no retry, and a stored one as
„Abgelegt“, because the chat cannot answer from a file nobody read. A re-list
of a chat's attachments keeps both: the listing's file status
(`ListedFileStatusSchema`) has `stored` and `held` beside the backend's four
words, and `sessionDocumentFileStatus` reads them off the one state table
(`surfaceStateOf`). Only a citable attachment is `success`, the status the
no-sources banner and the composer count as an available source; an
undeclared status is at rest and is not one.

`queued` and `uploading` are told apart by `uploadStartedAt`, not by the byte
count: with a bounded number of slots most of a large batch is genuinely
waiting, and a file that has a slot but has not fired its first progress event is
still uploading. Guessing from bytes conflates the two and makes the ninth file
of nine look stalled at zero.

The batch bar tracks **bytes, not file count**. A typical batch is one 150 MB IFC
model and a dozen 200 KB PDFs; a count-based bar leaps to 92% and then appears to
hang for a minute — the same lie in a different costume.

### Every state has a glyph

**Preview:** `/dev/ingestion-states`

The badge on a card and in the list, and the status word on a tray row, used
to be a coloured word. Several states share a colour, so they were told apart
only by reading: „Wartet · 3 Dateien davor" and „Wird gelesen" were the same
blue pill, and „Wartet", „Abgebrochen" and „Abgelegt" the same grey word in the
tray. Each state now carries its glyph from one table
(`features/documents/components/ingestion-atoms.tsx`): a clock for waiting,
an arrow for sending, a page being read, a check for citable, the content
check's shield for held, an alert for failed, an open ring for filed unread, a
question mark for unknown, and a struck circle for cancelled. Icon, word and
colour come from the same state, as the design language asks of every signal.

- **No glyph moves.** A shelf that just took a batch has a dozen documents
  being read; a dozen spinners is texture, not a signal. The tray's header is
  the batch's one loop: the reading rows no longer shimmer as well.
- **A failed read is the tinted red** (`Badge` `danger`), the material of every
  other status, not the solid plate, which made an old failure the loudest
  thing in the list. The card's frost no longer repaints its ink.
- **In the list the word gives way, the glyph never does.** The status column
  is 156px once the list is 28rem wide (104px narrower), and a word that does
  not fit ends in an ellipsis with the full word in its `title`; the badge's
  centring used to clip it at both edges.
- **The columns step out by the list's width, not the screen's**
  (`@container/filelist`). Freigabe and Größe join at 48rem, Hinzugefügt at
  56rem, Seiten at 64rem, each where the name keeps about 220px beside them.
  With viewport breakpoints, the list beside the chat on a desktop kept every
  column in half a screen, the name column collapsed to nothing and the status
  badges sat on top of the cut names.
- **The extension tile is one component.** The tray row and the list row draw
  `FileExtChip` at `size="xs"`; each used to hand-roll the 24px tile.
- **A cut name always shows the cut, and never a hard edge.** `MiddleTruncate`
  lets the head give way first, all the way; only then does the tail, at its
  START, behind a leading „…" (`…schoss.pdf`), so the extension and the index
  survive. The tail used to be `shrink-0`: in a column narrower than it, the
  name was sliced at the cell's edge mid-letter („W.Gesamtmc"), and before
  that the head squeezed to a letter read „EDachgeschoss.pdf" for
  „Einreichplan_10_Dachgeschoss.pdf". `/dev/ingestion-states` („Files list,
  narrow") shows the list at 560px and 340px.

## What changed in the transport

| | before | after |
|---|---|---|
| Progress | none (`fetch`) | real bytes (`lib/http/xhr-upload.ts`) |
| Concurrency | serial `for … await` | 3 in flight (`lib/upload-queue.ts`) |
| Cancel | none at all | per file and whole batch |
| One file fails | batch aborts at that file | that row fails, the rest continue |
| Client upload paths | two (XHR *and* `fetch`, drifted) | one shared helper |

The serial loop was the expensive part. Each POST also writes to object storage,
checks the org storage quota and dispatches to the ingest API, so a twelve-file
Einreichung took the **sum** of twelve round trips on a link that was idle for
most of each one. Three at a time collapses wall-clock toward the slowest single
file. Three, not more: browsers allow six connections per host and the
ingest-status poll shares that budget, and beyond three the per-file rate just
divides — a single upload already saturates a typical office uplink.

Progress events are coalesced (`shouldEmitProgress`) to one percent of the file,
floored at 64 KB. The browser fires them every ~50 ms per request; without the
gate, three concurrent uploads meant sixty store writes a second to move a bar by
a third of a pixel.

## Nielsen's heuristics, applied

The surface was designed against the ten usability heuristics rather than
decorated afterwards. Where each one landed:

1. **Visibility of system status.** The whole point. Real byte percentage, phase
   named in words, transfer rate, ETA, elapsed time; the headline sits in an
   `aria-live="polite"` region so phase changes are announced while the
   per-second byte counter never is.
2. **Match between the system and the real world.** "Waiting", "Sending",
   "Reading", "Citable" — not `pending`, `ingesting`, `success`. "Citable"
   tells a planner whether the agent can use the file in an answer, which is what they check first. Sizes, speeds and
   durations are formatted in the app's locale, not the runtime's.
3. **User control and freedom.** Cancel one file, cancel the batch, retry one,
   retry all failed, dismiss. A held file is dismissed, never retried. Before this change there was **no way to cancel an
   upload at all** — a 150 MB model uploaded by mistake had to be waited out.
4. **Consistency and standards.** The same extension chip identifies a document
   in the tray, in the explorer list and in the preview header. Status wording
   comes from the one `document-status` map, through the seven states of
   `lib/documents/surface-state.ts`: a file whose bytes are still arriving says
   „Wird hochgeladen“, not „Wird gelesen“, and is counted with the files being
   read. The badge takes its colour from the same state, so the word and the
   colour cannot disagree. The state is read from the status alone, never from
   the stored reason, because the counts beside a badge (the folder brief, the
   upload summary) are SQL that cannot read the reason either. The upload
   summary counts a status nobody declared as being read, as the folder brief
   does. Indeterminate progress follows the ARIA pattern rather than inventing
   one.
5. **Error prevention.** Validation still runs before a byte is sent; the
   concurrency cap keeps the connection pool from starving the status poll; a
   per-file abort handle means cancelling one file cannot cancel another.
6. **Recognition rather than recall.** Every file the user dropped appears as a
   named row immediately — before any network call — so nobody has to remember
   what was in the selection. The explorer's sorted column is marked with an
   arrow *and* `aria-sort`.
7. **Flexibility and efficiency of use.** Three views (cards / list / folders),
   remembered per browser. Until the reader chooses, a folder is tiles, a list
   above 50 files, and on a phone a list unless most of its first 20 files are
   pictures, whose names say nothing (`fileViewFor`). The list and the card grid are each one Tab stop
   with a roving tabindex over folders and files alike (`useRovingArea` in
   `hooks/use-roving-focus.ts`): the list walks with ↑/↓, the grid with ←/→
   and with ↑/↓ by the columns its layout draws (measured, not counted),
   Home/End go to either end, Enter opens a folder or a file. A card's chips
   (open marks, filing suggestion, Grundlagenwissen) are left out of the Tab
   order; the ⋯ of the focused one alone stays in it, right after it
   (`useRovingStop`), so two presses of Tab leave a folder of any length. Backspace, Alt+↑ and ⌘↑ open the parent folder
   unless focus is in a field (`hooks/use-level-up-keys.ts`); while files are
   picked Backspace does not, because a Mac's delete key sends it. F2 opens the
   focused file's or folder's rename and Delete its delete, never from a
   control inside the row and never while two or more items are picked: then
   Delete, or ⌘⌫ on a Mac, opens the selection's own delete
   (`DocumentObjectMenu`, `FolderObjectMenu`, `useSelectionGestures`).
   Shift+↑/↓ (and ←/→ in the grid) extends the selection from where the range
   began and shrinks it on the way back; Ctrl/⌘+A picks the whole folder,
   every page, as „Alle auswählen“ does. Keys from a dialog the pane opened
   never reach it (its portal lies outside the pane). A folder opened from
   the keyboard focuses its first item. Typing a name jumps to it, as in
   Finder: one letter goes to the next item starting with it, a run typed
   within 0.8 s narrows to the name it spells (`typeAheadTarget`,
   `data-roving-name`); a letter that matches nothing is left to the app's
   own shortcuts. Ctrl/⌘+Z takes back the last move, rename or delete while
   its „Rückgängig“ toast is still fresh (10 s), never from a field or a
   dialog: each such toast's action is built by `undoAction` in
   `lib/last-undo.ts`, which the key and the button run at most once between
   them (`hooks/use-undo-shortcut.ts`). Ctrl/⌘+X marks the picked items (or
   the focused one) to move and says so; Ctrl/⌘+V in the folder one then
   opens moves them there as one move run, as „Verschieben“ would
   (`cut`/`paste` in `useSelectionGroup`, `hooks/use-paste-shortcut.ts`);
   only someone who may change the folder can, and the key is left alone
   while nothing is marked. Ctrl/⌘+C marks the picked files and folders (or
   the focused one) to copy instead, and every Ctrl/⌘+V after it pastes a copy
   run into the folder then open; the mark stays, as in Finder. Pasting a
   folder into itself or below it is refused by the run and a toast says so;
   while text is selected on the page,
   Ctrl/⌘+C copies the text (`copy` in `useSelectionGroup`,
   `clipboardAction` in `useSelectionGestures`). Closing either
   dialog, or the re-read confirmation, puts focus back on the row or
   card the menu belonged to, or on its neighbour when the file is gone. The
   one scroll container serves every level, so `hooks/use-level-scroll.ts`
   remembers its offset per folder: a folder one opens starts at the top, and
   going back up restores the offset once the level's first page is there and
   focuses the folder one came from. In a folder the reader may only read, a
   file's menu is headed by a disabled „Nur lesen“ entry, as a folder's is.
   The list sorts filenames with a numeric collator so `Plan_2` precedes
   `Plan_10` — a set of drawings is numbered, and lexicographic order scatters it.
   The server pages a level by name in the same order (the ICU collation
   `natural_name`, migration 0284), so a page loaded later never inserts files
   above rows already shown. Folders follow the sort by name and by date; by
   size or status they stay A to Z.
8. **Aesthetic and minimalist design.** A row is one line of one height in
   every live phase: queued, sending, being read and read. The file's byte
   track sits on the row's bottom edge instead of on a line of its own, and
   only while bytes move; while the backend reads, the row says „Wird gelesen“
   and the header's track sweeps once for the batch, instead of a sweeping bar
   under every row. Size, status and actions each have a fixed column, so the
   longest German status word („Zurückgehalten“) fits and a row gaining a
   button does not push its neighbours sideways. On a phone the status sits
   under the name and the size is left out.
   The only rows that grow are a held or failed one, whose reason folds open
   beneath it. Nothing uses a layout animation, which draws a resizing row
   squashed. The tray folds in above the listing when a batch starts and folds
   away when it retires; a dismissed row folds away so the rows below slide up.
   A wholly successful batch retires itself six seconds after it settles,
   however often the upload store re-renders it in between. The preview pane
   lost a footer band that restated the page count already in the rail.
   Measured on `/dev/upload-tray`'s live run: the tray used to change height
   about ten times between drop and settle, moving the listing below with it
   each time; it now holds one height until the first file settles.
9. **Recognize, diagnose, recover.** The server's own reason ("File exceeds the
   100 MB upload limit") lands on the row that owns it, with retry beside it. A
   cancelled file reads as a decision, not a failure — it never colours red.
   What retry does depends on where the file failed. One that never reached
   the server is sent again. One the server accepted and could not read is
   read again, through the same request as „Erneut lesen“, so the retry rule
   (`lib/documents/retry-policy.ts`) decides: a file that would fail the same
   way loses its retry and a notice says to upload a new Fassung. Sending the
   same bytes again went around that rule. The chat's shelf still sends again.
   A row the server refused for a reason a retry meets again (a re-upload onto
   a file waiting in quarantine) offers no retry at all (`mayRetryUpload`).
10. **Help and documentation.** The processing line says *"Reading. There is
    no time estimate, so you can keep working."*, which is the help a user needs
    at exactly the moment they would otherwise sit and watch. When the tray
    stops following a job (its 35-minute budget ran out, or the job store no
    longer knows it), the row stays *Reading* and a notice says reading
    continues in the background. It is never reported as a failed upload. The
    orchestrator keeps a slow per-document status poll for such a row
    (`watchDocuments`, every 60 s) until it is final, and an open workspace
    settles it sooner (`useSettleTrackedUploads`, from the listing or, for a
    row the current filter hides, from its own status).

Beyond Nielsen:

- **Doherty threshold.** Rows appear on drop, before the collection is even
  resolved — the acknowledgement is never behind a network call.
- **Goal-gradient.** Byte-based batch progress moves smoothly rather than
  jumping, so the sense of approach is continuous.
- **Peak–end rule.** The journey ends on a confirmation ("12 documents added",
  plus the per-document *citable* toast) rather than on a bar that vanishes.
- **Jakob's law.** The tray is the transfer panel every browser and file manager
  already has; the detail view is the Explorer/Finder list every professional
  already knows.
- **Fitts's law.** Row actions and list rows grow their targets under
  `pointer-coarse`. So do the sort headers, the upload tray's expand control and
  the preview's tag field — all of which were mouse-sized until they were
  measured rather than read.
- **A row says what the plan is, not only what the file weighs.** Index (the
  revision printed in the title block, `revisionFacts`), Freigabe and Zuständig
  are columns, each there only when a row of the folder has a value
  (`listColumns`), and „—“ where one has none. Zuständig needs 48rem of list;
  under 36rem all three stand on the row's second line. The current Index is in
  ink; an older Fassung, shown only on request, is grey with its name. The
  Freigabe stays silent for a file with a single uploaded version, because
  nobody approved it.
- **The list truncates rather than scrolls.** The detail view is a real `<table>`
  and it is `table-fixed`, which is what makes the `truncate` on every filename
  cell mean anything: under the browser's default auto layout a column is sized
  to its content's minimum, a filename does not wrap, so the Name column laid out
  437px wide inside a 308px phone wrapper and the reader had to drag the list
  sideways to find out what a document was called. Dropping the reference
  columns at `sm`/`md`/`lg` never touched that — it removes the columns that were
  not the problem. Anything added to this table declares a width, or it is the
  one `w-auto` column that absorbs what is left.

## The preview pane

Same lens, applied to the surface that opens when a document is clicked:

**Preview:** `/dev/file-preview` (`?variant=review` for the approval state,
`?variant=pdf` for the page jump, `?variant=photo|photo-checked|photo-clear`
for a site photo and its check against the open marks); `/dev/file-ask-split/chat?variant=pdf` for the
same view beside the conversation.

**One view, two widths.** Both hosts, the store's (`file-preview-host.tsx`: a
page over the workspace, or the dock beside the conversation) and the citation
dialog's (`file-preview-dialog.tsx`), render `document-view/document-view.tsx`.
It is told only where it sits (`placement`: `page` or `beside`) and measures the
rest itself (`document-view/view-layout.ts`, `use-view-layout.ts`): its own
width decides whether it is `wide` (720 px and up) or `narrow`, the device
whether it is a `phone`, a `touch` screen or a `pointer`. These two rules replace
the old pairs of checks on peek, reader, sideways and presentation. A phone has
no measuring (`measuresOn`).

- **The page is a page, not a dialog over a scrim.** It covers the main column
  and leaves the rail visible (measured from `#main-content`). What it covers is
  `inert` until it closes (`lib/cover-page.ts`) and the rail is not, so Tab walks
  from the document to the rail and it claims no `aria-modal`. On a phone it
  fills the screen: there it is modal and keeps focus inside. It gives Escape to what is inside it first (a tool, a mark, a menu,
  a field); with nothing left to step back from, Escape goes the way back. Its head names the way back („← Ablage / Name“, „← Chat“ when it
  was opened over the conversation).
- **← and → step to the previous and next file** in the order of the list it was
  opened from: the folder, a search's hits, or a slice of the brief
  (`usePreviewWalk`, `previewStepsOf`). The pages of a document turn first: a
  file of several pages is left at its first or last page, and a drawing zoomed
  wider than its frame keeps the keys for scrolling (`lib/step-key.ts`). A held
  key turns pages and never leaves the file. The head has the same two steps
  with „3 / 12“ between them, from 28rem on. A step replaces the address, so
  Back leaves the document, and closing puts focus on the file shown last.
- **The head is one row everywhere:** way back, name, the two steps on the page, „{productName} fragen“ on
  the page, „Details“, `⋯` (`DocumentActionsMenu`: Herunterladen, PDF, In neuem
  Tab öffnen, Link kopieren, Umbenennen, Löschen), ⤢ beside the conversation,
  ×. There is no separate Download press and no enlarged viewer: the plan in
  the view zooms.
- **The plan zooms under the hand and never blanks.** A trackpad pinch reaches
  the page as a wheel with Ctrl set and no key held, and the zoom follows the
  fingers (`exp(-deltaY / 100)`, the rule pdf.js uses); a held Ctrl or Cmd with
  the mouse wheel keeps its own rate, `0.002` per pixel of `deltaY` (about
  22 % for a 100 px notch, `ui/features/knowledge/lib/use-zoom-gestures.ts`). A page already drawn stays
  on screen, stretched, until its redraw at the new size is finished, and only
  then is swapped (`pdf-page-canvas.tsx`); only a page with nothing drawn yet
  is drawn where the reader watches it arrive. With a mouse the pill over the
  words carries − and + (`pdf-viewer-toolbar.tsx`, `mode === 'plan'`); touch
  has none and pinches.
- **Every shelf opens it the same way.** A file in a project's Dateien, the
  Bürobibliothek, the Grundlagen (`/app/base-knowledge`, its facts first in
  Details through `detailsLead`) and Meine Ablage opens as this page through
  the preview store (`useFilePreviewStore.reveal`) and `FilePreviewHost`; each
  of those places renders `FilePreviewBridge` in its route's layout, and a page
  left behind closes when its place does. Only a chat's own attachments (the
  input area, Dateien verwalten) open in `FilePreviewDialog`;
  `documents/one-document-view.spec.ts` holds the list. „{productName} fragen“
  in a project opens the document's own conversation (`askInDocumentConversation`);
  on a shelf outside a project it starts a new chat under Persönlich with the
  document as its subject and its shelf (`askAboutFile`,
  `/app/personal/chat?new=1&doc=…&shelf=office_shelf|personal`), which reads
  the Bürobibliothek and the asker's own Meine Ablage (ADR-0193). A held file
  offers none, and neither does a project file without `project:chat`.
- **Details are closed at first, at every width** (`view-details.tsx`). The
  head's word opens them: a 320 px column beside the plan when the view is
  wide, a sheet over its lower part when narrow. Escape and × close them and
  hand focus back to the word; the next document opens with them closed.
- **A status line speaks only when the agent cannot quote the document**
  (`view-status.tsx`): being read, failed, held. The last two carry „Details“.
- **The dock opens a drawing wider.** 320 px by default, 280 to 960 px by hand,
  and a drawing (`isDrawingKind`: floor plan, section, site plan) at least
  480 px (`peekWidthFor` in `stores/file-preview-store.ts`), as far as the
  chat keeps 360 px (`FILE_PEEK_CHAT_MIN`, `DockedSplit`'s `pageFloor`). The
  widening is never stored as the reader's width, and the floor never cuts the
  width the reader chose (`ownPeekWidth`).

**Details are an inspector.** Inset grouped lists on the sunken rail, the shape
of a macOS „Informationen" panel: a quiet label directly above each group, one
white group per question, and one row anatomy (glyph, label, value) with
hairlines inset past the glyph. The atoms are `components/ui/inspector-group.tsx`
(`InspectorSection`, `InspectorGroup`, `InspectorRow`); the row owns the type of
both columns, which is what puts label and value on one baseline. Top to bottom:

- **Who and what next.** A contact row (face, name, „Verantwortlich" under it,
  „Bearbeiten"), then „Kollegin fragen". Asking the agent is the head's
  „{productName} fragen“, on every document, so it is not repeated here.
- **Von {productName} gelesen.** The summary, how much was read and what the agent took
  the file to be, in ONE group: they are one answer to "does the agent actually
  understand this file". The type chip is the ink tint, a discipline an ink
  outline, a topic a muted outline; the quiet fill `secondary` vanished on the
  rail (#f2f2f0 on #f1f1ef).
- **Fassungen und Freigabe.** One group divided by what each part asks: the
  standing, the decision, the agent's suggestion, the timeline, the archive door.
  Attention is the group's stronger edge and the decision's primary button; the
  section used to widen into a card only while something was asked.
- **Auf den Seiten.** What the agent saw on each page: page, drawing type (translated,
  or humanized from the key, never `floor_plan`), scale, the description, and the
  structured data behind it. Loaded with the document, four entries then „Alle N
  zeigen", and each entry turns the inline PDF to its page. It was a collapsed
  „Detaillierte Informationen" disclosure at the foot of the rail, under rows
  nobody came for.
- **Eigenschaften**, only when there is an origin path to copy.

**No Project, Type, Size or Updated row.** The project is the one the reader is
standing in; format, page count and size are the facts line under the name
(„PDF · 24 Seiten · 4,8 MB", `hooks/use-file-facts.ts`, the line the chat peek
already carried), with the MIME type in its tooltip; the date is on the Fassung.
- **The document sits on something.** A soft vertical ground with the page raised
  on a real shadow, instead of a flat grey box — which is what a drawing on a
  desk looks like, and the reason this column exists rather than a download link.
- **The fake page is gone.** The "no inline preview" state used to draw skeleton
  paragraph bars — permanently, for a file whose contents cannot be shown at all.
  That is decoration pretending to be content; on a file surface a reader
  glancing at it sees "a document" and moves on. Skeleton bars now appear only
  while a preview is genuinely loading.
- **What is shown belongs to one file.** Every load (`loadPreview` in
  `hooks/use-preview-loader.ts`) starts by dropping the last one's URLs, and
  an answer for a file that is no longer selected is ignored. The pane's failure
  states draw only without a URL, so a kept one hid them: a next file whose
  preview request failed showed the previous file's picture under its own name.
  A failed request now reads „could not be loaded“ with „Erneut versuchen“, and
  a 404 reads as gone with the way out, whatever was open before.
- **A photo is a page.** A JPG, PNG or WebP is drawn by the same viewer as a
  PDF, as a document of one page (`isPagePicture`, `bff/documents/preview-types.ts`,
  the three the file service draws as one page): the zoom pill, the pinch and
  „Anmerkung“ come with it, and its marks are a PDF's marks.
  The browser hands pdf.js the picture inside a one-page PDF it writes as it
  opens it (`ui/features/knowledge/lib/picture-page.ts`): a grey or RGB JPEG
  keeps its own bytes, turned on the page as its EXIF orientation says; any other
  is decoded and kept lossless, at most 4096 × 4096 drawn. Nothing is converted
  or stored; `/api/documents/{id}/file` serves the picture as it is. GIF, BMP,
  SVG and TIFF keep the browser's `<img>`.
- **Two tools on the plan.** „Messen“ and „Anmerkung“ stand one above the
  other in a rail at the stage's right edge, centred on what the sheets at its
  foot leave open, each a square of its glyph named in its tooltip
  (`document-view/plan-rail.tsx`, the tools in
  `document-view/plan-tools.tsx`); the viewer's pill at the foot keeps the pages
  and the zoom, and a meeting's bar takes its lead and the rail's place.
  „Anmerkung“ shows wherever the reader may set marks, „Messen“ above it on a
  drawing (`tape.available`) at every width but not on a phone, which has no
  measuring. Each takes its tool in hand on the page and a second press lays it
  down, and its „?“ stands beside it while it is in hand; no tool opens another
  view. With „Messen“ in hand the points decide: two make a
  length, three or more an area (`closesShape` in `use-sheet-tape.ts`), and
  Enter, a double click, „Fertig“ at the value on touch or a click on the first
  point end it. The engine's value then stands at the line with „Als
  Anmerkung“ and ✕ (`MeasuredChip` in `measure-layer.tsx`); „Als Anmerkung“
  opens an ordinary point draft holding the value (`ReviewDraft.body`). While a
  tool waits, its next step in a few words follows a mouse below and left of
  the cursor, clear of the snap tag and the running length on its right, with
  „Esc“ beside it („Ersten Punkt anklicken“, „Weiter anklicken · ↵ beendet“;
  `HintChip` in `document-view/plan-hint.tsx`). It goes when the cursor leaves
  the stage, rests on a control or a menu opens. On touch the same few words
  stand once over the page bar (`TouchHint`), and a screen reader hears the
  whole sentence (`ArmedStatus`). The one line on the page is „Maßstab prüfen“
  (`PlanMeasure`), while the scale is in doubt and a value shows, or the page
  has none, and with it „≈“ before the value.
  A right-click is the menu of what is under it and of the tool in hand
  (`entriesAt` in `lib/file-view-menu.ts`): on the paper, on a pin, on the
  desk around the pages („Einpassen“) and on a selected passage of a text, each
  ending with „Datei ›“, the file's own entries from its ⋯ one step down
  ([`document-annotations.md`](../architecture/document-annotations.md)).
  The pins are live: a press opens the thread
  beside the pin, or from the bottom on a narrow view, and Escape steps back
  one thing at a time. The header keeps its one shape; what a new Fassung
  changed is the Index chip on the plan and its one row in Details, in the
  chip's words („△ Index C · 3 Änderungen“). Preview:
  `/dev/drawing-tape?variant=preview`.

## The card of a document that is still being read

**Preview:** `/dev/file-browser?variant=uploading`

> "Whilst uploading, but the preview is already available, it looks weird."

The preview being there was never the problem — a PDF thumbnail is produced at
upload time while the rest of ingestion runs after it, so a card can legitimately
show its page render under a *Processing* badge. What looked wrong was the tile
around it.

An unsettled document has **no AI summary yet**. Its settled neighbours do, so
they are taller, and a CSS grid row is as tall as its tallest cell — every other
cell stretches to match. `FileCard` filled that stretched cell with a
fixed-height content block, so the leftover height collected at the *bottom*:
the `size · time` footer floated in the middle of the tile with a band of dead
surface underneath it, and the footers in a row did not line up. The card looked
half-drawn at exactly the moment the user was watching it most closely.

Two things changed, and the order matters:

- **The description slot is held, not left blank.** Two skeleton bars occupy the
  two lines the summary will land on, exactly as the thumbnail well shows a
  skeleton while its request is in flight. An empty gap reads as a card that
  failed to render; a skeleton says the sentence is coming. It is `aria-hidden`
  — the badge beside the thumbnail already says *Processing* in words, and a
  screen reader should hear that once rather than twice. It is shown only for a
  settling status: a `failed` document shows its reason, and a settled document
  with genuinely no summary shows nothing rather than a bar that will never fill.
- **The raised white block is `flex-1`**, so it absorbs whatever height the
  stretched cell has left and the footer tab sits on the bottom edge of every
  card. A skeleton is close to the height of the sentence it stands in for but
  never exactly it, and a two-line summary next to a one-line one has the same
  problem — so the row still needs the block to grow. The same block in
  `DocumentAnswerCard`'s unresolved tile got the same treatment, for the same
  reason. This is a property of the shared card, so the Bürobibliothek (which draws the same `FileCard`) is fixed by the same change.

**The second half of the same moment:** the thumbnail cache treated "no
thumbnail" as permanent. If the page rendered a second before the backend
produced the preview, the card cached that miss for the whole page lifetime and
kept the sketch placeholder until a reload — the settling poll refreshed the row
but never re-asked the route. A miss for a document whose status is still
settling (`isSettlingStatus`, now shared with the poll in
`document-status.tsx`) is now provisional: it is evicted, and the status
transition to `ready` re-asks. Terminal statuses keep the cached miss, so a
document that genuinely has no thumbnail still costs one request.

## One byte formatter, one byte convention

There were two functions computing the same quantity differently:
`formatBytes` (decimal, 1000-based) and `formatFileSize` (binary, 1024-based).
So a 1,048,576-byte document read as **1.0 MB** on its card and contributed
**1 MB** to the org's storage figure, and an administrator's 1 GB quota rendered
as 0.93 of itself. Each copy looked locally correct, which is what makes a fork
like this survive.

The mismatch went deeper than display. Upload ceilings were computed as
`MB * 1024 * 1024`, so `FILE_UPLOAD_MAX_SIZE_MB=100` actually admitted
104.9 MB — while the storage quota beside it used `BYTES_PER_GB = 1e9`. The
binary formatter then printed that binary limit as "100.0 MB", so the two errors
cancelled and the inconsistency stayed invisible. Fixing either half alone makes
the enforced limit and the sentence describing it disagree, so both moved:

- `formatBytes` is now the only byte formatter (`lib/format.ts`), absorbing the
  nullable input and the `0 B` zero case the deleted one handled. The byte tier
  is the one place Intl does not own the unit word — CLDR's short form for
  `byte` is the literal word ("878 byte"), which reads as a typo in a column of
  "4.8 MB".
- `BYTES_PER_MB = 1e6` (`shared/config/request-body-limit.ts`) now backs the
  document ceiling, the IFC ceiling, the transport limit and the client-side
  fallback constants, matching `BYTES_PER_GB` on the storage side.

**Behavioural consequence, stated plainly:** the effective upload ceiling drops
~4.9% (104.86 MB → 100.00 MB for a deployment configured at 100), and likewise
the IFC ceiling (262.1 MB → 250.0 MB). That is the limit becoming the number the
administrator actually configured. Raise the env var if the old headroom was
being relied on.

## The folder brief and the read state of a folder

**Preview:** `/dev/folder-brief`

At the Jour fixe of 2026-10-09, feld72 raised three things. The read state of
nested folders was not visible. Answers called documents missing that had been
read. And checking folder by folder did not scale. The folder brief and the
state on each folder row answer all three from the listing the Files view
already holds.

The brief sits above the file list at every folder level, in Dateien and in the
Bürobibliothek. It describes the folder and everything below it, not only the level
on screen. It is folded by default to one muted line, the headline and its scope
(„35 von 44 Dokumenten gelesen in diesem Projekt“), with no border, bar or
legend. Open by default, the card took the top third of every folder for a
status most people opening a folder were not asking about.

The line is the card's header in both states, and it opens in place: a click
leaves it where it is, fades the card's border in around it, and opens the bar,
legend and sections below it. A first version swapped the line for a separate
card with its own heading, so the thing just clicked disappeared and its words
came back elsewhere in another size. The fold is remembered per browser, as the
card and list choice is.

| Part | What it says | Each count opens |
|---|---|---|
| Bar and legend | How many documents in the subtree the agent has read, and where the rest of those it is meant to read stand: being read, failed, held back. The headline names the read count, so the legend does not repeat it; with it, the legend adds up to the headline's „von N“. Documents the agent never reads follow last, „16 weitere nicht in der Wissensbasis“, outside the sum, and then the headline says what „alle“ counts („Alle 27 Dokumente der Wissensbasis gelesen“). The bar is a hairline, drawn only while something is still open: everything read is the quiet case, with no bar at all. | The flat list of that state, across all subfolders |
| What needs a person (first, open) | Failed documents, with one button to read all of them again. Documents held back by the content check. Citable documents the agent placed in no document type. Each „Anzeigen“ has its own accessible name. | The flat list of those documents |
| What it is about (folded) | The document types and disciplines the agent assigned to the citable documents, each family under its label („Dokumentart“, „Fachbereich“), most frequent first, and the kinds of content it found. „Sonstiges“ always comes last. Then the topics the agent recognised (up to twelve), and for photos the span of days the camera says they were taken on. Folded, its line names the types. A long chip truncates and carries its full text on hover. | The flat list of documents with that tag or topic, or of the dated photos |
| Where it sticks (folded) | Up to four subfolders, worst first, whose own documents need attention or are being read. Each is named by its path, so the reader lands on the folder with the trouble and not on an ancestor. | Walks into that folder |

The order is what the reader has to do: what needs them first and open, then
„Was {productName} noch fehlt“, „Worum es hier geht“ and „Wo es hakt“, each folded to
one line that already names what it holds. Opened in full the brief was taller
than a laptop screen, and the listing it introduces started below the fold.

The brief counts one entry per document, as the listing shows it (ADR-0099): an
older Fassung whose newer one is in the corpus is left out of every count, the
pages, the chips, the failures and the re-read, whatever the „Ältere Fassungen“
filter says.

At the project root only, a fifth part, „Was {productName} noch fehlt“, lists the
documents the intake answers say the project should hold and that no file is
bound to yet. These are the entries the agent reads as its missing documents. A
file that is in the project but not yet bound to its role still shows here as
missing, because the agent cannot tell which file it is until it is bound.

The re-read button appears only for a reader who may write in that folder,
because a re-read changes the document for everybody who can open it. It sends
the same request as a document's own „Erneut lesen“, four at a time, and each
row turns to „Wird gelesen“ as its answer comes in.

**Folder rows in the list view** show the worst state of everything in their
subtree, as one swatch and one phrase, in this order: failed, held back, being
read, and then „Alles gelesen“ when every document the agent is meant to read is
citable. The folder tiles of the card view carry the same mark as a coloured dot
beside the name, without the words, which are its tooltip and its screen-reader
text: the card view is for browsing, the list view is the detail view, and the
phrase on every tile was louder than browsing needs. For the same reason a file card carries a status
badge only when the document is not simply citable (being read, failed, held
back, never indexed); „Zitierbar“ is spelled out in the list view's status
column. An unplaced document is not named on a row. It appears only in the
brief's „Where it sticks“, because on most folders of a project it would be
noise. An empty
folder, or one holding only documents the agent never reads, shows nothing.

**Where the data comes from.** Nothing is fetched for the brief or the rows.
The browser computes both from the listing the Files view already loads:
`buildFolderBrief` for the folder on screen, and `subtreeTallies` for every
folder at once, in one pass over the documents. The one extra request is
`GET /api/projects/{id}/document-roles`, which supplies the missing list. The
browser reads it again whenever a document in the tab changes. The Bürobibliothek
has no project, so it makes no such request and shows no missing list.

**Content of unreadable documents is never shown.** The brief takes what it says
about a document only from citable documents. A document that is failed, held
back, still being read, or not in the knowledge base is counted. Its tags,
disciplines, content kinds and summary stay out of the brief. A document the
content check has not released cannot reach the reader through the brief.

## Folders that say what they hold, and the agent's filing suggestion

**Preview:** `/dev/filing-suggestions`

A folder carries a short description of what belongs in it (migration 0145),
on both shelves. It shows as one muted line on the folder's tile and row, and
at the top of the folder („Bescheide und Stellungnahmen der Baubehörde …"). A
reader who may write the folder edits it there („Beschreibung bearbeiten", or
„Beschreiben, was hierher gehört" on an undescribed folder) and from the
folder's menu („Beschreibung …"); a reader who may only read sees the text and
no way to change it, and an undescribed folder shows them nothing. The dialog
folds whitespace, clears the description when emptied and refuses more than
500 characters before it asks the server.

The agent reads the descriptions when it suggests where an upload belongs
([`proposed-changes.md`](../architecture/proposed-changes.md#filing-suggestions)).
One proposal per target folder (`file_operation`, no conversation), so a person
confirms per folder. Every control below is that proposal
(`useServerProposal`): a decision anywhere is the same record, inbox item and
Langfuse score. A decided entry says what happened („In „Bescheide“
verschoben.“, „Bleibt, wo es ist.“) until the shelf re-reads it away.

While an upload is on screen the shelf reads its open suggestions again when
its live channel says so (`useFilingSuggestions`): the filing job publishes
`shelf.changed` once it has proposed or withdrawn something
(`reviewUploadFiling`), and a poll once a minute stays under it for a lost
hint. Otherwise they are read when the shelf is shown and after a change.

**The chip, on the file.** The suggestion reaches the person where the file is:
a small pill on the left of the card's footer, right after the name in the list
view, and on the row of the upload tray. The agent's glyph and „→ Bescheide“, the
last segment of the target path, with a quiet „neu“ for a folder the move
creates (`FilingChip`, `components/ui/filing-chip.tsx`). It is calm because a
batch upload can put ten on one screen: the card's own surface, no fill colour
of its own, a dashed edge in the strongest hairline that turns solid on hover
and while open. It fades in (opacity only) and never moves anything.

**A tile keeps its size.** The chip's margin box is one line of `text-xs`
(24px tall, `-my-1`), so a card with a suggestion is exactly as tall as one
without, the grid never jumps when a suggestion arrives or goes, and a list row
or an upload row keeps its one height. The footer is the card button's sibling,
because a button cannot hold a button; a click on the rest of it opens the file
as the card does. On a narrow tile the chip's folder name ellipsizes first, then
the relative time drops (a container query on the footer); the footer never
wraps and the glyph is never cut. An earlier version added a grey block of its
own under the footer and grew the card; the product owner rejected it as a
second colour on the card.

**The popover, the decision for this file.** The chip is a button
(`aria-haspopup="dialog"`) that opens the kit's `Popover`: the move as two path
lines, where it is now struck through and muted („Eingang“, or „Projektordner
(oberste Ebene)“ / „Bürobibliothek (oberste Ebene)“ for a file at the top of the
shelf) and „→ Behörde/Bescheide“ with „neu“ where created (`PathChange`); the
reason, up to three lines; and the answer, „Belassen“ (tonal) and
„Verschieben“ or „Anlegen und verschieben“ (primary: in here it is the focal
action). When the proposal moves more than this file the popover says so („mit
1 weiteren Datei“), the button reads „Alle 2 verschieben“, and while it is open
the other cards and rows it moves are outlined, so one file's control never
moves a file the person cannot see. A reader the server says may not decide
sees the path, the reason and „Verschieben dürfen nur Personen, die hier ablegen
dürfen.“, and no buttons. Escape closes it and focus returns to the chip;
clicks and keys inside never reach the card or row. The proposal is read when
the popover opens, not when the chip mounts.

**The filing bar, the decision for a folder.** Above the grid and the list of a
folder (`FilingBar`, `features/documents/components/filing-bar.tsx`) when one
target folder in view collects two files or more; then it lists every target
folder of the view, one line each: the path in full and never cut, „neu“, the
count („2 Dateien“), and „Belassen“ and „Verschieben“ / „Anlegen und
verschieben“ (both tonal), under „{productName} schlägt vor, 3 Dateien abzulegen“. With
one file per folder the chip is the shorter way, so the bar stays away. It is
quiet: the card surface, one hairline, no shadow. Hovering or focusing a line
fills it and outlines the cards and rows it would move, a 2px strongest-hairline
outline at offset 2 (inset in a table row and the tray), no fill change
(`components/ui/highlight.ts`). The highlight is shared through one small
context holding a store, so lighting two cards re-renders those two. The
upload tray always shows the bar for its batch, even for one file, because
filing is the job there; the setup page's „Ablage“ is the same bar with each
line naming its files.

## Fassungen: a suggestion, then a person's link

feld72 asked for „eine Logik wie bei Planfred“: only the newest state of a
document is the basis, the older ones only on request, and any automation only
as a suggestion a person confirms, also when a new state does not carry the
old file name. ADR-0099 records why this is a link between two documents and
not a merge.

The agent suggests in two ways:

- **By name.** Each file carries the name-based suggestion, computed when its
  listing is read, so a document uploaded before this existed is still asked
  about, on the file. The agent's `list_files` reads index and date with the
  same grammar, twins held to one fixture
  (`tests/fixtures/revision_series_cases.json`).
- **By reading.** After a new document is read, a model compares its summary
  with the documents it could replace, name matches first, and keeps a
  suggestion only above a confidence threshold. The preview names the basis:
  the name, or what the agent read.

The preview's one section „Fassungen und Freigabe“ (`document-revisions.tsx`,
below) asks the question. „Ja,
neuere Fassung“ links the two, and „Nein“ is remembered, so the same pair is not
suggested again. Once linked:

- the older document says it is replaced;
- the agent's search leaves it out unless a turn asks for it by name;
- the newer document shows „Was sich geändert hat“, a model's reading of both
  summaries, with the caveat that dimensions are checked in the document.

A same-name re-upload (ADR-0054's version chain) gets the same change line
against its previous version.

**One section, not two: „Fassungen und Freigabe“** (`document-revisions.tsx`,
mounted once in `document-view/view-details-content.tsx`, directly under the agent's reading).
It replaced „Fassungen“ (the older documents linked under other names) and
„Freigabe und Fassungen“ (this document's own uploads and the approval
controls, last in the rail), which described one history in two places.

- **Header, always visible, about the NEWEST Fassung only** (`lib/revision-standing.ts`):
  „Fassung 2 · In Prüfung“; the track with its four stages named (Entwurf, In
  Prüfung, Freigegeben, Veröffentlicht), the last one reached in ink; the next
  step with a person („Nächster Schritt: Freigabe durch Sabine Gruber“, from the
  open round's recipients, `reviewerUserIds` on the version listing; „Ihre
  Freigabe“ when it is the reader's; „ein Teammitglied“ only when the name is
  unknown); and which Fassung the agent answers from, in one sentence. When that is
  an older one, the sentence names it by number („{productName} antwortet weiter aus
  Fassung 1.“), so the header and the rows cannot contradict each other.
  Published is not answerable until read: while a person's re-upload is read,
  or after its reading failed, the previous upload keeps „aktuell“ and the
  sentence names it, because the knowledge layer retires the old passages only
  once the new ones are stored. A first upload being read says „{productName} antwortet
  daraus, sobald sie gelesen ist.“ Publishing an agent document purges first, so
  nothing stands in for it. A
  person's upload, born published without a review, gets no state word and no
  track; a Fassung a newer document replaced is „Ersetzt“, without a track.
  Under the header, when a decision is the reader's: „Freigeben“ and
  „Änderungen anfordern“ visible, „{productName} überarbeiten lassen“ and „Ablehnen“
  behind ⋯, and one line on what approving means.
- **Body, a disclosure:** the suggestion card, then ONE timeline, newest first and
  numbered „Fassung 3, 2, 1“ (`buildRevisionTimeline`) across the uploads under
  this name (`useDocumentLifecycle`) and the older documents under other names
  (`file.revision.history`), merged by date. An older Fassung that was opened has
  the newer document as its top row. The index or date is a secondary tag;
  „aktuell“ marks only the Fassung the agent answers from; no row says „Ersetzt“.
  Each fact once: the person and date on the act line („Hochgeladen von Anna
  Berger · 14.08.2026“; an upload never reads „Freigegeben“), a file name only on
  a row that is another document, cut in the middle (`MiddleTruncate`). One
  visible action per row (Öffnen); Herunterladen, the line diff, Vergleichen and
  „Verknüpfung lösen“ (a direct predecessor, `canManage`) behind its ⋯. Two
  Fassungen that cannot be laid over each other (text, Markdown, CSV) get
  „Textvergleich öffnen“ in the comparison dialog, which shows their line
  comparison under the row (`GET /api/documents/{id}/text`, `lib/documents/text-client.ts`).
  „Datei stilllegen …“ is one quiet line at the end; its confirm lists what it
  does.
- **It opens itself** on the attention edge, once: a decision is this reader's to
  take (`lifecycleNeedsReader`), the agent has an unconfirmed suggestion, or the file
  is an older Fassung. A reader who closes it keeps it closed.
- **Surfaces without lifecycle permissions** (the Bürobibliothek sheet, the chat peek)
  get the same section with the cross-name timeline and the suggestion, and no
  controls; the uploads under the name are read only when the listing says there
  is more than one.

Preview: `/dev/revisions` (nine states at the rail's real 248px, `?locale=en`), `/dev/document-lifecycle`.

**Looking at two Fassungen together** (`revision-compare/`, „Fassungen
vergleichen“). A full-screen dialog with three views: *Nebeneinander* (two
sheets that scroll and zoom as one; stacked on a phone, each fitted to half the
height, which is why a phone opens in *Wischen* instead), *Überlagert* (older inked cyan, newer orange, multiplied, so unchanged
lines go dark and changes keep a colour; the colour key, with the computed
swatch for „unverändert“, and the fader sit in a bar under the sheet, only in
this view) and *Wischen* (a draggable divider in a fixed near-black ink with a
white halo, so it shows on the white sheet in dark mode too, and „Älter“ /
„Neuer“ tags with the file names on each side of it). The toolbar keeps one
height in every view; on a phone it is two rows, with the view names spelled
out. Keys: ← → and Page Up / Down turn the page, Home and End go to the ends, 1
2 3 switch the view, Esc closes; the dialog opens with focus on the view
switch, reads the keys through its description and gives focus back to the
control that opened it. Zoom says „Einpassen“ when the whole sheet fits and a
percentage of that fit otherwise (up to 1600 %, so an A1 sheet's 2.5 mm
lettering reads on a phone); Ctrl or Cmd + wheel and a two-finger pinch zoom at
the pointer, dragging pans. Past the canvas budget (`pdf-raster.ts`) a page is
drawn soft and the part on screen sharp once the frame rests; a zoom repaints
off-screen, so the sheet never blanks mid-pinch. File names are cut in the
middle (`MiddleTruncate`, `lib/text/middle-truncate.ts`) from where the two
names first differ, so the index survives. Both pages are drawn at one scale
in a shared box; when the page counts differ the dialog says so. „Seite N mit
{productName} vergleichen“ asks the vision comparison for that page
(`useRevisionVisualChanges`); each answered page is kept, so marking page 2
keeps page 1's boxes. The boxes are numbered outlines in the mark ink (dashed
in the overlay) on the newer sheet, and the list beside it (under it below
1024 px) groups them by page, with the agent's sentence under its box's label when
the counts pair, and the caveat that dimensions are checked in the document.
Below 1024 px the list is a bottom sheet behind an „Änderungen“ button with the
count; choosing a change closes it and shows the box. On a phone, upright or on
its side, the dialog fills the screen and clears the safe areas.
Boxes and rows are one selection: hovering or focusing either lights both (a
tooltip names the box), clicking a row turns to its page and scrolls its box
into view. A refusal names the remedy and offers a retry where one can help
(409: still being read; 502/503: the agent not reachable). Boxes already known can
be passed as `overlays`; a run replaces them. PDFs and office files (through
their PDF rendition) are drawn with the preview's pdf.js runtime, images from
the preview URL; a page load that fails names the file and offers „Erneut
versuchen“, anything that cannot be drawn shows „Diese Dateien lassen sich
nicht visuell vergleichen“ with „Textvergleich öffnen“ (when the surface passes
`onOpenTextCompare`) or „Zum Fassungsverlauf“. A surface mounts it with
`useRevisionCompare(loadSource?, { onOpenTextCompare? })`
(`openRevisionCompare(older, newer, overlays?)` plus `{compareElement}` once).
A link can open it too: `?doc=<newer>&compare=<older>` on the files page, which
the inbox's „Fassungen vergleichen“ uses (`use-compare-param.ts`).
Preview: `/dev/revision-compare`.

**Names are never more than the reader may see.** The BFF resolves each linked
name to a document the reader can open. A reference to a held, restricted or
archived document is dropped, not shown (`lib/documents/revision-links.ts`).

**Naming.** No surface calls a file a plan. A name with an index says a file
has Fassungen, not that it is a drawing (CONTEXT.md, „Fassung“), and
`src/i18n/forbidden-file-words.spec.ts` holds the copy to it.

## Sorting the root

„Alle Dateien in Ordner einsortieren…“ (⋯ → Erweitert) sorts up to 5000 loose
files into the shelf's folders as a server run (ADR-0121,
[`proposed-changes.md`](../architecture/proposed-changes.md#sorting-the-root)).

**Preview:** `/dev/root-sort` (the review; `?variant=unsure`), and every
working state: `?variant=starting`, `waiting`, `working`, `grouping`,
`applying`, `done`.

**The complaint.** The first version felt broken. A session on 21 October 2026
(PostHog) shows why: the person started a sort, saw a bar at „0 von 24“ and
nothing else for thirteen seconds, closed the dialog, and started it again. The
cursor a slice commits only moved when the slice ended, three calls of 60 files
that each took 35 to 53 s, so the count jumped once a minute and stood still in
between. Grouping was a spinner with no number. And after they had applied, the
Postfach still said the review was ready.

**What it does now, law by law:**

- **Visibility of system status, Doherty threshold.** Something on screen
  changes every few seconds: the count and the bar after each call of 30 files
  (the server writes its progress per call, migration 0174), the files just
  placed below them, and during grouping a clock („Läuft seit 42 Sek.“), because
  a number that visibly moves is the difference between working and hung. A run
  whose job waits for a free worker says so instead of sitting at zero.
- **Goal-gradient, Zeigarnik.** The four steps (Zuordnen, Neue Ordner,
  Durchsehen, Verschieben) are one track (`StageTrack`) shown from the intro to
  the end, so the review reads as step three of four, and the person sees how
  much is behind them. Time left („Noch etwa 2 Min.“) appears once there is a
  rate to read it from, rounded up, read over two minutes because progress
  arrives in steps rather than as a stream.
- **Labor illusion, operational transparency.** „Zuletzt zugeordnet“ names the
  last four files and the folder each went to. The work is seen happening, and
  a wrong guess is visible before the review.
- **User control and freedom.** The dialog says, in every working state, that
  closing it is safe, and where the result will arrive (the Postfach for a
  review, the dialog for a move).
- **Peak-end rule.** The end is a checkmark and a count, with Undo beside it
  whenever something moved; a notice that has done its job is resolved, so the
  last thing the Postfach says about a run is true.
- **Tesler's law, error prevention.** The intro says what will happen before
  anything does: assignment, new folders, a review, and nothing moves until the
  person applies.

The run also got faster where it was slow: calls of 30 files, six at a time
(measured: as accurate as 60 and a quarter faster per call), and moves four at a
time.

## Where the code lives

| Concern | Module |
|---|---|
| Byte-level upload transport (the only XHR in the app) | `src/lib/http/xhr-upload.ts` |
| A folder's description: the line, the dialog, the edit (`describe`) | `src/features/documents/components/folder-description-dialog.tsx`; `src/features/documents/hooks/use-folder-tree.ts` |
| The agent's filing suggestion: the chip and its popover, the highlight, the filing bar, the shelf's open suggestions | `src/features/documents/components/filing-suggestion.tsx`; `src/features/documents/components/filing-bar.tsx`; the kit: `src/components/ui/filing-chip.tsx`, `path-change.tsx`, `suggestion-panel.tsx`, `highlight.ts`; `src/features/documents/hooks/use-filing-suggestions.ts`; `src/features/documents/lib/filing-suggestions.ts` |
| The folder brief: a folder's subtree tally, the brief, what each count selects | `src/features/documents/lib/folder-knowledge.ts`; `src/features/documents/components/folder-brief.tsx` |
| Revision series read from file names (TS twin of `packages/knowledge-layer/src/knowledge_layer/revision_series.py`) | `src/lib/documents/revision-series.ts` |
| The preview's Fassungen und Freigabe section; the timeline rule; the lifecycle data; the link request | `src/features/documents/components/document-revisions.tsx`; `src/lib/documents/revision-timeline.ts`; `src/features/documents/hooks/use-document-lifecycle.ts`; `src/features/documents/lib/revision-request.ts` |
| A folder's read state: the dot on its tile, the dot and phrase on its list-view row | `src/features/documents/components/folder-read-state.tsx` |
| Bulk re-read, four requests at a time, and the one request each sends | `src/features/documents/hooks/use-bulk-reingest.ts`; `src/features/documents/lib/reingest-request.ts` |
| The missing list, shared with the agent's prompt | `src/lib/document-roles/prompt-loader.ts` (`loadMissingDocuments`); `src/features/documents/hooks/use-missing-documents.ts` |
| Phase model, batch summary, rate/ETA estimator | `src/features/documents/lib/upload-progress.ts` |
| Bounded-concurrency batch runner | `src/features/documents/lib/upload-queue.ts` |
| Explorer ordering (numeric collator, status rank) | `src/features/documents/lib/file-sort.ts` |
| Upload surface | `src/features/documents/components/upload-tray.tsx` |
| Explorer detail view | `src/features/documents/components/file-list-view.tsx` |
| The shared document card (grid anatomy, thumbnail loading) | `src/features/documents/components/file-card.tsx` |
| Status semantics + the settling predicate both the poll and the card read | `src/features/documents/components/document-status.tsx` |
| A state's glyph and ink, for the badge and the tray row | `src/features/documents/components/ingestion-atoms.tsx` |
| Orchestration (validation, fan-out, cancel, polling hand-off) | `src/features/documents/hooks/use-file-upload.ts` |

The logic is in plain modules with their own fast specs rather than inside the
components, per the note on `InputArea.spec.tsx` in `AGENTS.md`: the entire
progress model is exercised without a clock, a DOM or a React tree.

## What this does not change

- The backend ingest pipeline and its job-status API are untouched. The
  `progress_percent` it reports is still stored on the tracked file; it is simply
  no longer drawn as a bar, because it is not a position.
- Session (chat) uploads now take the same per-file path as the other shelves,
  to `/api/session/documents/upload` (ADR-0047 Phase 2), so they get per-file
  bytes, cancel and failure too. They used to send the whole batch as one
  multipart request straight at the ingestor.
- The chat's file dialog (`FileSourcesTab`) deletes only the chat's own
  attachments. With the project chosen as the destination it lists the project
  files but offers no delete, and says to delete them in the project's files:
  a project document is shared, and its delete (legal-hold check, every
  version's objects) belongs to the Files workspace, where the document's
  context is. The dialog's old delete did nothing anyway: it sent a document id
  to the proxy's chunk-only file delete, which expects a filename.
- Validation, quotas, tenancy and authorization are unchanged.

## One workspace, two shelves

**Date:** 2026-10-06 · **Surfaces:** project Files workspace, org Bürobibliothek

The Archiv was a flat card grid (`ArchivLibraryPane`) beside a 1,600-line project
workspace, and every capability the project got (folders, drag to move, folder
upload, list view, filters, sort, `?doc=`) had to be built a second time. The
Archiv now has all of them because it is the same component.

`FileWorkspace` (`features/documents/components/file-workspace.tsx`) takes a
`FileShelf` descriptor (`lib/file-shelf.ts`). `ProjectFileWorkspace` and
`OfficeShelfWorkspace` are adapters that build one and supply the header. Shared, and
therefore no longer able to drift: `useLevelListing` and `useShelfSummary`
(one folder level page by page and the shelf's counts, ADR-0102),
`useFileListing` (the paged drain with its generation guard and settling poll,
now the fallback), `useFolderTree` (load, create, rename,
move, delete, with the `files` strings), `useDocumentMoves`, `useShelfUpload`
(the plan, the ensure request, moves of unchanged documents, `folderIdFor`),
`useFolderParam` (`?folder=`), `useViewPreference` (`files.view`), `useSortPreference` (`files.sort`, the chosen column and direction, never a search's relevance order),
`useFileSearch` (takes the shelf's search route), `usePreviewChannel` and
`useDocParamSync` (`?doc=`), `useModelLink` (`?model=`, which opens the model as its own document in the view), and the one row mapper
`toFileItem`.

What a shelf may differ in is exactly the fields of `FileShelf`:

| Field | Project | Archiv | Why it is inherent |
|---|---|---|---|
| `endpoints` | `/api/documents?projectId`, `/api/projects/{id}/folders` | `/api/documents?scope=office_shelf`, `/api/office-shelf/folders` | Two stores |
| `canManage` | always | `org:office_shelf:manage` | Archiv writes are an org permission; a read-only member sees folders, search, filters, preview and download, nothing that mutates |
| `canCollaborate`, `currentUserId` | collaboration flag | off | Assignment is project-scoped |
| `askAbout` | opens the project chat | absent | There is no Archiv chat to open |
| `preview` | `store` (the project shell hosts it; chat shares it) | `dialog` (the sheet has no host) | Where a preview can be mounted |
| `handoverKey` | project id | absent | `ProjectFileDrop` hands a drop to a project only |
| `messages` | „… in dieses Projekt", „in {productName}s Wissen" | „… in die Bürobibliothek", „in der Bürobibliothek" | Two sentences naming the shelf |
| header | `ProjectSectionActions` portal into the section's `PageHeader` | the same band (`SECTION_HEADER_CLASS`) and `PageHeader`, with a count pill by the title and the sheet's close beside it | Each frames the same controls |

The tag chips of the old Archiv grid are „Kategorie" in the shared filter menu
(`FileFilters.tags`, any-of), so they work under folders and on every shelf. The
Archiv's semantic search is the pane's own: the one search (`POST /api/search`, ADR-0136) for
documents only, with `?scope=office_shelf` or `?projectId=` (`projectSearchScope` /
`OFFICE_SHELF_SEARCH_SCOPE`); a search is shelf-wide unless the reader keeps it to the open
folder (below), exactly as in Dateien. A result shows the passage and its page and keeps the
search's order; it shows no score.

**Preview:** `/dev/office-shelf-library` renders the real workspace over fixtures
(`?state=readonly|loading|empty`, `?folder=f-plan`).

### Where a found file lies, and where a search looks

**Date:** 2026-12-02 · **Surfaces:** project Dateien, the Bürobibliothek, Meine Ablage

A search lifts files out of their folders, so a result has to say where it lies and
take the reader there.

- **„Ort“.** While a search is in force (the name search or Enter's content search),
  the list view has an „Ort“ column after the name: the folder path, `Pläne / EG`,
  the root as „Ablage“. On a narrow list the column keeps 38 % of the row and cuts
  the path from the left, so its last folder stays readable; the whole path is the
  cell's title. A card names the same path on its own line above its facts
  (`FolderPlace`, `hooks/use-file-place.ts`).
- **A press to the folder.** The place in the column and on the card is a button:
  it clears the search and opens the file's folder with the file open in it
  (`?folder=<id>&doc=<id>`, `documentInFolderHref` in `lib/search-scope.ts`,
  `useShowInFolder`). The file's ⋯ and context menu carry the same as „Im Ordner
  anzeigen“, offered while a search is in force and wherever the file is not in
  the folder on screen (a file opened by a link); never while the folders failed
  to load.
- **„Dieser Ordner / Ganze Ablage“.** Inside a folder the search field offers
  where to look, once something is typed or the folder was chosen; at the root
  there is nothing to choose. The default is the whole shelf, as before. The
  choice lives in the address (`within=folder`, `useSearchWithin`), so the shelf
  search mode (`mode=search`, `SearchWorkspace` with the switch as `leading`) and
  a reload keep it. Kept to the folder, the name search asks the listing for
  `folderId=<id>&subtree=true` (the folder and every live folder under it, read
  from the folders' paths on the same shelf, behind the same
  `documentVisibleTo(reader)` and hidden folders); the drained whole-shelf view
  narrows the loaded rows to the same subtree in the browser (`filesUnderFolder`);
  Enter's content search and the shelf search pass `folderId` to `POST /api/search`,
  which already searches a folder with its subfolders.
- **Folders are found by name too.** The name search lists the folders whose
  name holds the query above the file hits, as tiles or rows the way a level
  shows them, each with its place (the folder it lies in) on the tile or in the
  „Ort“ column. The match runs in the browser over the folder tree the shelf has
  already read, so a hidden or unreadable folder is never found; it ignores case
  and spells ä ö ü ß as ae oe ue ss as `fold_german` does for file names, and
  drops other accents (`foldersMatching` in `lib/folder-query-match.ts`). Kept
  to „Dieser Ordner“ it looks below that folder only. Pressing a found folder
  clears the search and opens it (`NameSearchResults`, `useSearchHits`).
- **Hits can be picked.** Every gesture of the level works over the hits, found
  folders and files alike: Ctrl/Cmd + click, Shift + click, the lasso, Ctrl + A,
  „Auswählen“ in a file's menu, the selection bar and its right-click menu
  (move, copy, ZIP, delete), and dragging hits onto a found folder. What is
  picked is what the query shows: a narrower query drops the hits it no longer
  finds from the selection, and leaving or entering the search ends it. Hits lie
  in many folders, so the right to change is asked per hit: a file may move or
  go to the Papierkorb only out of a folder the reader may write, a folder only
  when the reader may write it and the folder it lies in
  (`changeableKeyTest` in `lib/changeable-key.ts`). „Verschieben“ and „Löschen“
  are offered while at least one picked hit may change; the run then carries
  only those, and a toast says how many stay where they are. A hit in a
  read-only folder does not lift for a move (it still drags out to the desktop)
  (`useSearchPicking`). The runs are the level's own: one move run, one copy
  run, one bin run, one ZIP, over ids from anywhere on the shelf.

### A folder has a link

**Date:** 2026-12-02 · **Surfaces:** project Dateien, the Bürobibliothek, Meine Ablage

A folder's ⋯ and context menu carry „In neuem Tab öffnen“ and „Link kopieren“, as a
file's do, on a folder the reader may only read too. The link is the explorer's own
address on the page the shelf lives on, with only `?folder=<id>` (`explorerLink` in
`lib/explorer-link.ts`, which the file's link with `?folder=<id>&doc=<id>` uses as well),
so a project folder links into that project's Dateien, an Archiv folder into the
Bürobibliothek, a Meine Ablage folder into Meine Ablage; `useFolderParam` opens it.
A middle click on a folder tile, row or crumb opens that folder in a new tab and leaves
this one where it is (`opensInNewTabOnMiddleClick`). Ctrl or Cmd + click keeps selecting
the folder, as above: a new tab from the keyboard and mouse together is the middle button.

### The folder tree beside the listing

**Date:** 2026-12-02 · **Surfaces:** project Dateien, the Bürobibliothek, Meine Ablage (desktop widths only)

Breadcrumbs and the back control reach a folder one level at a time; another branch meant
going up and down, and a drag into it meant resting on crumbs. A folder tree, as Finder,
Explorer and Drive keep one, is the shortcut, but most readers never need it, so it is
**hidden until the reader turns it on**: one ghost glyph (`PanelLeftOpen`, its name as the
tooltip, „Ordnerleiste einblenden“) beside the explorer's view controls, the view toggle on
the Bürobibliothek and Meine Ablage, beside the ⋯ that holds the view in a project. The
choice is remembered in the browser (`files.tree.shown`). Below `md` (a phone, a phone on
its side) neither the toggle nor the column is there (`DesktopLayoutOnly`); nor on a shelf
without folders, nor while the folders could not be read.

| What | Rule | Where |
|---|---|---|
| What it lists | The loaded folder tree (`folderNav.folders`: a hidden or unreadable folder is not in it), „Alle Dateien“ first, then each level in natural name order (`sortFolders` by name, numeric: „Plan 2“ before „Plan 10“) | `lib/folder-tree-rows.ts` (`folderChildren`, `folderTreeRows`) |
| How it looks | A 240px column on the paper, no heading, no border, no counts, badges or buttons on a row. One 32px line per folder (44 under a finger): its chevron (muted, only where it has subfolders), the folder glyph, the name cut at its end with the whole name as its title, indented 14px a level, 13px muted text. The open folder is the picked grey (`bg-selected`) in ink at 500, the hover the one wash (`bg-hover`) | `components/folder-tree.tsx` |
| Opening | A click on a row opens that folder, the same `?folder=` the tiles and crumbs use (`onNavigate`); the chevron folds and unfolds without opening. The open folder's ancestors unfold by themselves | `useFolderTreeExpansion` |
| What stays unfolded | Per shelf in the browser (`files.tree.expanded:<shelf>:<project>`), every read and write in a try, as the view choice is | `hooks/use-folder-tree-state.ts` |
| The keyboard | A WAI-ARIA tree (`role="tree"`, `treeitem` with `aria-level`, `aria-expanded`, `aria-selected` and `aria-current` on the open folder), one tab stop: ↑ ↓ move, → unfolds or steps to the first subfolder, ← folds or steps to the parent, Home and End, Enter or Space opens. The listing's roving focus, lasso, type-ahead and Backspace stay in the listing's own root, which the tree is not inside | `folderTreeStep` |
| A drop target | Every row takes what a folder tile takes, through the same `useFolderDropTarget` and the same handlers: a document, a folder or a selection moves (Alt copies), desktop files upload into that folder, a read-only folder refuses with its reason, a folder that cannot go there is not offered. A folded row unfolds after `SPRING_OPEN_MS` under a resting drag, so a drag can be carried down the tree | `FolderTreeItem` |
| Its menu | A right click on a row is the tile's folder menu (`FolderNavMenu`, which the tiles and rows of the listing use as well); „Umbenennen …“ renames in the row | `components/folder-nav-menu.tsx` |

### A ZIP is a folder that has not been unpacked yet

Both shelves accept a `.zip` through the same single entry point as a folder:
`handleUpload` in `hooks/use-shelf-upload.ts`. `lib/expand-zip.ts` unpacks it
in the browser (`fflate`, loaded only when a ZIP is present) into `File`s that
carry a `webkitRelativePath`, the shape `readDroppedTree` already produces, so
the plan dialog, the one-request folder creation and the new-version prompt
need no knowledge of archives. Neither shelf's upload route, allow-list or quota
check changed: the server only ever sees ordinary files.

Four decisions worth keeping:

- **Refuse, never half-take.** The entry count and the unpacked size are read
  from the central directory before anything is inflated; past either ceiling
  (`MAX_ZIP_ENTRIES`, `MAX_ZIP_UNPACKED_BYTES`) the whole archive is refused with
  a sentence. Same argument as the dropped-folder bounds.
- **Members get the MIME type a picker would have given** (`mimeTypeForFileName`,
  from the table the accept-list is built from). The preview routes decide
  whether a document can be previewed from the stored content type, so an
  untyped file would upload and then never preview.
- **`.zip` is offered by the durable pickers and the drop overlay only**
  (`withZipAccepted`, `acceptZip`), not through the accept-list the server
  enforces and not in the chat, where an archive is not a document. `.ifczip`
  stays a model: the pattern needs the dot.
- **A member keeps the name it had on the packer's disk** (`unzipNamed`,
  `lib/unzip-named.ts`). A name the archive marks as UTF-8 is read as UTF-8; an
  unmarked one is read as UTF-8 when its bytes are UTF-8 (macOS's Archive
  Utility, which also writes `ü` decomposed) and otherwise in DOS code page 850
  (Windows), then composed (NFC). `fflate` alone reads an unmarked name as
  Latin-1, so „Straße“ from a Mac arrived as „StraÃ\u009fe“, a name with a
  control character in it, which the file service refuses to read.

### Moving one file or folder: the folder picker

**Date:** 2026-12-02

„Verschieben nach …“ on one file or one folder, from its ⋯ or its right-click
menu, opens the same searchable folder picker a selection opens
(`FolderPickerSheet`), with a mouse as with a finger. It used to be a flyout
submenu on a desk, every folder as a path in a box of 16 × 18 rem with no
search: past a few dozen folders the one you wanted was a long scroll away,
and the flyout closed when the pointer slipped off it. The picker lists every
folder by its full path, narrows as you type, marks where the item lies as
„Hier“ and refuses it, and refuses what the folder tree would not accept (a
folder into itself or below itself, `canAcceptMove`). A pick runs the single
move it ran before: a file through the document move with its name-conflict
question, a folder through the folder tree's move. Closing the picker, by a
pick or by Escape, gives focus back to the file or folder it was opened from,
or to its neighbour once the item has left the level (`objectAnchors`).
„Kopieren nach …“ already opened the picker and returns focus the same way.
`ActionMenu` has no submenu entry any more.

**A new folder from the picker.** Where the shelf may create folders, the
picker ends in „Neuer Ordner“ (`FolderCreateContext`, provided by
`FileWorkspace`; `folder-picker-create.tsx`). It creates inside the highlighted
destination, the row last focused, or at the top level when none is, and says
which („Neuer Ordner in „Statik““). It goes through the folder tree's create,
the request „Ordner anlegen“ sends (`useFolderTree().createFolder`), so a
read-only folder refuses and a taken name is reported by name, with the name
left in the field to change. It is not offered where the reader may not write
the highlighted destination (`mayWriteAt`), nor to a reader who may not manage
the shelf. The new folder then stands in the list, the search cleared,
highlighted and focused as the destination: Enter or a click moves there.
Nothing moves on the create alone, because a pick in this picker is the move
itself. Escape in the name field closes the field, not the picker, and puts
focus back on „Neuer Ordner“. The pickers of the E-Mail-Eingang have no shelf
create behind them and offer none.

### Picking files and folders together

The selection works as in Finder, on folders as on files: Ctrl or Cmd + click
adds or takes out one item, Shift + click takes the range between the last
click and this one in the order on screen, a box drawn from empty space (the
lasso) takes every tile or row it touches, and Ctrl + A takes the whole level
(during a name search, every hit: see „Where a found file lies“ above).
Ctrl + click on a folder selects it and does not open it. A folder carries the
same mark as a file: the check on its tile, the checkbox on its row; while
picking, a press on a folder toggles it, as a press on a file does. „Alle
auswählen“ takes the level's folders with its files. The selection holds typed
keys (`document:<id>`, `folder:<id>`, `lib/selection-key.ts`), and every item
on screen that can be picked carries `data-select-key`
(`hooks/use-selection-gestures.tsx`). A reader who may only read picks too, to
take the selection out as a ZIP: the bar and the menu then offer the ZIP and
„Auswahl aufheben“, never „Verschieben“ or „Löschen“ (`mayChange` in
`useSelectionGroup`). A selection ends once its move run moved something; a
run that moved nothing leaves it picked to try again.

- **One move, one run.** „Verschieben“ in the bar, the selection's right-click
  menu, or a drag of a selected item onto a folder or crumb starts one server
  run (`POST /api/documents/move-runs`, jobs `move_items` and
  `return_moved_items`, ADR-0121); the browser never loops. Each folder goes
  through the single folder move, with everything below it, and each file
  through the single document move. The picker offers no selected folder, nor
  anything below one, as the destination, and a drag refuses one while it
  hovers (`carriedFolderIds` on the drag source, `useFolderDropTarget`); the server refuses a folder into
  itself or its own subfolder all the same, and says so.
- **Name conflicts are asked, as on a single move.** A file whose name the
  target already holds waits in the run's `conflicts`; the browser asks once
  for all of them in the conflict dialog (replace as a new Fassung, keep both,
  skip) and sends the answers (`…/{runId}/resolve`). A folder whose name the
  target holds stays where it was, and a toast says so.
- **One toast, one undo.** The toast counts what moved („3 Objekte nach
  „Baustelle“ verschoben.“) and its „Rückgängig“ moves every item back where
  it came from (`…/{runId}/undo`); a file that replaced another as its new
  Fassung stays. What could not move is counted in a second toast with its
  reason.

### Copying files and folders

An architect copies a plan to rework it, or a whole folder to start the next
phase from it, as in Finder or Explorer. A folder is copied with its whole
subtree: every subfolder is created again and every file in it is copied
through the same per-file path as a single file.

- **Where.** A file's ⋯ and right-click menu offer „Duplizieren“ (a copy in
  the same folder) and „Kopieren nach …“, which opens the folder picker
  (`FolderPickerSheet`) on the same shelf, the file's own folder included; a
  reader who may only read a folder can still copy a file out of it, never
  duplicate it there (`action-entries.ts`, `onCopy` on
  `DocumentActionsMenu`). A folder's ⋯ and right-click menu offer the same two
  (`folderActionEntries`, `onCopy` on `FolderObjectMenu`); its picker leaves
  out the folder and everything below it, and a folder the reader may only
  read still offers „Kopieren nach …“. A selection of files and folders offers
  „Kopieren nach …“ in its right-click menu and its bar (on a phone in the
  bar's ⋯), its picker leaving out the selected folders' subtrees. Holding Alt
  (Option) while dropping a dragged file, folder or selection on a folder, a
  crumb or the level copies instead of moving, with the „+“ cursor
  (`dropHowOf` in `use-document-drag.ts`, `effectAllowed` `copyMove`). Ctrl/⌘+C
  then Ctrl/⌘+V copies too (above).
- **Into another shelf.** „Kopieren nach …“ (a file's, a folder's and a
  selection's) opens `CopyPickerSheet` (`components/copy-picker-sheet.tsx`):
  the folder list with one select above it, „Dieses Projekt“ (on the
  Bürobibliothek and Meine Ablage their own name) and the other shelves the
  reader may file in, from `GET /api/documents/copy-targets`: their other
  projects with document write, the Bürobibliothek with
  `org:office_shelf:manage`, and Meine Ablage. Picking another shelf loads its
  folders from that shelf's own folder list (`useShelfFolders` in
  `hooks/use-copy-shelves.ts`), read-only folders greyed out, and „Neuer
  Ordner“ creates there through the same list. So a standard detail goes from
  the Bürobibliothek into a project, last project's plans into the new one, a
  file from Meine Ablage into a project. Reading a shelf is enough to copy out
  of it: a reader who may not write the shelf they are on still gets „Kopieren
  nach …“ (never „Duplizieren“), with only the other shelves in the select
  (`CopyHereContext`, `mayCopyHere`). The toast names the place („3 Dateien
  nach „Kita / Pläne“ kopiert.“), „Öffnen“ goes to that folder
  (`copyPlaceHref` in `lib/copy-shelf.ts`) and „Rückgängig“ deletes the copies
  from that shelf. A licensed standard never leaves the Bürobibliothek
  (`licensed`), and nothing is copied into its standards folder. Moving to
  another shelf is not offered.
- **What a copy is.** A new document on the target shelf with its own id and
  its own stored file: the job reads the original's bytes from object storage
  and stores them again through the target shelf's upload (`uploadToShelf`, on the
  Archiv `uploadOfficeShelfDocument`), so the copy is read by the ingest
  pipeline and can be searched, and its own delete removes only its own file.
  The copy gets the current content only: its revision history (Fassungen),
  its annotations and its review state stay with the original. The audit log
  records it as an upload. A copied folder is a new folder with the original's
  name, without the original's own access settings: it takes those of the
  folder it lands in (`createCopiedFolder` in
  `bff/projects/document-copy-runs/folders.ts`).
- **Names.** A copy into another folder keeps the name; a copy into its own
  folder is named „<Name> (Kopie)“ (in English „<name> (copy)“), numbered as
  the shelf numbers a clashing name („Plan (Kopie) 2.pdf“). A name the target
  folder already holds is asked in the conflict dialog, as on a move: replace
  (the copy becomes a new Fassung of the file holding the name), keep both
  (under the free name), or skip. A folder copied into its own parent is named
  „<Name> (Kopie)“ and numbered when taken („Pläne (Kopie) 2“); a folder name
  the target already holds is asked the same way, offering keep both or skip
  only, never replace. A clash with a folder the reader cannot see is never
  asked: the copy takes the next free name.
- **Who may.** As an upload into the target folder: the shelf's write up
  front (into another shelf: the read of the source shelf and the write of the
  target shelf and folder), then per file the read of the original (`getAccessibleDocument`) and
  the folder's write, a read-only folder refusing, an IFC model refused in a
  restricted folder, a file held in screening refused, and a licensed norm
  never copied by an agent. Only files the reader may see are copied
  (`documentVisibleTo`). A folder is never copied into itself or below itself
  (`into_itself`); a subfolder the reader may not read is left out with its
  contents and counted, never named („1 Unterordner wurde ausgelassen …“,
  `unreadable`). A run holds at most 1,000 folders and files, counted after
  the folders are opened up; a larger selection copies nothing and the run
  says so (`too_many`).
- **One run, one toast, one undo.** Every copy, one file or many, is a server
  run (`POST /api/documents/copy-runs`, jobs `copy_items` and
  `remove_copied_items`, table `document_copy_runs`); the browser only polls
  it (`hooks/use-copy-run.ts`). One toast counts the copies („3 Dateien nach
  „Pläne“ kopiert.“, with folders „5 Ordner und Dateien …“) and its
  „Rückgängig“ (also Ctrl/⌘+Z) deletes them again (`…/{runId}/undo`): the
  files first, then the copied folders, deepest first; a copy that became a
  new Fassung of another file stays, and so does a copied folder someone has
  since put something in. What was not copied is counted in a second toast
  with its reason.

### Many files out as one ZIP

An architect hands plans to a contractor as one archive: „Als ZIP herunterladen“
sits in every folder's ⋯ and right-click menu (`folderActionEntries`, read-only
folders and read-only shelves included) and in a selection's right-click menu and its bar
(`useSelectionGroup`, `SelectionBar`; on a phone the bar holds it in a ⋯
overflow). It works the same on the project's Dateien, the Archiv and Meine
Ablage: `useZipDownload` in `hooks/use-zip-download.ts` names the shelf, and
`FileWorkspace` hands it to the folder menus through `ZipDownloadContext`.

- **The file service packs, the browser saves.** The archive is one streamed
  answer of `POST /api/documents/zip/download` (`bff/documents/zip-archive/`),
  packed by the file service, never a loop of downloads in the browser and no
  background job. `lib/zip-download.ts` first asks `POST /api/documents/zip`
  what the archive would hold, so a refusal is a toast, then posts a form into a
  hidden frame: the browser saves the file and shows its own progress. A toast
  names the archive and how many files it holds; if the answer is no archive
  after all, the frame loads it and a second toast says so.
- **What the reader may see, as it sits on the shelf.** Only the documents
  `documentVisibleTo` lets this reader see, active, not quarantined, outside the
  folders hidden from them. A folder keeps its subfolders, empty ones too; a
  selection keeps the folders below the deepest one its files share, and a
  folder picked into the selection comes in whole, as a folder of the archive
  (`folderIds` beside `documentIds`). Files carry
  their display names, and a clash in one folder is numbered as the shelf numbers
  one („Plan 2.pdf“).
- **Refuse, never half-take.** Past 1 000 files or 1 GB the request is refused
  with a sentence that says the limit, before anything is packed. Nothing is
  stored: the archive exists only as the stream the browser saves.

### An Outlook archive is uploaded like any file

Where the `mail-import` flag is on and the reader may write at the project root,
a `.pst` or `.ost` picked with Hochladen or dropped on Dateien (or anywhere in
the project, handed over) becomes a mail import, not a stored file. The split
sits at the same single entry point as the ZIP: `handleUpload` in
`hooks/use-shelf-upload.ts` hands every archive of a pick or drop to
`FileShelf.takeMailArchives` (`lib/mail-archive.ts`) and uploads the rest as
usual. Only the project shelf sets it (`project-file-workspace.tsx`), which opens
the import dialog with the archive started, or resumed when it is a send of the
person's that broke off (same name and size). A second archive in the same
gesture is named, not sent: one archive at a time. The pickers add `.pst,.ost`
to their accept list and say so in the Hochladen menu; the drop overlay counts
`application/vnd.ms-outlook` as welcome (`acceptMailArchives`). There is no
button of its own. While an import sends, files or waits to be resumed, a line
above the files names it and reopens the dialog (`mail-import-line.tsx`).
Without the flag an archive is an ordinary upload, refused as a type the workspace
does not read.

### Drag and drop, start to end

**Date:** 2026-10-17 · **Surfaces:** project Files workspace, org Bürobibliothek, chat composer

Two drags share one surface: desktop files (`Files` in `dataTransfer.types`)
and a document or folder moved inside the page (our MIME types,
`use-document-drag.ts`). `isExternalFileDrag` tells them apart, and every
handler asks it first. What holds at each stage:

| Stage | Rule | Where |
|---|---|---|
| Start | A document or folder lifts only where the reader may write (ADR-0088): moving it out of a read-only level is a write the server refuses. While a name search is in force a hit lifts when its own folder may be written, and the found folders are where it can go (`liftableHit`); never over the semantic results. The drag records what it carries and where from (`internalDragSource`) | `file-browser-pane.tsx` (`liftable`), `documentDragProps`, `folderDragProps` |
| A selection | A drag that starts on a file or a folder of a selection of two or more carries every selected item (`SELECTION_DRAG_TYPE`, the selection keys; `DOCUMENT_IDS_DRAG_TYPE` still lists the files), shows „3 Objekte“ („3 Dateien“ when only files are picked) as its drag image, and a drop on a folder, a crumb or the level moves them together as one server run (`useSelectionMoveRun`, one toast) and ends the selection. A single selected folder dragged alone is still the single folder move. Right-clicking a selected file or folder opens the selection's menu (move, „Als ZIP herunterladen“, „{n} Objekte löschen…“, clear) instead of its own. „Löschen“ beside „Verschieben“ in the selection bar (a glyph alone on a phone) asks once, in one dialog that says how many items go to the Papierkorb, a folder with everything in it, and until when they can be restored (on Meine Ablage too, which has a Papierkorb of its own since 2026-12-02). When a selected folder is read-only for the reader, the dialog names how many and that they stay where they are. The files and folders leave the listing at once; a server run (`POST /api/documents/bin-runs` with `documentIds` and `folderIds`, job `bin_documents`) bins each folder through the single folder delete and each file through the single document bin, and the browser only polls it. One toast counts them and offers „Rückgängig“ for all (`POST /api/documents/bin-runs/{runId}/restore`); what the reader may not delete comes back to the listing and a second toast counts it | `selection-group.tsx` (`useSelectionGroup`), `selection-delete.tsx`, `use-document-bin-run.ts`, `use-selection-move-run.ts`, `useDocumentDragProps`, `useFolderDragProps`, `draggedItems`, `DocumentSelectionMenuContext` |
| Out of the browser | A single file carries a `DownloadURL` (`type:name:/api/documents/{id}/download?redirect=1`), so Chromium-based browsers save it where it is dropped, on the desktop or into a mail; the route checks and records the download as the „Herunterladen“ press does and answers `302` to the presigned URL. A selection carries no `DownloadURL` | `downloadUrlOf`, `documentDragProps` |
| While in the air | The live shelf holds its re-reads (`isInternalDragActive`, a file drag over the workspace, and while a delete or move run of a selection works, so binned or moved items do not flicker back): a re-read re-renders the card under the pointer and the browser cancels the drag | `use-file-workspace-changes.ts` (`holdWhile`) |
| Over a target | A folder tile, row, „Alle Dateien“, the back control and every ancestor crumb take desktop files as well as moves; the overlay names the folder the files will land in (`FileDropAim`) | `useFolderDropTarget`, `CrumbDropTarget` |
| Held over a folder | After `SPRING_OPEN_MS` the folder opens, as in Finder, so a document, a folder or a desktop file can be carried down into a folder that is not on screen, or up through a crumb. Not for a folder over its own subtree | `useFolderDropTarget` (`onSpringOpen`) |
| Over the level's background | The level on screen takes a document or folder that is not already in it (`onlyFromElsewhere`): where a held drag opened a folder, the release lands there. On its own level a release between two tiles is still no move | `use-file-workspace-drop.ts` (`levelDrop`) |
| Refused | A zone that is there but cannot take files says why (`refusal`): the overlay turns red with the reason, the cursor says „no drop", the drop is not delivered. A read-only folder or crumb refuses a moved document or folder the same way, with a red ring, instead of letting the drop fall through. A zone that is off (`disabled`) touches no event, so the drop falls through | `useFileDragDrop`, `FileDropOverlay`, `useFolderDropTarget` (`refusal`) |
| Nobody took it | The window guard gives a file drag „no drop" and stops the browser opening the file; it leaves every in-page drag alone, so text still drops into a field | `useWindowDragGuard` |
| Drop | The files are read synchronously from the event (`readDrop`): folders through the entries API, loose items an entry cannot describe (an Outlook attachment), and a root file the entries API cannot open from the plain list. NAS and VCS metadata directories (`@eaDir`, `.git`, `#recycle`, …) are skipped; what could not be read, and a bound reached, are said | `lib/dropped-entries.ts` |
| After the drop | The drop goes to the folder it was aimed at, read once into `base` so walking elsewhere while the plan dialog is open changes nothing. A drop while another is being planned, shown or uploaded, or before the folders are loaded, is queued and goes next; the reader is told | `useShelfUpload` |
| The plan says what will be skipped | Before anything is confirmed, the plan asks the uploader which files it will refuse (`refusalOf` on the shelf's upload, the same `uploadRefusal` predicate `validateFileUpload` applies: the accepted types with the image and IFC switches, an empty file, the file size limit, the IFC limit for a model). Those rows are „Wird übersprungen“, never „neu“: the dialog counts them apart („3 Dateien werden übersprungen“), names the types („Dateityp wird nicht angenommen: .dwg (2)“), the limits and the empty files („1 Datei ist leer (0 Byte): bitte erneut hochladen“), lists every path, and copies them. An empty file most likely comes from a folder upload on Windows whose path is too long to read, where the browser hands over 0 bytes; it used to be stored and fail later as `unreadable`. A ZIP's empty member is listed the same way, since its members join the plan as files. The server refuses an empty file too (`422 FILE_EMPTY`), for a drop of loose files and every other door. They are not probed, not sent, and a folder that would hold only them is not created by the ensure request, since the planned folders come from the admitted files alone. A drop of loose files that needs no decision still goes straight to the upload, which says what it skipped. When every file it was handed is empty, it says so once, in the „Upload-Problem“ banner above the list and not again as a toast (`setError(…, { toast: false })`, read by `file-workspace.tsx`); every other upload problem still shows in both. Which types are accepted is unchanged | `lib/folder-upload-plan.ts` (`refusalOf`, `admittedFiles`), `validation.ts` (`uploadRefusal`), `folder-upload-dialog/refused-section.tsx` |
| A ZIP inside a dropped folder | Unpacks under that folder, beside the files it came with | `lib/expand-zip.ts` (`folderOf`) |
| The report | The success toast counts what the server took (`uploadFiles` resolves with it), not what the plan selected | `useShelfUpload.applyFolderPlan` |
| A move is answered | Optimistic, and the toast offers it back („Rückgängig", the same move the other way, with no undo of its own). A refusal is said by its reason, read from the answer's status and `details` and never its English (`lib/move-refusal.ts`): only readable (403), a namesake where a folder would land (`folder-name-taken`, which a rename and a create now say too, instead of a 500), an IFC model bound for a restricted folder, a folder deleted meanwhile. Live re-reads wait while a folder move is on the wire, as they do for documents | `useDocumentMoves`, `useFolderTree`, `lib/documents/folder-route-handlers.ts` |
| End, however it ends | A drop elsewhere, Escape, a release outside the window: `useDragEnd` hears it on the window in the capture phase, which no zone can stop, and clears every overlay and highlight | `hooks/use-drag-end.ts` |

**Preview:** `/dev/projects/demo/files/drag` is the real workspace over an
in-memory project with a read-only folder and two folders named „Statik";
every move and upload it is asked for lands in `window.__dndLog`, and its
server refuses as the real one does (403, the taken name).

### A big shelf: what loads when

**Date:** 2026-10-12 · **Surfaces:** project Files workspace, org Bürobibliothek

*Superseded for the default view by the next section (ADR-0102): the drain
described here is now the fallback, turned on only for what the server cannot
answer. The rendering points below hold for both.*

Search, filters, folder counts, the brief and the upload plan all read the
listing in the browser, so the workspace still holds every row (up to the
ceiling of 20 pages of 500, with the visible notice past it). What changed is
the cost of getting there and of drawing it:

- **The first page is drawn when it arrives.** `useFileListing` commits each
  page as `fetchListingPages` hands it over (`onPage`) instead of after the last
  one: the skeleton stands only until the first 500 rows are in, and later pages
  are appended behind them. The Files page reads the first page on the server
  and passes its `nextCursor` down (`initialNextCursor`); the workspace
  continues from that cursor (`from`) rather than reading the seeded page again.
- **A reload of the listing on screen does not flash.** A listing the pane does
  not hold yet (first read, a filter flip, a retry) streams in behind a
  skeleton. A reload of the same listing (an upload landed, a folder was
  deleted) keeps every row in place and swaps the answer in whole when it is
  complete. The two asks of one upload (`isUploading` turning false, then
  `onComplete`) are both quiet and coalesce into one drain (`reloadQuietly`).
  The folder tree's re-read after a rename or move no longer brings the
  skeleton back either: only `isFirstLoad` does.
- **`complete` gates conclusions about absence.** `?compare=` waits for the
  whole listing before deciding the older Fassung is not there; `?doc=` already
  waited for its row.
- **A card asks for its thumbnail once it has been on screen** (`useSeenOnce`
  in `FileCard`), not on mount. Before, opening a folder of two thousand
  documents sent two thousand thumbnail requests.
- **Each row's menu is built on the first ask.** `DocumentObjectMenu` starts as
  the tile, the right-click host and a plain ⋯ button. The first right-click,
  long-press, press or Enter/Space/ArrowDown on the ⋯, or F2/Delete on the
  focused row or card, builds the entries, mounts
  the rename and confirm dialogs and the dropdown (opened by that same press),
  and the row stays live. The move targets are labelled and sorted once per
  tree in the workspace (`sortedFolderDestinations`), not once per row.
- **Unchanged rows do not re-render.** Grid cells (`FileTile` in `file-browser-tile.tsx`), cards and list
  rows (`FileListRowItem`) are memoised and handed stable callbacks; the
  type-ahead filter over the corpus runs on a deferred query, so the field
  answers every keystroke.
- **Off-screen tiles are not laid out or painted** (`content-visibility: auto`
  on `GridTileShell`). List rows are table rows, which CSS containment does not
  apply to, so the detail view does not get this until it is virtualised.

### A folder level, page by page

**Date:** 2026-10-12 · **Surfaces:** project Files workspace, org Bürobibliothek · **ADR:** [0102](../adr/0102-file-workspaces-load-a-folder-level-by-pages.md)

A Bürobibliothek with more than 2 000 documents in its root still downloaded and
hydrated all of them before the root could be drawn. The workspace now reads
the folder level the reader stands on from the server, a page at a time, and
never drains the shelf for the default view.

- **One level, its first hundred.** `useLevelListing` (`hooks/use-level-listing.ts`)
  asks the shelf's listing route for `folderId=<id>|root&sort=&dir=&limit=100`
  and draws the page. The end of the grid or list carries a `LoadMore` sentinel
  (`components/ui/load-more.tsx`, an `IntersectionObserver` with a 600 px
  margin through `useInView`): reaching it reads the next page from the level
  cursor, one at a time, and a button is always there for a keyboard, an engine
  without the observer, and after a failed page (never retried on its own).
- **A new folder starts over; a new order or search does not flash.** Walking
  into another folder drops the rows and shows the skeleton. Changing the
  order, the status filter or the search keeps the rows on screen until the new
  answer replaces them. Each first-page read aborts the one before it and is
  stamped, so an answer for a level the reader has left is dropped.
- **Order, search and status are the server's.** The sort menu's `added`,
  `name` and `size` are request parameters (`name` is the shown name,
  case-folded by Postgres). The search field narrows the loaded rows at every
  keystroke and asks the server 250 ms after the last one, across the whole
  shelf (`q`, without a folder) or, kept to the open folder, across it and its
  subfolders (`folderId=&subtree=true`); it matches file names and renames the
  way the browser does: `_`, `-`, `.` and spaces read as one space and ä ö ü ß as
  ae oe ue ss, so „Floor Plan GF“ finds `Floor_Plan_GF_Index_C.pdf`
  (`nameContains` and `nameKey`, the same key `POST /api/search` matches names
  by). The
  empty result says so and points to Enter for the semantic search over the
  content. The status filter is `state=` (read-state families). „Von {productName}“
  and „auch archivierte“ were already server filters.
- **The folder tiles, the header count and the brief come from the shelf
  summary** (`useShelfSummary`, `GET {list}/summary`): one aggregate per
  folder, folded up the tree in the browser (`talliesFromSummary`,
  `buildFolderBriefFromSummary`), read again after an upload, a move, a delete
  or a re-read. The brief's headline, legend, „Hier sind Sie gefragt“ (with
  „Alle erneut lesen“ over the failed ids the summary names) and „Wo es hakt“
  are the summary's. „Worum es hier geht“ needs what the backend put on each
  document, so a summary-built brief shows the section folded with a „Laden“
  button instead of claiming the agent recognised nothing; pressing it, or opening
  one of the brief's slices, turns the drain on and the brief is built from the
  whole shelf as before.
- **What still drains the shelf**: a kind, tag, assignment or „Freigabe
  ausstehend“ filter, the status order, and the brief's content facts and
  slices. These read facts Postgres does not hold in the documents table. The
  drain is the unchanged `useFileListing`, `enabled` only for them, with its
  page ceiling and notice.
- **Older Fassungen are hidden per loaded page.** Which document replaces which
  is a link in the backend's index, so an older Fassung whose newer one is on a
  later page shows until that page loads, and the summary counts it.
- **A link to a document no page holds is read by id.** `?doc=` and
  `?compare=` name documents that may be in another folder or far down a long
  one; `useLinkedDocuments` reads each missing id from `GET /api/documents/{id}`
  and pins the row beside the level, so the preview and the comparison open
  without draining. A `403`/`404` settles it as absent. The Archiv's
  `?model=` resolves its file by name the same way.
- **The first paint is the level the URL names.** The Files page reads the
  first page of `?folder=` (or the root) in the default order on the server and
  hands it down with its cursor (`initialFiles`, `initialNextCursor`,
  `initialFolderId`); the workspace uses it once, while the reader is still on
  that level, and reads the next page from its cursor.
- **Uploads, moves and deletes.** An upload settling reloads the level quietly
  (as many rows as are on screen, up to 500, swapped in whole) and the summary.
  A move or delete patches the loaded rows at once and re-reads the summary, so
  the tiles' counts follow.
- **Changes made elsewhere arrive live.** The workspace joins its shelf's live
  channel (`shelf:project-<id>` or `shelf:office_shelf`, ADR-0110) through
  `useShelfLive`. The server says `shelf.changed` after every write to the
  shelf: a new or replaced document (a person's, a mail import, one the agent
  filed), a rename, a delete, a move, a folder made, renamed, moved, binned,
  restored or given new access, an upload released from screening, and an
  ingestion that finished, failed or was quarantined. The hint carries no data;
  the workspace re-reads the level, the summary and, when `folders` is set, the
  folder tree, quietly, through the coalesced `reloadQuietly`, and not while the
  tab's own moves are on the wire. A burst of hints is one re-read, 400 ms plus up
  to 600 ms of jitter later (`useLiveHints`, shared by every hint channel). When the channel
  comes up (first, after a dropped connection, after a phone wakes) everything
  is read once more, so a hint missed while offline is not lost.
  `lib/documents/shelf-live.spec.ts` fails a module that writes `documents` or
  `project_folders` without announcing it, unless it is listed with the module
  that does.
- **Waiting for background work listens to the same channel.** A surface that
  waits for work on a shelf does not ask on a fast clock; it opens the shelf's
  channel while something is in flight (`useShelfLive` with `enabled`), reads
  its own route again on the hint, and keeps a poll once a minute because a
  hint can be lost (a dropped stream, a pod without Dragonfly). The route stays
  the only source of what is shown and the only place access is decided: the
  hint names nothing, and reaches exactly the people who may read the shelf
  (`project:view`, which is also the gate of each route below).

  | Waiting for | The server says `shelf.changed` when | The surface |
  |---|---|---|
  | An upload's read (project or office shelf) | a read settles: `reconcileDocumentStatuses`, reached at once by the ingest worker's settle push | `useUploadOrchestrator` → `UploadOrchestrator.askNow()`: the job's status and the watched rows are read at once |
  | A filing suggestion | the filing job proposed or withdrew one (`reviewUploadFiling`) | `useFilingSuggestions` |
  | A project's IFC model | its extraction is ready (`runBimExtractJob`) or failed (`markDocumentIngestFailed`) | `useProjectBimModels` |
  | A mail import | a slice filed its mails, and the import ended (`lib/mail-import/job.ts`) | `useMailImports`, while the project's Dateien is open |

  Four waits still run on a clock, each for a reason. A chat's attachments
  (`pollSessionDocuments`, 5 s) are on no shelf, so no channel carries their
  settle. One document's model (`useDocumentBimModel`, 4 s) knows its document
  and not its shelf. The Projekterfassung (`useIntake`, 5 s while reading) and
  the E-Mail-Eingang's count (`useInboundMailWaiting`, once a minute) change
  with the project, not the shelf: the server already says so to the agent
  door (`publishProjectChanged`), and no browser channel carries that yet. One
  `project:<id>` hint channel fed by `publishProjectChanged` would serve both;
  it is a new channel, so a new authorization decision (`realtime/registry.ts`).
- **Folder reads cross safely.** Only the newest read of the folder tree
  commits, and a re-read that fails keeps the tree on screen; before, an older
  answer landing last took a just-made folder off the screen, and one failed
  request emptied the whole tree.

Still open: a virtualised grid and list, and the kind/tag filters and the
brief's content facts on the server once the backend's tags are mirrored into
Postgres.

### The Papierkorb of every shelf

**Date:** 2026-12-02 · **Surfaces:** project Dateien, the Bürobibliothek, Meine Ablage

Meine Ablage erased a deleted file at once and re-filed what a deleted folder held
into its parent, so the one shelf only its owner sees was the one where a slip of
the hand could not be taken back. It now has the bin every other shelf has, and
every bin restores and empties many entries at once.

- **Meine Ablage's bin.** A file or a folder deleted there goes to its own
  Papierkorb with a restore-until date (the same `FOLDER_PURGE_GRACE_DAYS`), the
  toast offers „Rückgängig“ (`undoAction`), a selection's delete is undone as on
  the other shelves, and the bin glyph opens the window (`?bin=1`) over
  `GET /api/personal-shelf/bin`. Only the owner reads it: the folders and documents
  were owner-only already (migration 0263), and the entry in `deletion_queue`
  carries `owner_user_id` under the same clause (migration 0283). A file the
  content check holds back is still deleted for good. The copy names the shelf:
  „Die Datei kommt in den Papierkorb von Meine Ablage …“.
- **Several at once.** Each restorable row has a checkbox; the toolbar over the
  list selects all, says how many are picked and restores them with one press.
  „Papierkorb leeren“, shown to whoever may delete for good there and only while
  something can be, asks first in a dialog that names the count
  („3 Einträge werden endgültig gelöscht …“). Both are one server run
  (`POST /api/documents/bin-entry-runs`, the BFF jobs `restore_bin_entries` and
  `purge_bin_entries`), each entry through the single restore or purge, so a legal
  hold, a missing right and a taken folder name are counted in a second toast and
  the entry stays; the browser only polls the run.

| Part | Where |
|---|---|
| Selection toolbar, the empty-bin confirm | `folder-bin-toolbar.tsx` |
| The run, its toasts | `use-bin-entry-runs.ts`, `lib/projects/bin-entry-runs/` |
| The personal shelf's bin policy | `binPolicyOf` in `lib/projects/bin-shelf.ts` |

## Parts to reuse

A new review surface in Dateien composes what the existing ones use: the
`SuggestionPanel` family (`components/ui/suggestion-panel.tsx`), `FolderPickerSheet`
and `QuarantineFindings` (`features/documents/components/`), the decision and
status atoms in `upload-decision-atoms.tsx` and `ingestion-atoms.tsx`, and
`ItemList` (`components/ui/item.tsx`). A sub-place of Dateien is a route under
`/files/` (`open-points`, `bin`), with its entry in `files-header-controls.tsx`.
