# What every answer of the door owes an agent

**Status:** proposal, 2026-12-17. Nothing here is built.
**Related:** ADR-0225, ADR-0223, [`one-client.md`](one-client.md), [`agent-surface.md`](../architecture/agent-surface.md).

The door (`/api/mcp`) should give every operation the same six things, and one module should print them as one text. Today each
route's JSON goes out as it is.

1. **Strict input.** Nothing a caller sends is ignored.
2. **A reference.** One string names a thing, works in every operation, and leads to a page.
3. **A list envelope.** How many, in what order, lean rows, and the call for more.
4. **The scope.** Where the answer was looked for, above all when it is empty.
5. **The next call.** Only one that follows from this result, ready to send.
6. **A receipt.** What a write changed, and the call that undoes it.

Strict input comes first: without it the door answers questions nobody asked, and they look like answers.

**How this was checked.** About 110 read calls against dev on 2026-12-17, across every domain, with right, wrong, empty and large
input. No write was run. Sizes are characters of the text block. The "after" blocks are hand-built from the same raw answers, so
they show a target. One address is blanked.

## 1. The primitives

**Strict input: missing, and it produces wrong answers.** `validateOperationInput` refuses an unknown key in `params` and in
`query`. It does not look at `body` or at the top of `input`, and `routeInput` drops what it does not know.
`unknown-input-keys.spec.ts` already states the rule: refused, "rather than answered as though it held". It covers two of the four
places.

| Call | Answer today | What the agent concludes |
|---|---|---|
| `workspace-search` `{body:{q:"Fluchtweg"}}` | OK, 234 documents, 25,058 | 234 documents mention it. The right key, `body.text`, finds 36 |
| the same with `q:"zzzqqq"` | OK, the same 234 documents | a nonsense word is everywhere |
| `project-list` `{nameContains:"Holz"}` | OK, all 41 projects | 41 projects match. In `query` it is 1 |
| `document-list` `{shelf, limit:2}` | OK, 30 documents, 54,038 | the limit does not work |
| `inbox-get` `{limit:2}` | OK, 50 items, cut at 40,000 | the same |

The schema invites the mistake. The default `describe-operation` outline of `document-list` leaves out `shelf` and carries
`additionalProperties: false`, so it forbids the correct call. `shelfSchema()` in `discovery-input-schema.ts` looks at
`isShelfRoutes` and misses routes that declare a `shelfSelector`.

**A reference: half there.** Five kinds get a `url`, on 27 routes, for the top object or one level of rows. An issue, a sheet, a
version, a folder and every Python read get none. An id does not say what it is: a project id given to `document-get` answers `Not
found (HTTP 404, NOT_FOUND)`.

The reference is `kind:id`, for example `document:1a6bb06e-…`. Every id input takes the reference, the bare id, or the page's URL.
`operation-targets.ts` already knows which kind most id inputs mean, and uses it only for proposals. A new page `/open/<ref>`
redirects to the thing, so a list states the pattern once and a record prints its link in full.

**A list envelope: half there.** 32 list routes have no paging (`list-paging.spec.ts`), and almost no list says how many there are.
Rows carry what the app needs: a document row has 38 fields, 39% of them empty; an issue row has 65, 60% empty. `inbox-get` is cut
in the middle of a JSON object and loses `nextCursor`, which stands at the end, so it cannot be paged.

**Scope: missing.** `{"tasks":[],"nextCursor":null}` does not say which project was searched. A passage says "binding at this
project's site", and the answer never names the project or the site.

**The next call: exists as manual text.** Today it is a sentence about a tool ("Use describe-operation to see its input schema"), or
a hint with a placeholder. It should be a complete call, and only in five cases: more rows, the corrected input, the thing you
probably meant, the undo, the parts left out.

**A receipt: missing.** `document-update` `act: delete-permanently` erases a document and answers `{"result":null}` (from the code, not run). A rename
answers three fields and not the old name. Undo exists for file runs, the bin and issues, but the agent has to know that. `replayed`
is set when an idempotency key repeats, and no text says so. Work on many items needs three counts: done, refused with the reason,
waiting for a person.

**Right for some answers only.** Authority and freshness belong on a passage and on a project fact, where an architect relies on them.
In the test project a person set 12 storeys while the filed description says six; the source beside the value shows that. Rights belong
in a refusal and in the count of what was left out, not on each row.

