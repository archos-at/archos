---
status: proposed
date: 2026-12-11
decision-makers: product owner, Grid engineering
consulted: the host research, the code facts and a hostile review (GRILL-1), all of 2026-12-11
informed: everyone working in this repo
---

# The document view renders in the person's own assistant as an MCP App, drawn from server pictures under the app's own overlays

## Context and Problem Statement

An architect who works in Claude, ChatGPT, VS Code, Cursor, Goose or
Microsoft 365 Copilot reaches ARCHOS through the MCP door (ADR-0122). There a
document arrives as text: `document-look` describes a page, `document-file-get`
hands over bytes the model cannot draw, and `document-measure` answers numbers
about points nobody saw. Nobody can point at a room, a dimension or a sentence
and ask about it. Inside ARCHOS the same document is the One Document View of
ADR-0218: the plan with its Fassungen, Anmerkungen, rooms, measuring and an
answer's letters on the page.

The owner asked for that view in every host, with annotations, selection and
measuring, and with text in a PDF annotated and asked about (ADR-0220).
ADR-0142 built the path: MCP Apps (`io.modelcontextprotocol/ui`, stable
2026-01-26, SDK `@modelcontextprotocol/ext-apps` 2.0.3), one
`ui://workspace/...` resource, app-only tools that run catalog operations as the
person. It named the read cards as the next slice. This record is the document
view.

What is true today (origin/develop 3978002814):

- **ARCHOS draws a page with pdf.js 6.5.438 in the browser.** It has a base
  canvas, a detail canvas for the visible part, a text layer, and the plan's
  marks, rooms and change marks as overlays in page shares
  (`pdf-page-canvas.tsx`). pdf.js 6 decodes JBIG2, CCITT fax and JPEG 2000
  images through wasm loaded from `wasmUrl`, which the app never sets.
- **The files service renders any part of a page on the server** (hayro 0.9,
  with its own CCITT, JBIG2 and JPEG 2000 decoders), as a JPEG between 16 and
  4,000 px on the long side. It keeps no cache of what it rendered. Its
  `/words` route computes a box for every word but answers only the centre.
- **The overlays are leaves.**
  - `pdf-document-view.tsx` reaches 63 files, `page-marks.tsx` 57.
  - The 1,686 to 1,833 files the view reaches come through its state hook and
    its shell: the chat store, WorkOS sign-in, realtime, posthog-js and drizzle
    types.
- **A door call is recorded twice**, as a Langfuse batch and a PostHog
  `agent_operation_called`.
  - A file read also runs `recordDocumentAccess`, which emits a PostHog
    `document_downloaded` and writes a download-log row for folders that record
    access.
  - Every call counts against `mcp-request` (600 per 10 min, burst 30 per 5 s,
    per member), enforced per HTTP request before the tool is known.
- **`annotation-list` has no paging**, and an Anmerkung's view has about 45
  fields.
- **Every door `annotation-create` is stored as the person's**
  (`authorKind: 'person'`), whoever called it.

What the hosts do (read 2026-12-11; links under More Information):

- A tool call the view makes to its server is never put to the person in Claude
  or VS Code; ChatGPT, Cursor and Goose do not say. Cowork allows 60 such calls
  per minute and caps a result it pushes to the view at 64 KiB; it asks for bulk
  data to be pulled through the view's own calls.
- ChatGPT shows `structuredContent` to the model and keeps it in the
  transcript; `_meta` reaches only the view. Claude stores tool results in the
  transcript.
- No spec field allows a `blob:` worker or `wasm-unsafe-eval`. VS Code and Goose
  start no blob worker.
