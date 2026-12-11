---
status: proposed
date: 2026-12-11
decision-makers: product owner (Matthias)
consulted: Grid engineering; two independent reviews, 2026-12-11
informed: everyone working on the agent door, the download log or the document view; office admins who read the download log
---

# Looking at a document through an outside assistant is an opening, recorded like any other; amends ADR-0142

Amends [ADR-0142](0142-piloti-cards-render-in-the-persons-own-assistant-as-mcp-apps.md):
its rule that every app-tool call is recorded in PostHog and Langfuse
(0142:123-125) no longer holds for tile calls.

## Context and Problem Statement

An office can give a folder its own access list
([ADR-0088](0088-folder-access-is-read-write-per-role.md),
[ADR-0097](0097-who-holds-a-folder-s-own-list-is-a-workos-folder-role.md)).
For those folders the download log is the control: it records who opened a
document, not only who downloaded it
([the download log](../user-guides/download-log.md)). In code:

- **`recordDocumentAccess`** writes a row for every download, and for an
  opening only when the document lies under a folder with its own list
  (`bff/download-log/service.ts:65-124`). If that row cannot be written, the
  file is not released: `ServiceUnavailableError` with
  `download-log-unavailable` (`service.ts:110-122`).
- **The kinds** are `download`, `preview`, `pdf`, `text`, `version` and
  `model`; every kind but `download` is an opening (`download-log/kinds.ts:1-6`).
  `preview` is what a document shown without its file records: the preview
  link, the HTML view, a picture shown as its page
  (`document-delivery.ts:103`, `:131`, `document-html-view.ts:24`).
- **The row** holds `id`, `organization_id`, `occurred_at`, `user_id`, `kind`,
  `scope`, `project_id`, `document_id`, `document_name`, `version_id`,
  `folder_id` and `own_list` (`bff/db/schema/document-access-log.ts:10-25`). It
  has no place for the client a person used.
- **The CHECK `document_access_log_open_needs_own_list`** refuses an opening row
  outside such a folder.

[ADR-0219](0219-the-document-view-renders-in-the-persons-own-assistant-as-an-mcp-app.md)
shows a document in the person's own assistant, drawn from tiles
([ADR-0221](0221-the-files-service-serves-a-page-as-cached-tiles-and-its-text-in-reading-order.md)).
A tile is a picture of the page: the same content an opening in ARCHOS shows.
Three facts make that a gap:

