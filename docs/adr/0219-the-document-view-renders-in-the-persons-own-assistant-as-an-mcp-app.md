---
status: proposed
date: 2026-12-11
decision-makers: product owner, Grid engineering
consulted: the host research and the code facts of 2026-12-11 (More Information)
informed: everyone working in this repo
---

# The document view renders in the person's own assistant as an MCP App, with pdf.js in the frame and the file read through the door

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
measuring, and with text in a PDF annotated and asked about (ADR-0220). ADR-0142
built the path: MCP Apps (`io.modelcontextprotocol/ui`, stable 2026-01-26,
SDK `@modelcontextprotocol/ext-apps` 2.0.3), one `ui://workspace/...` resource,
app-only tools that run catalog operations as the person. It named the read
cards as the next slice. This record is the document view.

What is true today (code facts, origin/develop 3978002814):

- The view renders with pdf.js 6.5.438 in the browser: a base canvas, a detail
  canvas for the visible part, a text layer, then the plan's marks, rooms and
  change marks as overlays (`pdf-page-canvas.tsx`). It loads its worker, cmaps
  and standard fonts by URL from `/pdfjs/` and the file from
  `/api/documents/{id}/file`.
- Its state hook reaches 1,686 files by static import, among them the chat
  store, WorkOS sign-in, the turn WebSocket, xstate, react-query, posthog-js and
  drizzle schema types. Four transport seams exist: `ProposalTransport`,
  `RoomTransport`, `createRealtimeConnection`, `AnnotationFetch`.
- The files service renders any part of a page (hayro, `Part` in shares), JPEG
  only, 16–4,000 px on the long side, no cache of what it rendered and no
  `Cache-Control`. Its `/words` route gives word centres without boxes.
- Every door call is recorded twice (a Langfuse batch and a PostHog
  `agent_operation_called`), unsampled, and counts against `mcp-request`:
  600 per 10 min, burst 30 per 5 s, per member.
- The view budget of ADR-0142 (2 MiB, `view-build.spec.ts`) was deleted with
  1e9bd60ccf on 2026-12-07; `proposal-card.html` is 2,090,209 B.

What the hosts do (host facts, retrieved 2026-12-11, each with its source):

- A tool call the view makes to its server is never put to the person in
  Claude (its docs) or VS Code (its source). ChatGPT, Cursor and Goose do not
  say. Microsoft 365 Copilot (Cowork) asks nothing but allows 60 such calls per
  minute per conversation and inlines at most 64 KiB of a result.
