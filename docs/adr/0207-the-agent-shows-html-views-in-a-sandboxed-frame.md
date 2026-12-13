---
status: proposed
date: 2026-12-02
decision-makers: product owner (Matthias)
consulted: Grid engineering
informed: everyone who touches cards, drafts or the document pane
---

# The agent shows HTML views in a sandboxed frame

## Context and Problem Statement

A table, a chart or a side-by-side comparison is often the best answer, and a Markdown table or a
`mermaid` fence cannot carry it: no sorting, no sliders, no real chart. A card (ADR-0065) is a trusted,
declarative catalog; each new shape costs a catalog entry. HTML written by the model is open-ended
and runs code nobody reviewed. Until now an HTML draft was served as `text/plain` and shown as source.

## Decision Drivers

* The agent needs a freeform surface for the answers the catalog has no card for.
* HTML an office did not write (an upload, a mail attachment) is already in the document pane as
  a download; people expect to see it rendered.
* Nothing the model or a stranger wrote may read the session, call our API or send a byte out.
* No wire change: the answer and the card event stay as they are.

## Considered Options

* Extend the A2UI catalog for every new shape. Rejected: each chart type is a release, and the premise
  that the catalog can keep up with what architects ask for does not hold.
* Render HTML in the page (sanitised). Rejected: a sanitiser is a deny list over a language that grows,
  and scripts are the point of a view.
* **One sandboxed frame, three ways in.**

## Decision Outcome

Chosen option: one primitive, `HtmlView`, an iframe with a locked policy, shown on three surfaces.