- **Any MCP Apps client can call an app-only tool.** The server cannot tell a
  view's call from a model's (ext-apps#738, #746), and Cursor offers app-only
  tools to its model. A tile tool that took any `{documentId, versionId}` would
  hand out pages with no opening at all.
- **The tool that opens the view is the model's.** `document-show` runs
  whether or not a frame ever draws: Claude iOS delivers nothing to a view
  (ext-apps#734), and Cursor's Agents Window draws no views. A row written there
  would record pictures that never left, and miss the ones that did.
- **ADR-0142 records every app-tool call** as a PostHog `agent_operation_called`
  and a Langfuse `agent-tool-call` trace (0142:123-125). A person reading a
  40-page report makes about one tile call per page turn (ADR-0221), so one
  reading would write dozens of each.

## Decision Drivers

* **An office can say who looked** at a document in a folder with its own list,
  wherever they looked.
* **No picture without its row** in those folders: the log fails closed, as in
  ARCHOS.
* **A tile cannot be had without an opening**, whoever calls.
* **The record claims no more than the server knows.**
* **One row per person, Fassung and opening, not per tile.** The download log
  is not an activity report (no total per person, no ranking).

## Considered Options

1. **A viewing, minted by the frame's first call; every tile call names it; the
   first tile of each Fassung in a viewing records the opening** (chosen).
2. **Record the opening at `document-show`.** Rejected because the model calls
   `document-show`, and a frame may never draw. Premise: a host can run the tool
   and draw nothing (ext-apps#734), and a client can call tile tools without it
   (ext-apps#738, #746).
3. **Record every tile call.** Rejected because one reading writes dozens of
   rows, and the log becomes the activity report it says it is not. Premise: a
   tile call per settled view, about one per page turn (ADR-0221).
4. **Record nothing: a picture is not the file.** Rejected because the log
   records an opening in the viewer for these folders, and a picture shows what
   the viewer shows. Premise: the log's purpose for these folders is "who
   looked" ([the download log](../user-guides/download-log.md#what-is-recorded)).
5. **A signed viewing token the server does not keep.** Rejected because
   "the first tile of each Fassung" and an idle expiry need state a token cannot
   carry, and a token cannot be withdrawn. Premise: the server must know whether
   a Fassung's opening is already recorded in this viewing.

## Decision Outcome

Chosen option 1, because it binds every tile to an opening the server minted,
records each Fassung once per opening, and fails closed where the log is the
control.

### The viewing

* **Minted by the frame's first call.** The app-only `document-view-open`
  `{documentId, versionId?}` runs the read guards: `getAccessibleDocument` for
  read; `findDocumentVersion` and `mayReceiveVersionBytes` for a `versionId`;
  `refuseLicensedFileForAgent`. It then mints a viewing.
* **What a viewing names**, behind an opaque random id:
  - the person and the organization;
  - the document;
  - the Fassungen the person may open in it;
  - the host, as the request's `clientInfo` names it
    (`io.modelcontextprotocol/clientInfo` in a request's `_meta`; `unknown`
    when a client sends none);
  - the Fassungen already recorded in it;
  - an expiry 8 h after its last use.
* **Where it lives.** In the BFF's cache store (`bff/cache`, Redis in prod),
  keyed by its id. A lost viewing refuses the next tile call, and the frame opens
  a new one, which records again. Losing a viewing can record twice; it never
  skips a record.
* **What it answers**, in `_meta` with one line of `content`: the viewing's id,
  the page count, the Fassungen, each page's scale state, and the opening marks
  (ADR-0219).

### Every tile call

* **It names a viewing.** `document-view-tiles`
  `{viewing, versionId, page, level, tiles[]}` (ADR-0221) is refused with
  `viewing_required` when the viewing is missing, expired, or another person's
  or organization's, and when the Fassung is not one the viewing names.
* **It runs the guards again.** `getAccessibleDocument`, `findDocumentVersion`,
  `mayReceiveVersionBytes` and `refuseLicensedFileForAgent` run on every call,
  so a right withdrawn mid-viewing stops the next tile.

### The access row

* **The first tile of each Fassung** in a viewing calls
  `recordDocumentAccess(session, document, 'preview', { versionId, client })`
  before any tile is answered. `preview` is the existing kind for a document
  shown without its file; no kind is added.
* **It fails closed** where the log is the control. Under a folder with its own
  list, no row means no tile, and the next call tries again. Elsewhere an
  opening writes no row, as in ARCHOS.
* **The viewing marks a Fassung as recorded** only after its row is written.
  Two first calls at once may write two rows; none is skipped.
* **The host goes into the row.** This record adds one nullable column,
  `client`: 1 to 100 characters by CHECK, written only by an opening through an
  outside assistant, with the viewing's host; `RecordAccessOptions` gains it.
  For these folders an office asks where the pictures went as well as who
  looked. Through an assistant they pass its vendor's backend, and without the
  column the row reads like an opening in ARCHOS. The download log page shows it
  beside the kind, and the user guide says what it means. The client names
  itself; the server cannot check the name.
* **`recordDocumentAccess` also sends** a PostHog `document_downloaded` (kind
  `preview`): one per Fassung and viewing, never one per tile.

### Limits

* **A rule of its own.** `document-view-tile` in `bff/limits/rules.js`, beside
  `mcp-request`, declared as every rule is
  (`{ name, limit, windowMs, burst }`), and charged per person
  (`enforceLimit(rule, memberSubject(session))`) in the tile operation.
* **Its numbers come from measurement.** The sustained limit lets 20 people at
  the limit stay inside what the load gate shows two pods serve (ADR-0221). The
  burst lets a person turn pages as fast as the frame asks. Both are thresholds
  to be measured.
* **A tile call also pays `mcp-request`**, as every door request does
  (`mcp-door-route.ts:48`).
* **OpenTelemetry.** A counter of tile calls, and a histogram of their bytes
  and time, labelled by host and outcome. Each call's span carries the viewing,
  the person and the document, so a count by person and document is a trace
  query. A metric label per person would make one series per person.

### What the server cannot tell

The server cannot tell a frame's call from a model's (ext-apps#738, #746). So a
viewing does not prove that a person looked. It proves that someone acting for
the person, through the host that named itself, opened that document and was
sent its pictures. That is the same promise a download makes: the file was
handed over, not read.

### Amends ADR-0142

* **Tile calls are exempt** from ADR-0142's record of every app-tool call. They
  write no `agent_operation_called` and no Langfuse trace, and count in
  OpenTelemetry only: a tile call is no model call, check or agent step.
* **The opening and the first tile are recorded.** `document-view-open` keeps
  ADR-0142's PostHog event and Langfuse trace. The first tile served in a
  viewing writes the PostHog `document_view_seen` of ADR-0219.
* **`docs/observability/langfuse.md`** names the tile calls among the door calls
  that carry no trace.

### Consequences

* Good, because a picture of a document in a folder with its own list never
  leaves ARCHOS without its row, whichever host asked.
* Good, because a tile cannot be had without an opening the server minted and
  can expire.
* Good, because the log reads one row per person, Fassung and opening, and says
  which assistant it went through.
* Bad, because the host in the row is the client's own claim.
* Bad, because a model that reaches app-only tools, as on Cursor, can open a
  viewing and get pictures; the row then records an opening no person saw.
* Bad, because the download log gains a column, and the user guide and its
  works-council note change with it.
* Bad, because a lost viewing records the same opening twice.

### Confirmation

* **`document-view-viewing.spec.ts`**, against the real door:
  - a tile call without a viewing, with an expired one, with another person's,
    or for a Fassung the viewing does not name is refused with
    `viewing_required`;
  - on a document under a folder with its own list, the first tile of a Fassung
    writes one `preview` row with its `version_id` and `client`, a second tile
    writes none, and a second Fassung writes one more;
  - a failing insert refuses the tiles, and the next call records and then
    answers;
  - a licensed copy is refused at `document-view-open` and at every tile call;
  - a right withdrawn after the viewing was minted refuses the next tile.
* **The column's CHECK**, proven against Postgres in
  `download-log.integration.spec.ts`: an empty `client` and one over 100
  characters are refused. The migration only adds the column.
* **`mcp-apps.spec.ts`**: a tile call writes no `agent_operation_called` and no
  Langfuse trace; `document-view-open` writes both; the first tile of a viewing
  writes one `document_view_seen`, and the second none.
* **A limits spec**: a person over `document-view-tile` is refused with 429.
* **The user guide** `docs/user-guides/download-log.md` names the column in the
  same change.

## More Information

* The view this records: ADR-0219. The tiles and the per-call budget: ADR-0221.
* [ext-apps#738](https://github.com/modelcontextprotocol/ext-apps/issues/738)
  and [#746](https://github.com/modelcontextprotocol/ext-apps/issues/746): no way
  to tell a view's call from a model's.
  [ext-apps#734](https://github.com/modelcontextprotocol/ext-apps/issues/734):
  Claude iOS delivers nothing to a view.
* Revisit when the MCP Apps spec gives a server a way to tell a view's call from
  a model's: a viewing could then record that a person looked.