- No spec field names `worker-src` or `blob:`. VS Code and Goose build a CSP
  with neither, so a blob worker does not start there (vscode#331633).
- Claude moves a result over about 150,000 characters into its code sandbox
  when that sandbox is on, and the view never sees it. Whether that applies to
  a result the view itself asked for is not documented.
- The spec's own PDF example (`examples/pdf-server`) runs pdf.js in the frame,
  reads the file in 512 KB chunks through an app-only tool, draws a text layer,
  and tells the model the selection with `ui/update-model-context`.

Use today: in the 90 days to 2026-12-11, `customer_events` show one office's
one person on the outside door, through Claude, with 1,385 operation calls, 226
of them `document-*` or `annotation-*`. The decision is the owner's direction,
not a measured demand.

## Decision Drivers

* **One renderer.** A plan in Claude is the plan in ARCHOS: the same canvases,
  marks, rooms, letters and measuring rules. A second viewer drifts from the
  first within a release (ADR-0142's "one catalog", ADR-0065).
* **Every host that runs tools.** No CORS, no per-host origin list, no store
  review of a network policy that one host can refuse.
* **The route stays the gate** (ADR-0122, ADR-0055). A press in the frame is
  one more client of the catalog operations, never a second write path.
* **The person's hand stays the person's.** The model must not draw, measure
  or annotate in the person's name through the view's buttons.
* **No tenant data in a template**, and no link that works for whoever holds it.
* **Within every host's caps**: Cowork's 60 calls a minute and 64 KiB, our own
  burst of 30 per 5 s, a frame that may have no worker.

## Considered Options

1. **pdf.js in the frame, the file read through an app-only tool in byte
   ranges, the CSP left empty** (chosen).
2. **Server-rendered tiles over app-only tools** (hayro's `Part`). Rejected
   because one pan across an A0 plan at reading zoom needs dozens of tiles, and
   each tile is a call: over Cowork's 60 a minute and our burst of 30 per 5 s,
   one Langfuse batch and one PostHog event per tile, rendered anew each time
   (no tile cache exists). It is also a second renderer, whose overlays would be
   re-projected from tile space, and it has no text to select (the `/words`
   route has no boxes). The premises: the per-call caps and costs above, and the
   absence of a tile cache.
3. **pdf.js in the frame, the PDF fetched from our origin under
   `connectDomains`.** Rejected because it needs CORS for each host's sandbox
   origin (`*.claudemcpcontent.com`, `*.web-sandbox.oaiusercontent.com`, the
   others undocumented), Cowork's `validDomains` gate, OpenAI's review of the
   declared policy against the UI, and a URL that opens the file for whoever
   holds it (`document-preview-get` is link-bearing and withheld from shared
   conversations for that reason). The premise: chunks that fit every host's
   cap on a result the view asked for. If a host that matters caps those below
   about 48 KiB, this option comes back for that host.
4. **Ship the spec's pdf-server, or a fork of it.** Rejected because it is a
   second viewer without Fassungen, rooms, measuring or letters, and it writes
   annotations into the PDF (`/Annot` through pdf-lib), where ours live in the
   database with their people, status, replies and Fassung.
5. **Do nothing: the model links to ARCHOS.** Rejected because the person
   leaves the conversation the question came from. It stays the answer for a
   host that renders no MCP Apps.

## Decision Outcome

Chosen option 1, because it is the one renderer, needs nothing from a host but
tool calls, and keeps the frame connecting nowhere.

### The pieces

* **The core and the shell.** The document view splits into a core and the
  app's shell. The core is the page (pdf.js canvases and text layer), its
  overlays (Anmerkungen, rooms, change marks, letters, the measuring tape), the
  Fassung switch and the selection. Its every read and write goes through one
  `DocumentViewTransport` (file bytes, assets, annotations, rooms, measure,
  snap, calibrations, revisions, compare). The app's shell adds what only the
  app has: the chat beside the plan, the document room and presence, the
  conversation handoff, the review. The app gives the core an HTTP transport;
  the frame gives it one over `App.callServerTool`. The existing seams
  (`AnnotationFetch`, `RoomTransport`) become parts of that transport.
* **The resource.** `ui://workspace/document-view`, one self-contained HTML
  document built by `scripts/build-mcp-app-views.ts` like the proposal card,
  the same bytes for every office. It carries pdf.js and its worker module
  inline. The worker starts as a `blob:` worker where the host allows one, and
  pdf.js runs in the frame's own thread where it does not (VS Code, Goose):
  slower on a large plan, never broken. cmaps and standard fonts are not
  inlined: pdf.js asks for them through its factories, and the frame reads
  them through an app-only tool, once per font.
* **The entry.** One operation the model sees, `document-show`
  (`{documentId, versionId?, page?, places?, focus?}`), linked to the view by
  `_meta.ui.resourceUri`. `places` are the outside agent's letters (`A`–`Z`,
  a page, a box or a point, at most 12), drawn as the letters of ADR-0218: the
  host's model answers in its own chat and shows on the plan where. Its result
  is a short text for the model (the document, the Fassung shown, the page
  count, the open Anmerkungen, the letters drawn) and the view's opening state
  as `structuredContent`, held under 48 KiB so Cowork's 64 KiB inline cap
  never cuts it. The first page of Anmerkungen is in it; the rest are read.
* **Reads** call the operations the model also sees, as the proposal card reads
  `proposal-get`: `annotation-list`, `document-revision-list` and `-compare`,
  `document-rooms-list`.
* **The file.** An app-only tool `document-view-file-read`
  (`{documentId, versionId, offset, length}`) answers a byte range of that
  Fassung's file, read with a ranged GET from object storage, in
  `structuredContent` with a one-line text that tells a model nothing it could
  use. pdf.js reads through `PDFDataRangeTransport` with `disableAutoFetch`
  and `disableStream`, so it asks only for the ranges a page needs. The first
  range is 512 KiB; a result that comes back empty, cut or moved makes the
  frame halve the range down to 48 KiB and keep that size for the host
  (`hostInfo.name`) in the frame's storage where it has one. The host table
  the QA run measures (Confirmation) sets each host's first size in code.
* **Writes and measuring** go through app-only tools, each naming the one
  catalog operation it runs through `executeOperation`, as ADR-0142's buttons
  do: `document-view-annotation-create`, `-update`, `-reply`, `-set-aside`,
  `document-view-measure`, `document-view-snap`, `document-view-rooms-keep`.
  They are listed with `_meta.ui.visibility: ["app"]`, run as the person under
  the operation's own `authz`, entitlement (`drawing-measure`) and schema, and
  carry `decisionSource: app`, or `app-unverified` from a client that did not
  declare MCP Apps. `inputOf` learns to pass a query, which today it drops.
* **Selection tells the model.** A settled selection (a text range, a region,
  points, an Anmerkung, a measured value) goes to the host by
  `ui/update-model-context`, 400 ms after it stops moving: `structuredContent`
  with the document, Fassung, page, the kind and its place (and the quote, the
  value with its interval), plus one paragraph of text, plus a JPEG of the
  selected part (long side at most 1,024 px) where the host accepts images.
  The person then asks in the host's own composer. Where the host takes
  `ui/message`, the selection bar's „Fragen“ sends the person's typed question
  as their message.
* **Display.** Inline the frame shows the page with its marks and letters, and
  takes taps and horizontal pans; Claude's mobile apps give vertical pans to the
  conversation. Drawing, selecting text, measuring and annotating ask for
  `fullscreen` on the person's first press of a tool, where the host offers it.
  Where it does not (VS Code's documented behaviour), everything runs inline at
  the height the host allows.
* **Live state.** No realtime channel reaches the frame. It re-reads
  Anmerkungen after each of its own writes, when it becomes visible again, and
  every 60 s while visible. There is no presence and no colleague's cursor.
* **Limits and recording.** The file and asset reads count against a rule of
  their own, `mcp-app-read` (2,400 per 10 min, burst 120 per 10 s, per member),
  so opening a plan cannot use up the person's `mcp-request` budget. They are
  recorded in PostHog as every call is, and not in Langfuse: they are no model
  call, check or agent step. `document-show`, the writes and the measuring keep
  their Langfuse trace.
* **Who is offered it.** Exactly the clients ADR-0142 offers views to
  (`offersAppViews`), behind the office's flag `document-view-app`, off until
  the host matrix passes. A client offered no views gets no `document-show`;
  its model keeps `document-look` and the rest.

### Consequences

* Good, because a person sees the plan they asked about inside the
  conversation, points at a room, a dimension or a sentence, and the model reads
  what they pointed at.
* Good, because the frame draws with the code the app draws with, so a fix to
  the plan reaches both, and the core's transport is a seam the app gains too.
* Good, because the frame loads nothing and connects nowhere: every byte comes
  through the host's tool call, under the person's session and the route's gate.
* Bad, because the core has to be cut out of a view that reaches 1,686 files.
  That is the largest part of the work, and it touches the view ADR-0218 just
  built.
* Bad, because the document is about 4 MB (pdf.js and its worker alone
  1.87 MB), read once per connection, twice the proposal card.
* Bad, because a large plan loads slower than in ARCHOS: range by range through
  the host, and in hosts without a worker on the frame's own thread.
* Bad, because no host documents its cap on a result the view asked for; the
  range size is found per host, not known.
* Bad, because the host decides the frame: Claude's iOS app does not deliver
  results to views today (ext-apps#734), Cursor exposes app-only tools to its
  model (a confirmed bug) and its Agents Window draws no views, ChatGPT may drop
  a context update (an open report). None of that is ours to fix.
* Bad, because `decisionSource: app` is the host's word, as in ADR-0142.
  Where a host leaks app-only tools to its model (Cursor), the model can
  annotate as the person; it already can through `annotation-create`, which it
  sees anyway.

### Confirmation

* `document-view.e2e.spec.tsx` with the SDK's `App`, `AppBridge` and an MCP
  `Client` against the real door: `document-show` opens the view; the file
  comes in ranges; a press makes an Anmerkung as the person; a measurement
  returns its interval; a selection reaches the host as a context update; the
  letters given to `document-show` are drawn. Run under a host CSP without
  `worker-src` it still renders (the in-thread path).
* `view-build.spec.ts` gets its budget back, per view: the proposal card under
  2.25 MiB, the document view under 4.5 MiB; and the built document loads
  nothing and carries no origin or secret, as before.
* A dependency-cruiser rule: `ui/features/mcp-apps/**` and the core reach no
  chat store, no `ui/adapters/auth`, no realtime connection, no `bff/db`, no
  posthog-js.
* `exposure.config.spec.ts`: each `document-view-*` tool is app-only, names one
  operation on the office door, and is refused by `call-operation`.
* `mcp-apps.spec.ts`: `document-show` links to the view in both modes, its
  `structuredContent` stays under 48 KiB with 500 Anmerkungen on the document,
  and a client without MCP Apps is offered neither the view nor `document-show`.
* The host matrix, run by hand before the flag goes on for anyone: Claude web,
  Desktop, iOS and Android; ChatGPT web and mobile; VS Code; Cursor; Goose;
  Cowork. Per host: renders, first range size that holds, a 20 MB plan's first
  page time, selection and its context update, fullscreen, a measurement, an
  Anmerkung. The result is a table in `docs/architecture/agent-surface.md` and
  the range sizes in code. Nothing enforces the table after that; review is the
  only gate.

## More Information

* The host facts this rests on, read 2026-12-11:
  [Claude, a view's own tool calls](https://claude.com/docs/connectors/building/mcp-apps/app-tools#approval-before-an-app-tool-runs),
  [Claude, large results](https://claude.com/docs/connectors/building/mcp-apps/troubleshooting#app-doesnt-render-when-tool-results-are-large),
  [Claude, mobile gestures](https://claude.com/docs/connectors/building/mcp-apps/design-guidelines#scrolling-and-gestures),
  [Cowork's caps](https://learn.microsoft.com/microsoft-365/copilot/cowork/mcp-apps-support),
  [VS Code's view call path](https://github.com/microsoft/vscode/blob/96f7e29c30f66d751d3a808e433ca73b16460f76/src/vs/workbench/contrib/mcp/browser/mcpToolCallUI.ts#L122-L141),
  [vscode#331633](https://github.com/microsoft/vscode/issues/331633) (blob workers),
  [ext-apps#734](https://github.com/modelcontextprotocol/ext-apps/issues/734) (Claude iOS),
  [Cursor's app-only leak](https://forum.cursor.com/t/mcp-apps-tools-with-meta-ui-visibility-app-still-exposed-to-the-agent/177395),
  [the pdf-server's range tool](https://github.com/modelcontextprotocol/ext-apps/blob/ceb8dba531b4b381f9167b850ee30c221c806e8f/examples/pdf-server/server.ts#L1394-L1419).
  The full host matrix moves into `docs/architecture/agent-surface.md` with the
  QA run.
* Code facts: `pdf-page-canvas.tsx`, `pdfjs-runtime.ts`,
  `apps/files/service/src/api/pages.rs`, `bff/agent-api/mcp-apps.ts`
  (`inputOf`, `runAppTool`), `bff/limits/rules.js` (`mcp-request`),
  `bff/agent-api/telemetry.ts` (`recordOperationCalled`).
* The docs still claim the deleted 2 MiB check (`agent-surface.md:866-867`,
  ADR-0142); they are corrected with the check's return.
* Text in a PDF, its anchor and asking about it: ADR-0220.
* Spec: `specification/2026-01-26/apps.mdx` and `specification/draft/apps.mdx`
  in `modelcontextprotocol/ext-apps` at ceb8dba; the reference viewer
  `examples/pdf-server`.
