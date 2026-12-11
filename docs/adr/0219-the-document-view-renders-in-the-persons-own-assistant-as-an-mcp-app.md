---
status: proposed
date: 2026-12-11
decision-makers: product owner (Matthias)
consulted: Grid engineering; the host research of 2026-12-11; two independent reviews, 2026-12-11
informed: everyone working in this repo
---

# The document view renders in the person's own assistant as an MCP App; amends ADR-0142

Amends [ADR-0142](0142-piloti-cards-render-in-the-persons-own-assistant-as-mcp-apps.md):
its 2 MiB bundle trigger (0142:330-333) becomes a budget per view. How tile
calls are recorded amends it too, in
[ADR-0222](0222-looking-at-a-document-through-an-outside-assistant-is-a-recorded-opening.md).

## Context and Problem Statement

An architect who works in Claude, ChatGPT, VS Code, Cursor, Goose or Microsoft
365 Copilot reaches ARCHOS through the MCP door (ADR-0122), where a document
arrives as text. Nobody can point at a room, a dimension or a sentence and ask
about it. Inside ARCHOS the same document is the One Document View of
[ADR-0218](0218-a-document-opens-as-the-plan-with-nothing-beside-it-and-the-agent-adds-nothing-unasked.md).
The owner asked for that view in every host, with annotations, selection,
measuring and text anchors
([ADR-0220](0220-an-annotation-can-anchor-to-text-as-a-quote-with-its-line-boxes.md)).
ADR-0142 built the path: MCP Apps (SDK `@modelcontextprotocol/ext-apps` 2.0.3)
and app-only tools that run catalog operations as the person.

This record decides how the document view reaches those hosts. How a page is
drawn there is
[ADR-0221](0221-the-files-service-serves-a-page-as-cached-tiles-and-its-text-in-reading-order.md);
how looking is recorded is ADR-0222.

What is true today (develop 754f35bbf6):

- **Four overlays are leaves** that take props: `page-marks`, `plan-rooms`,
  `change-marks` and `measure-layer`. The letters, the Anmerkung cards and the
  hooks that feed the leaves are bound to the app (the table below).
- **An app-only tool answers in `structuredContent`** (`runAppTool`,
  `bff/agent-api/mcp-apps.ts:88-105`), and `inputOf` passes no query (`:83-86`).
- **`annotation-list` has no paging** (`annotations/service.ts:95`).
- **Every door `annotation-create` is stored as the person's**
  (`authorKind: 'person'`, `service.ts:141`), whoever called.
- **Calibrations are not offered to outside agents**
  (`exposure-presets.ts:51-53`, `exposure.config.ts:231-233`). A measurement on
  a page without a scale answers `noNumber` with `uncalibrated`
  (`bff/drawing-tape/wire.ts:99-120`).
- **The bundle check is gone.** 1e9bd60ccf deleted `view-build.spec.ts`'s 2 MiB
  check; ADR-0142 and `agent-surface.md:866-867` still describe it.

What the hosts do (read 2026-12-11; links under More Information):

- **ChatGPT** shows `structuredContent` and `content` to the model and keeps
  them in the transcript; `_meta` reaches only the view.
