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
| The agent's `show_view` tool | writes `/drafts/<slug>.html` and presents it; the `document_draft` card renders it live inline | `agent`: inline scripts and styles |
| An HTML draft in the working directory | the same view route | `agent` |
| An uploaded or mailed `.html` in the document pane | `GET /api/documents/[id]/view` | `foreign`: only the bootstrap script, which carries a per-response nonce |
| A ```` ```html ```` fence in an answer | `srcdoc`, shown as the view; the source sits behind a small corner button, and a placeholder stands in while the fence streams | `agent`; only inside agent-authored Markdown (`AgentAuthoredMarkdown`), never in a document or a colleague's message |

Trust follows authorship. The fence is a preview only where the agent wrote the text.

How it is held (`apps/workspace/bff/html-views/`):

* **Two layers.** The response carries a `Content-Security-Policy` with `sandbox allow-scripts` (plus
  `allow-forms` for `agent`), and the iframe carries the same `sandbox` without `allow-same-origin`. The
  frame gets an opaque origin: no cookies, no storage, no access to the app.
* **No network.** `connect-src 'none'`, `frame-src 'none'`, `form-action 'none'`, `base-uri 'none'`,
  the bootstrap removes `RTCPeerConnection` before author script runs (Chromium does not know a `webrtc` CSP directive). Images, media and fonts are `data:` or `blob:`. Nothing loads from another host, CDNs
  included: a CDN request carries the reader's address to a processor the data-flow register
  (ADR-0161) does not name.
* **No way out of the frame.** App pages send `frame-src 'self' blob:`, so a view cannot navigate its own
  frame to another site. The view routes answer only `Sec-Fetch-Dest: iframe`, `X-Frame-Options:
  SAMEORIGIN`, `no-referrer`, `no-store`. `<base>`, `http-equiv=refresh` and resource hints
  (`dns-prefetch`, `preconnect`, `prefetch`, `prerender`) are stripped; DNS prefetch is off.
* **Links.** A click posts `ui/open-link` to the host, which asks first and shows the host name.
* **Talking to the host** speaks MCP Apps method names over `postMessage` (`ui/notifications/size-changed`,
  `ui/notifications/host-context-changed`, `ui/open-link`), checked by a zod schema. The frame's height
  follows its content, up to 640 px inline; full screen reflows at the larger width.
* **Theme.** The first theme rides the URL fragment so the first paint is right; changes arrive as
  `host-context-changed`. Variables use shadcn names (`--background`, `--card`, `--border`, `--chart-1`..),
  a small base sheet sets text and font, and optional classes (`.stack .grid .panel .table .badge .chart`)
  cover the common shapes.
* **`show_view`** rejects viewport-height units (`vh`, `dvh`, `height: 100%` on the root): the frame grows with its
  content, so they never settle. That is its one hard rejection.

Borrowed from t3code's HTML renders (`docs/user/html-renders.md`, `packages/shared/src/htmlRender.ts` in
pingdotgg/t3code): an explicit render tool, the two-layer sandbox, MCP Apps method names, the theme in the
fragment, shadcn-named variables with a small kit, the viewport-unit rejection and full screen with a reflowing zoom.

We differ in four places: the network is closed rather than open; foreign HTML runs on a nonce alone;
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
* Bad, because a view cannot pull a charting library from a CDN; the model writes plain SVG, canvas
  or inline code. Serving a pinned set of libraries from our own host is the open follow-up.
* Bad, because `agent`-trust HTML is attacker-controlled under prompt injection: whatever a document
  convinced the model to write runs inside the policy above, and nowhere else.
* Bad, because there is no self-check yet: the agent cannot see its own view for errors.

### Confirmation

* `bff/html-views/compose.spec.ts`, `respond.spec.ts`, `protocol.spec.ts` and `bootstrap.spec.ts` pin the
  policy per trust, the stripped tags, the nonce rule, the headers and the message schema.
* `next-config.html-views.spec.ts` pins `frame-src 'self' blob:` on app pages and the headers on the view routes.
* `html-view-frame.spec.tsx` pins the sandbox attribute, the link confirm and the message source check;
  `html-fence.spec.tsx` pins that a fence previews only in agent-authored Markdown.
* `test_show_view.py` pins the viewport rejection and the size limit.

## More Information

Revisit when a view needs host data or a tool call: that needs a separate sandbox origin first, with the
view's frame on a domain of its own, before any such channel opens. Open: a self-check like t3's
`html_preview` (screenshot and console to the agent), and a platform skill with worked examples.