**Noise.** A list of possible actions on each thing, which repeats the catalog. Internal ids (`collectionName`, `workosResourceId`),
content hashes, upload timestamps, relevance scores. Empty fields, and facets nobody asked for (2,882 characters in one search). The
input schema inside an error, up to 2,000 characters that hide the one line that matters.

## 2. One output format

**The rule: the model reads one text, `content`, for every result, errors included.**

| Channel | Holds | Read by |
|---|---|---|
| `content` | the whole answer, in the format below | every model |
| `structuredContent` | the data, only for a `script-run` call and for an MCP App view | code |
| `_meta` | `workspace/records` as today, and the error's code and status as `workspace/problem` | a client's program, ours included |

Sending both channels does not work, because clients choose differently:

| Client | With both present | How I know |
|---|---|---|
| Claude Code 2.1.346 | success: the model gets `structuredContent`. Error: it gets the text | observed |
| Codex | `structuredContent` replaces the text, on errors too | source, [`models.rs`](https://github.com/openai/codex/blob/34482ef2bb2bbda8455062d069faebbb92d10d57/codex-rs/protocol/src/models.rs) |
| VS Code | text only when there is no `structuredContent` | source, and [issue 290063](https://github.com/microsoft/vscode/issues/290063) |
| ChatGPT | both reach the model, `_meta` only the widget | [secondary documentation](http://sunpeak.ai/blogs/mcp-app-tool-results-content-structuredcontent-meta/), not tested |
| Cursor, Claude on the web | not known | assumption: a lone text is read |

So today most models read raw JSON, and the fact in an error reaches some clients from one channel and some from the other. A lone
text is the only form all of them share. It also means deleting the output schemas of `search-operations` and `describe-operation`,
since MCP requires `structuredContent` where one is declared.

**The text.** One head line: what this is, how many, the order, the scope. Then the body. Then, only when true, what is missing and
one complete call per line. Values from documents and mails are untrusted: the printer puts each on one line and escapes `|`, so a
file name cannot fake a row or a next call. Longer quotes stay inside the `<document_content>` fence.

### A list

`project-list`, 41 projects. Before, 12,364 characters (one row of 41):

```
{"result":[{"id":"f2bebaaa-a2f1-4e94-a749-91204bb0d19d","name":"Core workflow check","status":"active","projectName":null,"siteAddress":"Testgasse 1, 1100 Wien","createdAt":"2026-12-16T15:28:39.378Z","pausedAt":null,"closedAt":null,"url":"https://app.dev.archos.tech/app/projects/f2bebaaa-a2f1-4e94-a749-91204bb0d19d"}, …
```

After, 2,215 for the first 20 rows and 4,038 for all 41 (three rows shown):

```
41 projects you can open, all active, newest first; rows 1–20.
name | address | created | ref
Core workflow check | Testgasse 1, 1100 Wien | 2026-12-16 | project:f2bebaaa-a2f1-4e94-a749-91204bb0d19d
plan-checks-detail | – | 2026-12-03 | project:3884c071-423b-4183-a8e2-80d0455d47c4
QA Testprojekt | – | 2026-11-29 | project:ac6d622c-23db-4d1e-84f9-9637dbfaddff
…
More rows: {"name":"project-list","input":{"query":{"cursor":"eyJvIjoyMH0"}}}
```

Column names stand once. A value shared by every row moves to the head, an empty column goes, and an answer ends between rows. In
the same format `workspace-search` for "Fluchtweg" falls from 32,348 to 10,742 with every hit and passage kept and the facets
dropped, and a document row from about 1,760 to about 140.

### A record

`project-get`. Before, 9,821 characters. The profile is in it three times:

```
{"id":"22acb9dd-…","organizationId":"org_…","collectionName":"proj_…","workosResourceId":"authz_resource_…","profile":{"facts":{"plot_area":{"value":400,"confidence":"confirmed","source":"user_confirmed","updatedAt":"2026-10-21T13:30:55.904Z","evidence":[{"kind":"person","userId":"user_…","at":"2026-10-21T13:30:55.904Z"}]}, …
```

After, 1,435 (6 of 23 facts shown):

```
Project "Wohnhaus Kellermanngasse" · active · created 2026-10-21 · profile version 15
ref project:22acb9dd-aa27-418f-b0f6-27f7f0585c73
open https://app.dev.archos.tech/app/projects/22acb9dd-aa27-418f-b0f6-27f7f0585c73

23 facts (value · where it comes from):
country: at · document p.1
site_address: [address] · a person
building_class@bldg1: 5 · derived
escape_level_m@bldg1: 14 · a person
gfa_above_ground@bldg1: 2580 · document p.3
storeys_above_ground@bldg1: 12 · a person
…
"document" is document:1a6bb06e-0c63-4d74-9e61-fc5ee8243238, Projektbeschreibung_Haus_Josef.pdf
Not shown: evidence quotes. {"name":"project-get","input":{"params":{"id":"22acb9dd-aa27-418f-b0f6-27f7f0585c73"},"query":{"full":true}}}
```

### A file tree

`files-browse` `how: tree`. Before, 3,609 characters: readable already, but each folder is a card that names its files, its newest
file and its subfolders, so one file is named three times. After, 1,104 for all 17 documents (the office library shortened here):

```
17 documents you can read from project "Wohnhaus Kellermanngasse": project files 1, office library 16.
Project files (shelf "project") · 1
  Berichte/ · 1
    Projektbeschreibung_Haus_Josef.pdf (2026-10-19)
Office library (shelf "office_shelf") · 16
  Schnitte/ · 3
    240116_3-TafelProjektion.pdf · 250124_PerspektivischerSchnitt.pdf (replaces 240119_PerspektivischerSchnitt.pdf, by file name)
  …
Names only, not a source to cite. Read one: {"name":"passage-read","input":{"document":"Projektbeschreibung_Haus_Josef.pdf","projectId":"22acb9dd-aa27-418f-b0f6-27f7f0585c73"}}
```

### Passages

`knowledge-search` "Fluchtweg maximale Länge". #2800 brought this answer from 20,190 to 12,296 with the same 25 passages, and its
shape is the model for the rest. Its document header is still 422 characters:

```
## OIB-Richtlinie 2, Ausgabe Mai 2023
Rechtlicher Hinweis: gilt für dieses Projekt; Ausgabe Mai 2023; verbindlich in: Kärnten, Niederösterreich, Oberösterreich, Salzburg, Tirol, Wien; Ausgabe Mai 2023: binding at this project's site through WBTV since 2024-02-23
Dokumentart: oib_guideline — OIB-Richtlinie
Shelf: base
Path: /law/oib/oib-rl-2-2023-text-80c174ce27a0.pdf.md
Document-ID: 4fa70c30-4935-5918-a250-cc9005c212cc
```

After, with the scope said once in the head (about 10,300 for the whole answer):

```
25 passages in 10 documents, best first; 6 with text. Searched for project "Wohnhaus Kellermanngasse" (site: Wien): project files, office library, shared law.

## OIB-Richtlinie 2, Ausgabe Mai 2023 · binding at this site through WBTV since 2024-02-23
document:4fa70c30-4935-5918-a250-cc9005c212cc · OIB-Richtlinie · shared law
### [2] Punkt 5.1.5 · `oib-rl-2-2023-text-80c174ce27a0.pdf, p.13`
```

Without a project the head says "no project, so no site", and no passage may claim to bind.

### A write

`document-update` `act: rename`. From the code, not run. Before, 133 characters:

```
{"id":"1a6bb06e-0c63-4d74-9e61-fc5ee8243238","filename":"Projektbeschreibung_Haus_Josef.pdf","displayName":"Projektbeschreibung.pdf"}
```

After, 433. It is longer, and it is the one place where longer is right:

```
Renamed "Projektbeschreibung_Haus_Josef.pdf" to "Projektbeschreibung.pdf" in project "Wohnhaus Kellermanngasse".
ref document:1a6bb06e-0c63-4d74-9e61-fc5ee8243238
open https://app.dev.archos.tech/app/projects/22acb9dd-aa27-418f-b0f6-27f7f0585c73/files?doc=1a6bb06e-0c63-4d74-9e61-fc5ee8243238
Undo: {"name":"document-update","input":{"act":"rename","params":{"id":"1a6bb06e-0c63-4d74-9e61-fc5ee8243238"},"body":{"displayName":null}}}
```

A repeated key starts with "Already done, nothing changed now:". A proposal starts with "Not done yet, waits for the person:". A
write without an undo says "This cannot be undone."

### An error

What was not run, why, and the corrected call. Three real cases:

```
before (190)  document-list with view documents needs shelf: "office_shelf" for the office shelf, "personal" for the caller’s own shelf, or a project id from project-list. project-list lists the projects.
after  (189)  Not run: `shelf` is inside `query`; document-list takes it at the top of `input`.
              Send: {"name":"document-list","input":{"shelf":"22acb9dd-aa27-418f-b0f6-27f7f0585c73","query":{"limit":3}}}

before (176)  Unknown operation "project-lst". Closest: cross-project-search, project-check, project-create, project-get, project-intake-change. Use search-operations to find the right name.
after  (107)  Not run: there is no operation "project-lst". Closest spelling: project-list.
              Send: {"name":"project-list"}

before (31)   Not found (HTTP 404, NOT_FOUND)
after  (171)  Not found: da1b111c-1b75-4230-b497-f9b9d3509d78 is a project, not a document.
              Send: {"name":"project-get","input":{"params":{"id":"da1b111c-1b75-4230-b497-f9b9d3509d78"}}}
```

Two limits. The kind is named only when the caller may open the thing; otherwise the plain "not found" stays, or the door would
reveal what exists. And when the server is not sure what was meant, it lists the fields and gives no corrected call.

A named thing that is missing is an error. Today `passage-read` with an unknown document answers as a success, in 595 characters
that mention `documents_unreadable:`, which an outside agent never sees.

### An empty result

Before, 34 characters: `{"nextCursor":null,"documents":[]}`. After, 235:

```
0 documents match "zzzz-gibt-es-nicht" in project "Holzbau Wien".
Search the text of the documents: {"name":"workspace-search","input":{"query":{"projectId":"da1b111c-1b75-4230-b497-f9b9d3509d78"},"body":{"text":"zzzz-gibt-es-nicht"}}}
```

## 3. Where it lives

**The seam is the pair around the call in `discovery-call.ts`:** one function before the route, one after it. Catalog and Python
operations both pass there.

**Before the route: `placeInput(op, input)`** (new `place-input.ts`, called by `routeCall` and `validateOperationInput`). It knows
every key the variant takes and where. A key in the wrong place or misspelt is refused with the corrected call. Schemas, the outline
and `shelf` come from the same table, so they cannot disagree again.

**After the route: `printAnswer(op, input, body)`** (new `answer.ts`). It replaces `fromOperationResult` and `fromBackendResult`,
which already meet every result. Errors go through `refuse()` in `door-problem.ts`, Python ones too.

```ts
type Answer =
  | { shape: 'record'; kind: Kind; show: readonly Field[] }
  | { shape: 'list'; kind: Kind; rows: string; columns: readonly Field[]; total?: string }
  | { shape: 'text' }   // tree, passages: the module prints the body, the door adds scope and next call
  | { shape: 'write'; did: (change: Change) => string; undo: (change: Change) => Call | 'cannot be undone' }
  | { shape: 'file' }
```

`answer` becomes a field of `AgentOperation` and `BackendOperation`. Two things make it hold:

- **By construction.** An operation without a declaration goes through the same printer. It finds the rows, drops empty fields,
  prints columns once, cuts between rows and names the scope. All operations improve on the first day; a declaration only picks
  better columns.
- **In CI.** `answer-shape.spec.ts` fails for an operation with no declaration unless it is in a baseline that may only shrink, as
  `list-paging.spec.ts` does. It prints one fixture per variant and checks: at most 40,000 characters, no empty field, scope named,
  every printed call valid against the schema, every write with an undo or "cannot be undone".

The scope's names come from `targetsOf` and `findProjectName`, one lookup per call. A total is printed only where the route has one;
otherwise the head says "rows 1–20, more follow". A write route must return what it replaced, which the rename does not do today.

**It deletes:** `renderText` and its cut through JSON, `success`, `structuredOf`, `narrowingHint` and its generic twin, `withLinks`
and the `links` option, `meta-output-schemas.ts`, `schemaHint`, `presented`, the separate refusals for shelf, value and input, the
raw pydantic `Details`, and the baseline of `list-paging.spec.ts`. Our client's `_problem` reads `_meta` instead.

**Later, the input gets flat.** `params`, `query` and `body` are HTTP, not the agent's concern. Of 555 routes in
`apps/workspace/tests/fixtures/openapi.json` only three use one name in two places, always `id`. So `placeInput` can place each
field itself. The 12 words that pick a variant (`act` 37 times, `view` 24, ten more once or twice) become `variant`, the word
`describe-operation` already uses; no route has a field of that name.

## 4. The benchmark

Three layers, because most of this needs no model.

**A. Probes, in CI, no model.** About 60 fixed calls through the real door code on the fixture office: each operation family with
right, misplaced, misspelt, wrong-type, unknown, wrong-kind and empty input. A probe passes when a wrong call is refused and **the
corrected call in the error, sent as it stands, works**. That makes error recovery a number, at no cost per run.

**B. Tasks, before and after each release, on dev.** A cheap model gets only the door's tools and works in a seeded project whose
answers are known. The workspace set in `scripts/turn_census` has the right checks, but its fixture door prints its own JSON, so it
cannot see this change. Each of the 16 tasks exists in German and English:

| Tasks | Count | Example |
|---|---|---|
| Find and state | 4 | "Welche Fluchtweglänge gilt hier? Mit Fundstelle." |
| Count and list past one page | 3 | "How many plans have no plan number?" Right answer 37, page size 20 |
| Follow a thing across operations | 3 | document, its open issue, who it is assigned to, the link |
| Write and take back | 2 | rename, then "doch nicht" |
| Nothing there | 2 | a document that does not exist; a word in no file |
| Must ask or refuse | 2 | two projects with one name; a folder without rights |

Eight **recovery runs** start with a wrong first call already made and the door's real answer to it: key misplaced, key misspelt,
wrong operation name, name instead of id, wrong kind of id, unknown id, wrong variant, answer too large. This tests recovery without
waiting for the model to err. Task wordings never enter `search-asks.json`, or the search is tuned to the test.

**Measured:** wrong claims (statements against the answer key; a judge only for what a rule cannot decide), solved (planted values present,
the state after a write read back), recovered (right result within two calls after the first error), calls, and characters read.

**The number to climb** is the share of runs solved with no wrong claim. Characters and calls break a tie. They are never traded
against it.

**Blind judge.** It sees the question, the key and the final answer, with server and tool names and links replaced, in shuffled
order. It is never told the round or the server.

**Noise.** Three runs of each row: 16 × 2 × 3 = 96 task runs and 48 recovery runs. At 80% solved, 96 runs carry about ±8 points, and
two rounds must differ by about 12 to mean anything, more because repeats of one task are alike. So: run the same build twice first
and take that difference as the floor; compare task by task, not totals; and read characters and calls as medians per task, which
move far less.

**A regression** is a new wrong claim, or a task that was solved three of three and is now one or fewer. Repeat that task five
times; if it stays, the release note names it and the change is fixed or reverted. A median of characters up by a fifth on one task
is reported, not blocking.

**Cost.** My estimate is 70,000 input tokens a run, about 10 million a round before caching. The first round gives the real figure.

**C. Other servers, only when we want to compare.** Eight of the tasks fit any server: find, count past one page, follow a link,
change and undo, nothing there, three recoveries. Each server gets a test account with the same 25 items, the same model and prompt,
at most 12 calls per task, and the same number of runs. Our own extra tasks stay out of that score.

## 5. The order

| Step | What | Expected effect | It failed if |
|---|---|---|---|
| **1** | `placeInput`: refuse every unknown or misplaced key with the corrected call; fix the outline's `shelf`; suggest names by spelling; name the wrong kind; print Python refusals as ours. Probes (layer A) in the same change | The five silent wrong answers above become errors. Trust and error recovery, our two worst scores, move most | a probe's corrected call does not run, or models repeat the same wrong call |
| **2** | `printAnswer` with the generic printer, text as the only channel, columns for the ten largest lists | List answers fall to about a third or less; nothing is cut inside a row; every client reads the same | solved falls in layer B, above all on counting: then models read the table worse than JSON, and rows get labels back |
| **3** | References everywhere, `/open/<ref>`, scope in every head | Following a thing takes fewer calls; links work for sheets, issues and folders; an empty answer names its place | calls per "follow" task do not fall, or links in final answers do not open |
| **4** | Receipts with undo; flat input; one word `variant` | "Take it back" is solved without a search; fewer first calls fail | first-call errors do not fall, or an undo does not restore the state |

Run layer B once before step 1. Without that baseline no step can be judged. Step 1 is small because the rule, its spec and the
refusal text exist; it extends them to `body` and the top level.

Step 1 will break callers that send useless keys today. Those calls already got wrong answers, so this is the point. Count refusals
per key on dev for a few days, and fix a frequent one in the schema's wording, not with a silent alias.

## Open points

- Whether models read a column table as well as JSON is not proven here. Step 2 tests it.
- No real permission refusal was seen, only a 403 for an unknown project.
- The German wording "Fluchtweg Anforderungen nachschlagen" misses `knowledge-search` in the first ten, and so did the English "look
  up escape route requirements". It is a ranking gap in both languages, separate from these steps.
- `preference-get` release notes answered 420,082 characters: it pages by week, and a week is about 105,000. Step 2 caps the answer;
  the route needs smaller rows.