- Hosts that say they render views sometimes draw nothing. Claude's iOS app
  delivers no result to a view (ext-apps#734), Cursor's Agents Window draws no
  views, and Cursor shows app-only tools to its model.

Use today: in the 90 days to 2026-12-11, `customer_events` show one office's one
person on the outside door, through Claude, with 1,385 operation calls, 226 of
them `document-*` or `annotation-*`. The decision follows the owner's
direction, not measured demand, and carries a success test and a removal date.

## Decision Drivers

* **The file stays home.** The person sees pictures of the pages they look at;
  the PDF itself never passes through an assistant vendor's backend or into a
  model's context. A licensed copy is not shown at all.
* **One look and one set of rules.** Marks, rooms, change marks, letters and
  the measuring tape are the app's own components, so a plan in Claude reads
  like the plan in ARCHOS.
* **Every host that runs tools**, with no CORS, no per-host origin list and no
  store review of a network policy.
* **The route stays the gate** (ADR-0122, ADR-0055). A press in the frame is
  one more client of the catalog operations.
* **The model cannot press the view's buttons** on a host that follows the
  spec.
* **Measure the hosts before building on them.** Nothing documents what a host
  does with a result the view asked for.

## Considered Options

1. **Server pictures, one per settled view, under the app's overlays, with a
   text layer from the files service's word boxes** (chosen).
2. **pdf.js in the frame, the file read through an app-only tool in byte
   ranges.** Rejected, on three premises:
   - The whole file passes through the vendor's backend, and on ChatGPT through
     `structuredContent` into the model's context.
   - The spec's CSP allows neither a blob worker nor `wasm-unsafe-eval`
     (ext-apps#566, #605). pdf.js would need a loader of our own, and scans
     (JBIG2, CCITT, JPEG 2000) would not decode at all.
   - A 20 MB single-sheet plan needs about 40 calls of 512 KiB before it first
     paints.

   It comes back for text-heavy documents if the word layer proves poor in QA.
3. **pdf.js fetching the PDF from our origin under `connectDomains`.** Rejected
   because it needs CORS for each host's sandbox origin, Cowork's
   `validDomains`, OpenAI's review of the policy, and a URL that opens the file
   for whoever holds it. It also keeps option 2's worker and wasm problems.
4. **Signed picture URLs that an `<img>` loads under `resourceDomains`.**
   Rejected for now because each URL shows a page to whoever holds it while it
   lives, and a model can repeat a URL it sees. The premise: `_meta` reaches the
   view intact on the hosts that matter. If the measurement shows it does not on
   such a host, this option comes back for that host, with URLs that live two
   minutes and show one part of one page.
5. **The spec's pdf-server, or a fork.** Rejected because it is a second viewer
   without Fassungen, rooms, measuring or letters, and it writes annotations
   into the file (`/Annot`), where ours live in the database.
6. **Do nothing: the model links to ARCHOS.** Rejected as the answer, kept as
   the fallback wherever the view does not appear.

## Decision Outcome

Chosen option 1, because it keeps the file home, draws scans the browser
cannot decode in a frame, needs nothing from a host but tool calls, and reuses
the app's overlays without touching ADR-0218's view.

### Measure first

Before any of this is built, a spike puts one app-only echo tool on dev behind
the flag. The spike runs on Claude (web, Desktop, iOS, Android), ChatGPT (web,
mobile), VS Code, Cursor, Goose and Cowork, and measures:

- whether `_meta` of a result the view asked for reaches the view intact, at
  64 KiB, 256 KiB, 512 KiB and 1 MiB;
- whether those bytes reach the model's context or its transcript (ask the
  model what the last tool returned);
- whether `ui/update-model-context` reaches the next turn;
- the view's time to `initialized` with a 2 MB document;
- the time to the first picture of a real 20 MB A0 plan.

The table goes into this record before it is accepted.

**Thresholds.** A host passes when:
- a 512 KiB `_meta` result arrives intact;
- none of it reaches the model;
- the first picture paints within 3 s at p75.

A host that fails gets `document-show`'s text and link, not the view.

### The pieces

* **Pixels.** One app-only tool, `document-view-picture`
  (`{documentId, versionId, page, part?, longSide}`), runs a catalog operation
  over the files service's `/picture`. The JPEG goes in `_meta`, never in
  `content` or `structuredContent`.
  - The frame first asks for the whole page at the frame's size, then, once a
    pan or zoom has settled for 250 ms, for the visible part at the screen's
    resolution: one call per settled view, never one per tile.
  - Each call has a 20 s timeout and one retry, and shows the last picture
    until the new one lands.
  - The operation carries the file route's guards:
    - `findDocumentVersion` and `mayReceiveVersionBytes` for a `versionId`, so
      a version of another document, project or office is refused;
    - `refuseLicensedFileForAgent`, so a licensed copy shows no page in the
      frame, only a sentence and a link to open it in ARCHOS.
* **Text.**
  - `/words` answers the word boxes it already computes, in page shares.
  - The frame draws them as transparent, positioned text over the picture, so
    the browser selects it like any text.
  - Where a page has no text (a scan without OCR), only the shapes are offered.
* **The overlays.** The frame composes the app's leaves under its own small
  state owner: the page marks, rooms, change marks, letters and measuring tape.
  - ADR-0218's state hook and shell stay as they are.
  - A `DocumentViewTransport` covers only what those leaves fetch:
    Anmerkungen, rooms, measure, snap, calibrations and revisions. The app's
    HTTP clients implement it as they are, and the frame implements it over
    `App.callServerTool`.
* **The entry.** One operation the model sees, `document-show`
  (`{documentId, versionId?, page?, places?, focus?}`), linked to
  `ui://workspace/document-view`.
  - **Its text never claims the view appeared.** It names what was opened (the
    document, the Fassung, the page count, the open Anmerkungen) and carries the
    ARCHOS link that opens the same document after sign-in.
  - **Its `structuredContent`** is the compact opening state: the document, its
    Fassungen and the shown page's marks, at most 200 of them in their compact
    form, with a cursor for the rest. It stays under 40 KiB, below Cowork's
    64 KiB push.
  - **`places`** are the outside agent's letters: A–Z, a page, a box or a
    point, at most 12. They are drawn in a neutral ink with the host's name,
    never in ARCHOS's look, and offer no „Als Anmerkung“.
  - **A model or text document** (IFC, txt, md) is not shown. Its text says so
    and names the operation that reads it.
* **Reads.**
  - `annotation-list` gains `page`, `view=marks` (id, place, kind, status,
    number, ink, a title cut to 80 characters, the reply count), `changedSince`,
    `limit` and a cursor.
  - The frame reads one Anmerkung in full only when it is opened.
  - Fassungen and their changes come from `document-revision-list` and
    `-compare`, rooms from `document-rooms-list`.
* **Writes and measuring.**
  - They go through app-only tools, each naming the one catalog operation it
    runs through `executeOperation`, as ADR-0142's buttons do:
    `document-view-annotation-create`, `-update`, `-reply`, `-set-aside`,
    `document-view-measure`, `document-view-snap`, `document-view-rooms-keep`.
  - They run as the person, under the operation's own `authz`, entitlement
    (`drawing-measure`) and schema, with `decisionSource: app`, or
    `app-unverified` from a client that did not declare MCP Apps.
  - `inputOf` learns to pass a query.
  - On an older Fassung, measuring and keeping rooms are off, and the frame
    says why: both work only on the current one.
* **Selection tells the model only what the person points at.**
  - A settled selection (a quote, a region, points, an Anmerkung, a measured
    value with its interval) goes to the host by `ui/update-model-context` as
    text and `structuredContent`: the document, Fassung, page and place. When
    the selection clears, an update says nothing is selected.
  - No picture leaves on a selection. „Fragen“, where the host takes
    `ui/message`, sends the person's question with the quote and the place in
    the message itself, since ChatGPT can drop a context update. It sends the
    page picture of the selected part without overlays, where the host accepts
    images.
* **Display.**
  - Inline, the frame shows the page with its marks and letters, and takes taps
    and horizontal pans.
  - Drawing, selecting text, measuring and annotating ask for `fullscreen` on
    the person's first press of a tool, where the host offers it; elsewhere
    everything runs inline.
  - The language is `hostContext.locale` (German for `de-*`, English
    otherwise).
  - Every tool and letter is a button the keyboard reaches. Selecting text by
    keyboard is not in this slice.
* **When the view never comes.** A frame that receives no tool result within
  10 s shows the ARCHOS link (`ui/open-link`). A host that draws no frame still
  has the link in `document-show`'s text.
* **Live state.** No realtime channel reaches the frame. It reads marks
  `changedSince` its last read after each of its writes, when it becomes
  visible, and every 60 s while visible. There is no presence.
* **Recording.**
  - `document-show` writes one PostHog `document_view_opened` (host, document
    kind) and one access record per person, Fassung and opening. Opening is
    viewing, not downloading.
  - Picture and word reads write no `agent_operation_called`, no
    `document_downloaded` and no Langfuse trace. They count in an OpenTelemetry
    counter and histogram by host: they are no model call, check or agent step.
  - The writes and the measuring keep their Langfuse trace, and
    `docs/observability/langfuse.md` says which door calls carry none.
* **Limits.** Pictures follow the person's pace, one per settled view, so they
  stay under `mcp-request`. If the measurement shows a normal session reaching
  its burst, a rule of its own follows, read from the JSON-RPC body.
* **Who is offered it.** The clients ADR-0142 offers views to
  (`offersAppViews`), behind the office flag `document-view-app`, which stays
  off until the host table passes.
* **Success and removal.** If fewer than three customer offices open the view
  from an outside assistant in the 60 days after the flag goes on for all
  offices, the view, its tools and the flag are removed by 2027-04-30.

### What this record does not decide

Every door write is stored as the person's today, whoever called. Whether an
outside model's write should be stored as made through that agent is its own
record, since it changes every door write, not this view's. Until then the
driver above is no stronger than ADR-0142's: on a host that follows the spec,
the model cannot press the view's buttons.

### Consequences

* Good, because a person sees the plan they asked about inside the
  conversation, points at a room, a dimension or a sentence, and the model reads
  what they pointed at.
* Good, because the PDF never leaves ARCHOS. Only pictures of the parts looked
  at do, and none reach a model unless the person asks with one.
* Good, because scans the browser cannot decode in a frame are drawn by the
  server, and the frame is about the size of the proposal card, not 4 MB.
* Good, because the app's overlays are shared without cutting ADR-0218's view,
  and the transport is a seam the app gains too.
* Bad, because every settled zoom waits for a server render, about a second
  where ARCHOS repaints at once, and the server renders what the browser used
  to.
* Bad, because the text layer is built from word boxes, not the PDF's own text
  runs. Selection across columns and of ligatures will be rougher than in
  ARCHOS.
* Bad, because the host decides the frame and its bugs: Claude iOS, Cursor's
  Agents Window, ChatGPT's dropped context updates. A host can fail the
  measurement and get only the link.
* Bad, because the file service carries render load it did not carry, with no
  picture cache yet.

### Confirmation

* **The measurement table, with its thresholds**, written into this record
  before `accepted`. Until then the flag stays off; review is the gate.
* **`document-view.e2e.spec.tsx`**, with the SDK's `App`, `AppBridge` and an MCP
  `Client` against the real door:
  - `document-show` opens the view, and the picture arrives in `_meta` and in no
    model-visible field;
  - a settled zoom asks for one part;
  - a press makes an Anmerkung as the person, and a measurement returns its
    interval;
  - a selection reaches the host as a context update, and clearing it says so;
  - the letters given to `document-show` are drawn in the neutral ink.
* **`mcp-apps.spec.ts`**:
  - `document-show` links to the view in both modes;
  - its `structuredContent` stays under 40 KiB with 500 Anmerkungen on the page;
  - a client without MCP Apps gets neither the view nor `document-show`.
* **`document-view-picture.spec.ts`**: a `versionId` of another document,
  another project and another office is refused, a licensed copy is refused,
  and no read writes `document_downloaded`.
* **`view-build.spec.ts` gets its budget back, per view**: the proposal card
  under 2.25 MiB, the document view under 2.5 MiB.
* **A dependency-cruiser rule**: `ui/features/mcp-apps/**` and the leaves it
  composes reach no chat store, no `ui/adapters/auth`, no realtime connection,
  no `bff/db` and no posthog-js.
* **`exposure.config.spec.ts`**: each `document-view-*` tool is app-only, names
  one operation on the office door, and is refused by `call-operation`.
* **The success test** is a PostHog insight on `document_view_opened` by
  office, pinned to the team dashboard; the removal date is in the flag's
  description in WorkOS. Review is the only gate on keeping the date.

## More Information

* The host facts this rests on, read 2026-12-11:
  [Claude, a view's own tool calls](https://claude.com/docs/connectors/building/mcp-apps/app-tools#approval-before-an-app-tool-runs),
  [Claude, large results](https://claude.com/docs/connectors/building/mcp-apps/troubleshooting#app-doesnt-render-when-tool-results-are-large),
  [Claude, mobile gestures](https://claude.com/docs/connectors/building/mcp-apps/design-guidelines#scrolling-and-gestures),
  [OpenAI, what the model sees of a result](https://developers.openai.com/plugins/reference#tool-results),
  [Cowork's caps](https://learn.microsoft.com/microsoft-365/copilot/cowork/mcp-apps-support),
  [VS Code's view call path](https://github.com/microsoft/vscode/blob/96f7e29c30f66d751d3a808e433ca73b16460f76/src/vs/workbench/contrib/mcp/browser/mcpToolCallUI.ts#L122-L141),
  [vscode#331633](https://github.com/microsoft/vscode/issues/331633) (blob workers),
  [ext-apps#605](https://github.com/modelcontextprotocol/ext-apps/issues/605) (wasm),
  [ext-apps#734](https://github.com/modelcontextprotocol/ext-apps/issues/734) (Claude iOS),
  [Cursor's app-only leak](https://forum.cursor.com/t/mcp-apps-tools-with-meta-ui-visibility-app-still-exposed-to-the-agent/177395),
  [ChatGPT's dropped context updates](https://community.openai.com/t/mcp-app-context-updates-not-received-in-chatgpt/1374881).
  The host table moves into `docs/architecture/agent-surface.md` with the
  measurement.
* Code: `pdf-page-canvas.tsx`, `pdfjs-runtime.ts`,
  `apps/files/service/src/api/pages.rs`, `apps/files/reader/src/lib.rs`
  (`words`), `bff/agent-api/mcp-apps.ts` (`inputOf`, `runAppTool`),
  `bff/documents/version-content.ts`, `bff/agent-api/door-guard.ts`,
  `bff/download-log/service.ts`, `bff/limits/rules.js`,
  `bff/annotations/service.ts:141`.
* Found while deciding this: the app's pdf.js has no `wasmUrl`, so JBIG2, CCITT
  and JPEG 2000 images most likely do not decode in ARCHOS today. That is fixed
  on its own branch (`fix/pdfjs-wasm-decoders`), to be confirmed with real scans.
* The docs still claim the 2 MiB view check that 1e9bd60ccf deleted
  (`agent-surface.md:866-867`, ADR-0142); they are corrected with its return.
* Text in a PDF, its anchor and asking about it: ADR-0220.