| Surface | Source | Trust |
|---|---|---|
| The agent's `show_view` tool | writes `/drafts/<slug>.html` and presents it; the `document_draft` card carries `view: true` and is the bare view where the reply places its `[[card:N]]` marker (after the answer when unplaced), no file chrome (fullscreen and source with download on hover) | `agent`: inline scripts and styles |
| An HTML draft in the working directory | the same view route | `agent` |
| An uploaded or mailed `.html` in the document pane | `GET /api/documents/[id]/view` | `foreign`: only the bootstrap script, which carries a per-response nonce |
| A ```` ```html ```` fence in an answer | `srcdoc`, shown as the view; the source sits behind a small corner button, and a placeholder stands in while the fence streams | `agent`; only inside agent-authored Markdown (`AgentAuthoredMarkdown`), never in a document or a colleague's message |

Trust follows authorship. The fence is a preview only where the agent wrote the text.

How it is held (`apps/workspace/bff/html-views/`):

* **Two layers.** The response carries a `Content-Security-Policy` with `sandbox allow-scripts` (plus
  `allow-forms` for `agent`), and the iframe carries the same `sandbox` without `allow-same-origin`. The
  frame gets an opaque origin: no cookies, no storage, no access to the app.
* **No network.** `connect-src 'none'`, `frame-src 'none'`, `form-action 'none'`, `base-uri 'none'`,
  the bootstrap removes `RTCPeerConnection` before author script runs (Chromium does not know a `webrtc` CSP directive). Images and media are `data:` or `blob:`, fonts too, except that an `agent` view's `font-src` adds `'self'` for the app's own faces (below). Nothing loads from another host, CDNs
  included: a CDN request carries the reader's address to a processor the data-flow register
  (ADR-0161) does not name.
* **Libraries from our host.** An `agent` view's `script-src` adds `'self'`, so it can load the pinned
  set in `bff/html-views/view-libraries.json` (Chart.js, d3, three.js with OrbitControls, and Lucide, the workspace's icon set, which the base sheet
  sizes inline as `svg.lucide`; the view guide asks for these icons and no emoji) from
  `/view-libs/<package>@<version>/`. `scripts/copy-view-libs.mjs` stages them on install, dev and build
  and fails when a version differs from the installed package; the view guide (`view_guide.md`) names the same
  paths, and `test_show_view.py` fails when they drift. A sandboxed frame has an opaque origin, so a
  module import is a CORS request without cookies: the files are served with
  `Access-Control-Allow-Origin: *`, immutable caching, outside the auth proxy (`proxy.ts` matcher) and
  without the page CSP. Chromium resolves `'self'` in both a served view and a `srcdoc` fence to the app's
  origin. A `foreign` view still runs only its nonce.
* **The app's faces.** The catalogue's `fonts` (General Sans, the app's body face, and Geist Mono) are staged
  at `/view-libs/fonts/<sha256 prefix>/<file>`; the copy script fails when a file no longer hashes to its
  entry, so the immutable cache never serves an old face. An `agent` view's base sheet declares them with
  `@font-face` and its `font-src` adds `'self'`; a `foreign` view gets neither and falls back to system faces.
* **No way out of the frame.** App pages send `frame-src 'self' blob:`, so a view cannot navigate its own
  frame to another site. The view routes answer only `Sec-Fetch-Dest: iframe`, `X-Frame-Options:
  SAMEORIGIN`, `no-referrer`, `no-store`. `<base>`, `http-equiv=refresh` and resource hints
  (`dns-prefetch`, `preconnect`, `prefetch`, `prerender`) are stripped; DNS prefetch is off.
* **Links.** A click posts `ui/open-link` to the host, which asks first and shows the host name.
* **Talking to the host** speaks MCP Apps method names over `postMessage` (`ui/notifications/size-changed`,
  `ui/notifications/host-context-changed`, `ui/open-link`, `ui/message`, `ui/request-display-mode`), checked by a zod schema. The frame's height
  follows its content, up to 640 px inline (a frame without width reports nothing, so a zero-width reflow never sticks); full screen reflows at the larger width.
* **A proposed question (`ui/message`).** An `agent` view's bootstrap defines `window.view.ask(text)`, which posts
  `ui/message` with `{role: 'user', content: [{type: 'text', text}]}` (a bare text block is read too). The host
  never sends on the view's behalf: the text goes into this conversation's composer, which is focused, and the
  person sends it. This is a decision, not a gap: Claude's inline visuals send such a prompt on click, but a
  view is HTML that prompt injection can steer, and sending would let it speak to the model as the person;
  the composer keeps the person as the author of every message. An empty composer is filled; a draft is replaced only after the person confirms. The host
  refuses anything but one text block from the `user` role, more than 500 characters after trimming, a frame
  that is not on screen, no user activation in the page, a second message within two seconds, a view outside
  the chat's current conversation, and every message from `foreign` HTML, which gets no helper either.
* **Full screen (`ui/request-display-mode`).** `window.view.fullscreen()` asks for `fullscreen`; the host opens
  the existing full-screen dialog for that view, answers with the mode it actually set, and sends
  `host-context-changed` with `displayMode` (the bootstrap mirrors it as `view.displayMode` and
  `html[data-display-mode]`); closing reports `inline` again. It needs user activation, one request a second,
  and only one view dialog open at a time. Picture-in-picture is not offered: it answers the current mode.
* **Theme.** The theme rides the URL fragment (or the composed `srcdoc`) so the first paint is right. When the
  app's appearance changes, the host mounts the frame again with the new theme, so a view that read a colour
  once (a Chart.js axis label) is drawn anew and no view has to listen for a theme change (QA of 8317218:
  axis titles kept the old colour until a reload). `host-context-changed` still carries the theme on every load.
  `apps/workspace/e2e/html-view-theme.e2e.spec.ts` (`task workspace:e2e`, real Chromium) holds this.
  Variables use shadcn names (`--background`, `--card`, `--border`, `--chart-1`..),
  a small base sheet sets text and font and styles form controls and buttons, and optional classes
  (`.stack .row .grid .panel .table .badge .tabs .chart`, `button.primary`) cover the common shapes; the view guide
  names every variable and class, and `test_show_view.py` fails when one is missing. They copy the answer blocks beside them: a `.panel` is a `:::metrics` tile, a
  `.table` the answer's table, a `.badge` the app's `Chip` on its status tint (`--success-subtle` and
  siblings, read from the app's feedback tints), `.tabs` the app's segmented `Tabs` (the selected one on `--card`),
  text at the app's 440 weight, headings at 500.
* **When.** The chat prompt's `<formatting>` holds one principle: a view earns its place when it carries what
  words cannot (the shape of data, a structure, a sequence, a spatial layout, a quantity to vary), its form follows
  what the reader must do (a table to look up, a chart to see a pattern, a drawing to see how something works, a
  control for what-if), and a definition, a single value or a table already shown gets none. The examples and the
  design rules live in `view_guide.md`, which the `view_guide` tool returns when the model is about to draw, so the
  static prompt stays small.
* **Where.** The stream shows only the last model call as the answer (`answer_stream.py` retracts prose a call
  that also asks for tools wrote), so a view cannot sit at its tool call's position. `show_view`'s result hands
  the model the view's `[[card:N]]`, the marker every tool card uses; the reply writes it between the paragraphs
  it belongs to, a sentence before and the takeaway after. An unplaced view lands after the answer; a second
  marker for the same view is dropped; copy, share, export and agent-read text print the view's title there.
* **`show_view`** rejects viewport-height units (`vh`, `dvh`, `height: 100%` on the root): the frame grows with its
  content, so they never settle. It also sends back literal colours (hex, `rgb()`, `hsl()`, named colours in a
  colour property, SVG attribute or script setter; `var()`, `transparent`, `currentColor` and `inherit` pass),
  naming the first three with the theme variable to use, because a fixed colour breaks in dark mode.

Borrowed from t3code's HTML renders (`docs/user/html-renders.md`, `packages/shared/src/htmlRender.ts` in
pingdotgg/t3code): an explicit render tool, the two-layer sandbox, MCP Apps method names, the theme in the
fragment, shadcn-named variables with a small kit, the viewport-unit rejection and full screen with a reflowing zoom.

We differ in four places: the network is closed rather than open (libraries come from our host); foreign HTML runs on a nonce alone;
app pages forbid framing anything but ourselves; trust depends on who wrote the HTML.

Relation to the card layers: nothing changes on the wire. A view rides the existing `CUSTOM` card event as
a `document_draft` card. A2UI stays the trusted, declarative catalog (ADR-0065); an HTML view is the
sandboxed escape hatch for what the catalog lacks. Speaking MCP Apps method names keeps open serving the
same views to an outside host (ADR-0142).

### Consequences

* Good, because the agent can answer with an interactive table or chart today, without a new card.
* Good, because an HTML upload or a mail attachment is readable, and cannot reach the app or the network.
* Bad, because the frame shares a host with the app. Chromium may share a process with a same-site
  frame, so a busy loop in a view can slow the tab.
* Good, because a view can draw with Chart.js, d3 or three.js without a CDN: the files come from our
  host at a versioned path, so no reader's address reaches a third party.
* Bad, because only that set loads; any other library must be inlined within the 256 KB limit, and a
  new one means a dependency, a catalogue entry and a description change. `'self'` also admits any
  other script on our origin, which runs only inside the opaque-origin frame.
* Bad, because `agent`-trust HTML is attacker-controlled under prompt injection: whatever a document
  convinced the model to write runs inside the policy above, and nowhere else.
* Bad, because there is no self-check yet: the agent cannot see its own view for errors.

### Confirmation

* `bff/html-views/compose.spec.ts`, `respond.spec.ts`, `protocol.spec.ts` and `bootstrap.spec.ts` pin the
  policy per trust, the stripped tags, the nonce rule, the headers and the message schema;
  `bootstrap-view-api.spec.ts` that only an `agent` view gets `view.ask` and `view.fullscreen`.
* `html-view-frame-host.spec.tsx`, `html-view.spec.tsx`, `features/chat/view-ask.spec.tsx` and
  `input-area-drafts.spec.tsx` pin that a proposed question fills the composer and is never sent, the draft
  confirm, the rate limits, and that full screen opens, reports its mode and closes back to inline.
* `next-config.html-views.spec.ts` pins `frame-src 'self' blob:` on app pages and the headers on the view routes.
* `html-view-frame.spec.tsx` pins the sandbox attribute, the link confirm and the message source check;
  `html-fence.spec.tsx` pins that a fence previews only in agent-authored Markdown.
* `test_show_view.py` pins the viewport and colour rejections, the size limit, the marker in the result, and that
  the guide names every theme variable, kit class and staged library.

## More Information

Revisit when a view needs host data or a tool call: that needs a separate sandbox origin first, with the
view's frame on a domain of its own, before any such channel opens. Open: a self-check like t3's
`html_preview` (screenshot and console to the agent). The worked examples are in `view_guide.md`.