- **Claude Desktop** drops `structuredContent` from the result it pushes to a
  view (ext-apps#696), and in chat `_meta` too (#888).
- **Claude** writes a tool result over about 150,000 characters to its code
  sandbox, when the sandbox is on, instead of handing it to the view.
- **Cowork** pushes at most 64 KiB to a view, allows 60 calls from a view per
  minute and conversation, and asks for bulk data to be pulled.
- **Some hosts draw nothing.** Claude's iOS app delivers no notification to a
  view (ext-apps#734); Cursor's Agents Window draws no views, and Cursor shows
  app-only tools to its model.
- **No host tells a server** whether a call came from a view or from the model
  (ext-apps#738, #746).

Use today: in the 90 days to 2026-12-11, `customer_events` show one person of
one office on the outside door, through Claude: 1,385 calls, 226 of them
`document-*` or `annotation-*`. The decision follows the owner's direction, not
measured demand, so it carries a success test and a removal date.

## Decision Drivers

* **The file stays in ARCHOS.** The pictures of what the person looks at go to
  their chosen assistant's vendor; the file does not. A licensed copy is not
  shown.
* **One look and one set of rules.** The app's own leaves draw the overlays,
  and the rules they share are one set of functions.
* **Every host that runs tools**, with no CORS, no per-host origin list and no
  store review of a network policy.
* **The route stays the gate** (ADR-0122, ADR-0055). A press in the frame is
  one more client of the catalog operations.
* **The model cannot press the view's buttons** on a host that follows the
  spec.
* **Measure the files service, then the hosts, before building on them.**

## Considered Options

1. **An MCP App frame that composes the app's leaves over ADR-0221's tiles,
   opened by a `document-show` that returns ids only, and pulling everything
   else through its own calls** (chosen).
2. **`document-show` pushes the opening state in `structuredContent`.**
   Rejected because Claude Desktop drops it (ext-apps#696), ChatGPT puts it in
   the model's context, and Cowork drops a push over 64 KiB. Premise: those
   three host behaviours, read 2026-12-11.
3. **Signed picture URLs that an `<img>` loads under `resourceDomains`.**
   Rejected because a URL shows a page to whoever holds it, and a model can
   repeat it. Premise: `_meta` reaches the view intact on the hosts that matter;
   where it does not, this returns for that host, with two-minute URLs of one
   tile.
4. **pdf.js fetching the PDF from our origin under `connectDomains`.** Rejected
   because it needs CORS per host sandbox origin, Cowork's `validDomains`,
   OpenAI's review, and a URL that opens the file. Premise: the hosts' CSP and
   review rules, read 2026-12-11. pdf.js in the frame is ADR-0221's option 4.
5. **The spec's pdf-server, or a fork.** Rejected because it is a second viewer
   without Fassungen, rooms, measuring or letters, and it writes annotations into
   the file (`/Annot`), where ours live in the database.
6. **A viewer written for the frame alone.** Rejected because a second set of
   marks, rooms, change marks and measuring would drift from ARCHOS. Premise:
   the four leaves take props and reach none of the app's stores. The
   dependency-cruiser rule below proves it; a leaf that fails it is rewritten.
7. **Do nothing: the model links to ARCHOS.** Rejected as the answer, kept as
   the fallback on every host that fails the spike or has no tester.

## Decision Outcome

Chosen option 1, because it needs nothing from a host but tool calls, keeps
everything but ids out of the model's reach, works where the pushed result is
dropped, and draws the app's own overlays without touching ADR-0218's view.

### The spike

It runs only after ADR-0221's load gate passes: one app-only echo tool on dev,
behind the flag.

* **Per host, it records** which fields of the pushed result arrive
  (`structuredContent`, `_meta`, `content`) and whether the tool input does;
  which fields of the response to the view's own call arrive; whether any of them
  reaches the model; the largest `_meta` on the view's own call that arrives
  intact, at 64, 128, 256 and 384 KiB (ADR-0221's per-call budget); whether
  `ui/update-model-context` reaches the next turn; the host's `clientInfo.name`;
  and, on a 40-page report, the calls per page turn and the time to the first
  picture.
* **The oracle.** Each run puts a random marker string in `_meta` and another in
  `structuredContent`. The model is then asked to repeat anything unusual it saw,
  and the transcript is searched for both markers.
* **A run passes** when the ids reach the view through the pushed result or the
  tool input, the `_meta` of the view's own call arrives intact at the budget,
  and the `_meta` marker is nowhere in the transcript.
* **A host passes** only if each of 10 or more runs passes; not a percentile.
  Claude is run with its code sandbox on and off.
* **Hosts and testers.** Each host needs a named tester. Today that is the
  product owner, for Claude web, Claude Desktop and VS Code. ChatGPT developer
  mode, Microsoft 365 Copilot, Cursor, Goose, Cowork, and Claude iOS and Android
  have no tester yet. They stay link-only until someone runs them.
* **The table** goes into this record before it is accepted, and into
  `docs/architecture/agent-surface.md`.

### The entry

* **`document-show`** `{documentId, versionId?, page?, places?}` is the one
  operation the model sees for this, linked to `ui://workspace/document-view`.
  `places` are the outside agent's letters: A–Z, each a page and a box or a
  point, at most 12.
* **It returns ids only.** Its `structuredContent` is the document id, the
  Fassung id, the page and the places. Its text names what was opened, never
  claims the view appeared, and carries the ARCHOS link.
* **The frame pulls the rest.** It takes the ids from the pushed result or,
  where a host drops it, from the tool input, then calls `document-view-open`
  (ADR-0222). That works on Claude Desktop, keeps the marks out of ChatGPT's
  model, and pulls as Cowork asks.
* **Every app-only tool answers in `_meta`**, with one line of `content`, never
  in `structuredContent`. A host where `_meta` does not arrive on the response
  to a view's own call stays link-only.
* **The letters** are drawn in a neutral ink with the host's name, never in
  ARCHOS's look, and offer no „Als Anmerkung“. A model or text document (IFC,
  txt, md) is not shown; the text names the operation that reads it.
* **When the view never comes.** A frame that receives no ids within 10 s shows
  the ARCHOS link (`ui/open-link`). A host that draws no frame still has the link
  in the text.

### Reads and writes

* **Pictures and text**: ADR-0221's tiles and text layer, through
  `document-view-tiles`, inside a viewing (ADR-0222).
* **Marks**: `annotation-list` gains `page`, `view=marks` (id, place, kind,
  status, number, ink, a title cut to 80 characters, the reply count),
  `changedSince`, `limit` and a cursor, a change to the operation. The opening
  marks are at most 200 and under 40 KiB. An Anmerkung is read in full only when
  opened. `inputOf` learns to pass a query.
* **Fassungen, changes and rooms**: `document-revision-list`,
  `document-revision-compare`, `document-rooms-list`.
* **Writes and measuring** go through app-only tools, each naming the one
  catalog operation it runs through `executeOperation`, as ADR-0142's buttons do:
  `document-view-annotation-create`, `-update`, `-reply`, `-set-aside`,
  `document-view-measure`, `document-view-snap`, `document-view-rooms-keep`.
  They run as the person, under the operation's own `authz`, entitlement
  (`drawing-measure`) and schema, with `decisionSource: app`, or
  `app-unverified` from a client that did not declare MCP Apps.
* **On an older Fassung**, measuring and keeping rooms are off, and the frame
  says why: both work only on the current one.

### The overlays

The frame has its own small state owner. ADR-0218's state hook and shell stay as
they are.

| Piece | In the frame | Why |
|---|---|---|
| `page-marks`, `plan-rooms`, `change-marks`, `measure-layer` | reused | leaves that take props |
| `useSheetTape` | reused | takes its calls injected (`use-sheet-tape.ts:136-142`) |
| `plan-answer`'s letters | rewritten: a small letter leaf that takes props | imports the chat store (`plan-answer.tsx:4-5`) |
| `draft-card`, `thread-card` | rewritten: the frame's own Anmerkung card, from the shared pure pieces | reach the chat store through `use-canvas-ask` (`use-canvas-ask.ts:7`) |
| `use-plan-rooms`, `use-plan-changes` | rewritten | posthog-js and `DocumentReview` (`use-plan-rooms.ts:7,24`, `use-plan-changes.ts:4,7`) |
| `use-plan-marks` | rewritten | `next/navigation` (`use-plan-marks.ts:4`) |
| `use-annotation-list` | rewritten | the app's HTTP client (`use-annotation-list.ts:4`) |

* **One set of rules.** What both owners decide moves into pure functions in
  `ui/features/documents/lib/`, called by the app's hooks and the frame's: what
  carries to a Fassung and how a carried mark shows; when measuring is off (an
  older Fassung, a page without a scale); the state of a mark (open, done, set
  aside, a ghost).
* **A `DocumentViewTransport`** covers what the reused leaves and the frame's
  hooks fetch. The app's HTTP clients implement it as they are; the frame
  implements it over `App.callServerTool`.
* **A dependency-cruiser rule** keeps the frame's tree from the chat store,
  drizzle (`drizzle-orm`, `bff/db`), posthog-js, `next/navigation` and the
  realtime connection.

### Calibration

* **The frame shows no scale control.** Measuring uses the scale the plan
  already has in ARCHOS; the opening state carries each page's scale state.
  Without a scale, measuring is off on that page, and the frame says to set the
  scale in ARCHOS.
* **Calibrating stays in ARCHOS** until the door decides on calibrations
  (`exposure-presets.ts:51-53`).

### Selection tells the model only what the person points at

* **A settled selection** (a quote, a region, points, an Anmerkung, a measured
  value with its interval) goes to the host by `ui/update-model-context` as text
  and `structuredContent`: the document, Fassung, page and place. When the
  selection clears, an update says nothing is selected.
* **No picture leaves on a selection.** „Fragen“, where the host takes
  `ui/message`, sends the person's question with the quote and the place in the
  message itself, since ChatGPT can drop a context update. Where the host takes
  images, it adds a picture of the selected part, cut from the tiles, without
  overlays.

### Display

* **Inline**, the frame shows the page with its marks and letters, and takes
  taps and horizontal pans. Drawing, selecting text, measuring and annotating ask
  for `fullscreen` on the first press of a tool, where the host offers it.
* **Language** follows `hostContext.locale` (German for `de-*`). Every tool and
  letter is a button the keyboard reaches; selecting text by keyboard is not in
  this slice.
* **Screen readers.** Each tile `img` has an empty `alt`. The page has an
  accessible label (the document, page n of m), and ADR-0221's text layer, in
  reading order, is what a screen reader reads.
* **Phone memory.** The frame keeps at most 48 MB of decoded tiles and lets the
  least recently used go first.
* **Out of scope**: printing, and two Fassungen side by side; the frame links to
  ARCHOS for both.
* **Live state.** No realtime channel and no presence. The frame reads marks
  `changedSince` after its writes, when it becomes visible, and every 60 s while
  visible.

### Recording and who is offered it

* **`document-show`** writes a PostHog `document_view_opened` (host, document
  kind): the model asked for the view.
* **The first tile of a viewing** makes the server write a PostHog
  `document_view_seen` (host, document kind): one per viewing, the proof that a
  frame drew. The viewing, the access row and the tile calls' telemetry are
  ADR-0222's.
* **Offered to** the clients ADR-0142 offers views to (`offersAppViews`) whose
  `clientInfo.name` is a host that passed the spike, behind the office flag
  `document-view-app`, off until the table is in this record. The list is for
  quality, not safety: a client that names itself falsely gets what any MCP Apps
  client could ask for.

### Budgets

* **Per view.** `view-build.spec.ts` gets its check back, per view: the
  document view under 2.5 MiB, the proposal card under ADR-0142's 2 MiB.
* **This raises ADR-0142's trigger for this view.** That trigger weighed the
  proposal card against a card without the app's pieces. For the document view
  the leaves are the view, and a viewer without them is option 6. 2.5 MiB is a
  ceiling, not a measurement; the first build writes the real size here, and the
  docs that describe the deleted check are corrected with its return.

### Success and removal

* **The event** is `document_view_seen`; `document_view_opened` stays as the
  denominator.
* **The test**: at least three customer offices (`customer_events`, which leaves
  our own offices out) with a seen view in any 60 days before 2027-04-30.
* **Otherwise** the frame, its tools and the flag are removed by 2027-04-30, and
  the removal is not discussed again.
* **Owner**: the product owner (Matthias), who decided this record.
* **The dated check**: on 2027-04-01 the PostHog insight „Document view in
  outside assistants: offices with a seen view, 60 days“, on `customer_events`
  and pinned to the team dashboard, is read, and its result is written into this
  record that day.

### What this record does not decide

Whether an outside model's write is stored as made through that agent, not as
the person's, is its own record: it changes every door write. Until then the
driver above is ADR-0142's: on a host that follows the spec, the model cannot
press the view's buttons.

### Consequences

* Good, because a person sees the plan inside the conversation, points at a
  room, a dimension or a sentence, and the model reads what they pointed at.
* Good, because the file stays in ARCHOS. Only pictures of what the person
  looked at pass their assistant's vendor, and none reach a model unless the
  person asks with one.
* Good, because the model's result holds ids only, so a host that drops or
  shows the pushed result loses nothing and leaks nothing.
* Good, because the leaves and their rules are shared, and the transport is a
  seam the app gains too.
* Bad, because the frame has its own state owner and rewritten hooks: two
  places to keep in step with ADR-0218's view. The shared rules narrow that;
  they do not end it.
* Bad, because the first sharp view of a dense sheet waits for a server render
  (ADR-0221), where ARCHOS repaints at once.
* Bad, because the host decides the frame and its bugs, and a host without a
  tester gets only the link. Calibrating, printing and comparing Fassungen side
  by side still need ARCHOS.

### Confirmation

* **The spike's table**, written into this record before `accepted`. Until then
  the flag stays off.
* **`document-view.e2e.spec.tsx`**, with the SDK's `App`, `AppBridge` and an MCP
  `Client` against the real door:
  - `document-show`'s `structuredContent` holds ids only, under 1 KiB;
  - the frame opens a viewing and draws tiles from `_meta`, and no tile byte is
    in a model-visible field;
  - a settled zoom makes one call;
  - a press makes an Anmerkung as the person, and a measurement returns its
    interval;
  - a page without a scale shows measuring off with its sentence;
  - a selection reaches the host as a context update, and clearing it says so;
  - the letters are drawn in the neutral ink.
* **`mcp-apps.spec.ts`**: `document-show` links to the view in both modes; a
  client without MCP Apps gets neither; a client whose name is not a passing host
  gets the text and the link.
* **`view-build.spec.ts`**: the document view under 2.5 MiB, the proposal card
  under 2 MiB.
* **The dependency-cruiser rule** on `ui/features/mcp-apps/**`, and specs of the
  pure rule functions both owners call.
* **`exposure.config.spec.ts`**: each `document-view-*` tool is app-only, names
  one operation on the office door, and is refused by `call-operation`.
* **The success insight and its dated check**; review is the only gate on the
  date.

## More Information

* The host facts this rests on, read 2026-12-11:
  [Claude, a view's own tool calls](https://claude.com/docs/connectors/building/mcp-apps/app-tools#approval-before-an-app-tool-runs),
  [Claude, large results](https://claude.com/docs/connectors/building/mcp-apps/troubleshooting#app-doesnt-render-when-tool-results-are-large),
  [Claude, mobile gestures](https://claude.com/docs/connectors/building/mcp-apps/design-guidelines#scrolling-and-gestures),
  [OpenAI, what the model sees of a result](https://developers.openai.com/plugins/reference#tool-results),
  [Cowork's caps](https://learn.microsoft.com/microsoft-365/copilot/cowork/mcp-apps-support),
  [VS Code's view call path](https://github.com/microsoft/vscode/blob/96f7e29c30f66d751d3a808e433ca73b16460f76/src/vs/workbench/contrib/mcp/browser/mcpToolCallUI.ts#L122-L141),
  [ext-apps#696](https://github.com/modelcontextprotocol/ext-apps/issues/696) and
  [#888](https://github.com/modelcontextprotocol/ext-apps/issues/888) (Claude Desktop's push),
  [ext-apps#734](https://github.com/modelcontextprotocol/ext-apps/issues/734) (Claude iOS),
  [ext-apps#738](https://github.com/modelcontextprotocol/ext-apps/issues/738) and
  [#746](https://github.com/modelcontextprotocol/ext-apps/issues/746) (a view's call or the model's),
  [Cursor's app-only leak](https://forum.cursor.com/t/mcp-apps-tools-with-meta-ui-visibility-app-still-exposed-to-the-agent/177395),
  [ChatGPT's dropped context updates](https://community.openai.com/t/mcp-app-context-updates-not-received-in-chatgpt/1374881).
* The tiles, the text layer and the per-call budget: ADR-0221. The viewing and
  what looking records: ADR-0222. Text anchors: ADR-0220.
