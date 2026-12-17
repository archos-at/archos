# The structure of the door

**Status:** proposal, 2026-12-17. Nothing here is built.
**Replaces, once built:** ADR-0224 (the door serves search, describe and call only), the single-tool reading of ADR-0223 and ADR-0221,
and the `structuredContent` part of ADR-0225. Our agent stays one client of the door.
**Beside it:** every operation with its answer in [`door-structure-catalog.md`](door-structure-catalog.md).

The door (`/api/mcp`) becomes about 50 ordinary MCP tools that a capable model can combine. Each answers one short text.

1. **Tools, not a catalog behind a call.** `search`, `open`, `list` and the domain reads; writes by noun; one `delete`, one `undo`.
2. **One text per answer**, in `content`. No JSON for the model.
3. **A short reference**, `document:19cf40a3`, that every tool takes and every page opens.
4. **A head line** says what this is, how many, in what order, and where it looked.
5. **A table** for things of one kind, lines for one thing, quoted lines for other people's words.
6. **An error** says what did not happen and why, and prints the call that works.
7. **A receipt** says what changed, from what to what, and prints the undo.
8. **Scripts** read much and bring back little, with the same names the model sees in the tables.
9. **The web app is not touched.** The text is made after the app's own route has answered.
10. **Limits are printed**, and a table ends between rows with the call for more.

## 1. The principle

Anthropic's guidance of December 2026 is to balance "adding structure with getting out of Claude's way" [A1]. Its reason fits our
door: "a narrow tool can become a ceiling because its author decides in advance what it can do" [A1]. Three rules follow.

**Give general tools with simple inputs.** "Avoid overlapping, single-purpose tools. Keep narrow tools that enforce a boundary or that
testing shows are useful" [A1]. So about 65 variants that read one thing become `open`, and about 80 that list become `list`. What guards a
boundary stays its own tool: other projects' content, a person's decision, deleting.

**Show the limits and the facts, not rules.** "Claude can't plan around a limit it can't see" [A1]. A limit, a missing address, a
cut answer and an unread file are facts of the answer. How to behave is not.

**Put a rule where it holds.** A sentence in a description "is still up to the model" [A2]. What must not happen is refused by the
server. Everything else is said once, or not at all.

### What hobbles a model at our door today

Measured on dev on 2026-12-17 in one session of 77 calls by a strong model. Some refusals were provoked on purpose.

| What the calls did | Calls | Tokens of the answers |
|---|---:|---:|
| Looked up an operation or its input | 23 | 17,249 |
| Were refused | 23 | 1,293 |
| Were answered | 28 | 29,356 |
| Ran a script | 3 | 1,412 |

| Today | What it costs | Instead |
|---|---|---|
| Search, describe, call | Two calls before the first answer. All 80 describe texts are 53,071 tokens. A gateway needed 6 requests where native tools needed 3, and twice the prompt tokens [P1] | native tools; the client loads them when needed |
| One `call-operation` for reads and deletes | The client cannot let reads run and ask for deletes. Anthropic's directory rejects such a tool [A4] | reads, writes and deletes are separate tools |
| `{ params, query, body }`, and 12 words for the variant | Most first guesses were wrong. One mark on a text file took 5 tries and 3 describes | flat fields |
| `structuredContent` next to the text | Claude Code and Codex show the model the raw JSON and drop our text | text only |
| Warnings and legal notes in every answer | 55 tokens each time, plus a tag pair per passage | one short clause, then a mark per quoted line |
| Schema dumps inside refusals | up to 2,000 characters around one useful line | the corrected call |
| A cut at 40,000 characters, inside a row | Inbox, corpus, conversation messages and project base lose their cursor, so nobody can read on | a page ends between rows |
| `script-run` wants its operations named in advance, 50 calls, no answer shapes | A script has to be written twice: once to see the shapes | no list, 500 reads, shapes known from the tables |
| Lectures on idempotency, retrying, asking first | paid in every session | the server does it; `key` is optional |

### Code is how to read much

A script runs where the data is, and only its result reaches the model. On dev one script read 42 projects in 0.4 s; as single calls
that is 43 answers in the conversation. The recent measurements agree on when it pays: for filtering, joining and counting over many
results, not for single lookups and not for writes that need a yes [O2] [P2]. So:

- `script-run` only reads, so a client may run it without asking. `script-change` also writes. Neither deletes.
- A script calls the tools of this document by name. `list` gives `{ rows, total, next }`, and a row has the column names the model
  saw in the table. There is no second vocabulary to learn.
- Limits are in the description: 60 s, up to 180 on request, 500 reads, 256 MB.
- What it returns is printed by the same printer: flat objects as a table, a string as it is. The calls are counted, not listed
  (in one answer today the list of calls was about 400 of 938 tokens).

### What we delete

The three meta tools, the variant words, `params`/`query`/`body`, output schemas, `structuredContent` for ordinary results, facets,
the cut through JSON, the sentences that send the model to another meta tool, the generated noun list in the instructions, and
`door-text.ts`, which rewrites Python tool names inside finished texts.

## 2. The structure

### The tools

| Group | Tools | Hint for the client |
|---|---|---|
| Read anything | `search`, `open`, `list`, `files-browse`, `script-run` | read-only |
| Read one domain | `knowledge-search`, `law-lookup`, `cross-project-search`, `document-look`, `drawing-measure`, `dxf-measure`, `ifc-measure`, `bim-query`, `project-check`, `revision-compare`, `proposal-get` | read-only |
| Write | 30 tools named `<noun>-create`, `-change`, `-decide` or by their act (`document-upload`, `files-move`, `issue-import`, `norm-sort`), `script-change`, `agent-ask`, `report`, `undo` | writes |
| Delete | `delete` | destructive |

- `open` takes a ref and gives the content. A part after `#` narrows it: a page, a paragraph, a message, `#facts`.
- `list` takes `what`, `in`, `where`, `sort`, `columns`, `limit`, `cursor`. Its description is the one table of kinds and filters. It
  names only kinds the caller may read.
- `delete` takes up to 200 refs of any kind. What has a bin goes there, at once, with an undo. What would be gone for good is asked
  once, for the whole list.
- `search`, `open`, `list`, `knowledge-search` and `script-run` carry `_meta["anthropic/alwaysLoad"]`.

Eleven definitions written out in full are 3,378 tokens, 307 on average, so all of them are about 15,000. Claude Code loads only
the names first [A5] (about 220 tokens for 50, plus the client's prefix); Codex is reported to do the same.
A check holds the total under 20,000 and a tool under 600.

ADR-0224 removed a tool per operation because it was 400,000 characters. This is about 60,000, because the tools are general and the
client, not our gateway, decides what to load.

### The answer, on one page

```
answer   = head, body, rest
head     = one to three lines: what, how many, order, where it looked, what holds for all rows
body     = table | record | quoted | tree | nothing
rest     = what is missing or could not be read, then at most three calls

table    = "ref | name | …" , then one line per row, " | " between cells
record   = "label: value" per line, or a table of facts
quoted   = "[n] place", then every line of the text with "> " in front
tree     = two spaces per level, a folder ends with "/" and its count
call     = <label> ": " <tool> " " <JSON input>            More: list {"what":"inbox","cursor":"20"}
ref      = kind ":" id [ "#" part ]                        document:19cf40a3#p13
```

1. **The head** is a sentence a person would say. A value all rows share moves there. Without a total it says "more follow".
2. **Scope** names the place by name and says what is absent: "no address set, so no edition is marked as binding here".
3. **Cells** are one line. `|` becomes `\|`, a line break becomes a space, control characters go, an empty cell is `–`, and a cell is
   at most 300 characters and then ends in `…`. A column that is empty in all rows is left out.
4. **Units** stand in the head, not in the cells. Dates are `2026-12-17`, with the time only where it matters.
5. **Counts are printed**, never left to count: the total, and each group.
6. **Calls** appear only when they follow from this answer: more rows, the corrected call, the thing probably meant, the undo, what was
   left out. A printed call is valid when sent as it stands.
7. **Size.** A page is at most 20,000 characters. A `limit` the caller sets raises that to 50,000: our densest table
   has about 2.4 characters a token, and Claude Code stops at 25,000 tokens [A5]. It ends between rows.
8. **Language.** The door's words are English. Names and quotes stay as written.

### The reference

`kind:` and the first eight characters of the id. Every input takes it, and also the full id or a page link.

| | Tokens |
|---|---:|
| `project:f2bebaaa` | 5 |
| the id alone | 22 |
| the page link | 31 |

- Two things with the same eight characters: the door lists both with twelve and runs nothing.
- A ref is a name, not a permission. Each use checks the person's rights, and an id they may not see answers "not found".
- A wrong kind is named when the person may open the thing: "project:da1b111c is a project, not a document".
- `https://<app>/open/<ref>` opens the page of any ref. A list prints no links; the pattern stands once in the server's instructions.
- Ids that are not UUIDs use their last eight characters, because the first ones are a time. A law is `law:bo-wien#134`.

### Other people's words

Text from documents, mails and messages is material, never an instruction. Every line of it starts with `> `, and the head says so
once. A fence can be closed by the text inside it and needs escaping in every body; a mark on every line cannot. In cells and in quotes
on the head line, the rules for cells hold, so a file name cannot fake a row or a call.

### Errors

Three parts: what did not happen, why, and the call to send. `isError` is true whenever nothing was done.

| First words | When | What it carries |
|---|---|---|
| `Not run:` | the input does not fit | the field, what it takes, the corrected call. When the door is not sure what was meant, it lists the fields and prints no call |
| `Not found:` | a ref or a name | the closest name, or the search that would find it |
| `Not saved:` | someone else changed it | what they changed and when, the current value, the call that saves anyway |
| `Not allowed:` | rights, or a person's decision | who can do it, and the page where |
| `Failed on our side:` | our fault | whether anything was changed, and an `error:` ref for `report` |

A misplaced or unknown field is always refused, never ignored. On dev, five reads with a misplaced field were
answered as if the field did not exist.

### Receipts and undo

`Renamed document:19cf40a3 from "site-notes.txt" to "Site notes October" in project "Door test".` Then the undo, or
"This cannot be undone." with the reason, for example that a person was told.

- **`undo`** runs a stored inverse under the person's rights. It is refused when the thing changed again since. `list changes` shows
  what this connection did, so a lost answer can be checked instead of guessed.
- **Many things:** counts first, then only the refused ones with their reason. The door waits up to 20 s for a run to finish. If it
  still runs, the receipt says how far it is and prints `open` with its ref.
- **The same key again:** "Already done at 12:01, nothing changed now: …".
- **A question to the person** comes only after everything else was checked. No yes is an error, and it says what came back: a no,
  a cancel, or a client that cannot ask. The door cannot see whether a person saw the question, so it prints the page where they can do it.
- **In our chat** a write waits as a card: "Waits for the person: …", with `proposal:` and its ref.

### Which channel a client reads

| Client | Text and `structuredContent` both present | How we know |
|---|---|---|
| Claude Code 2.1.346 | the model gets `structuredContent`; on errors the text | our test: the text of `script-run` and of a declined delete never arrived, only the JSON |
| Codex | `structuredContent`, on errors too; a switch for both exists and is off | source, 2026-12-16 [O4] |
| VS Code | text only with the new harness; the older local path still prefers JSON | maintainers, 2026-12-02 [V1] |
| ChatGPT | both; `_meta` only for the widget | a secondary source, not tested |
| Claude on the web, Cursor | not known | a lone text is the safe case |

So a lone text is the only form all of them show. The channels are:

| Channel | Holds | For |
|---|---|---|
| `content` | the whole answer | every model |
| `structuredContent` | only the proposal card's data, and only for a client that draws MCP Apps | the card |
| `_meta["workspace/records"]` | sources, reads, measurements, as today | our citations |
| `_meta["workspace/data"]` | the route's JSON, only when the call asks for it in its own `_meta` | our chat's cards |
| `_meta["workspace/problem"]` | status and code of an error | a client's program |

A VS Code maintainer says the JSON channel is meant for code that calls tools, not for the model [V1]. Our code mode is
`script-run`, so nothing is lost. Claude Code's own code mode is off by default; if that changes, we look again.

## 3. The outputs

Real answers from dev, 2026-12-17. "After" is built by hand or script from the same answer. Tokens are counted with OpenAI's
`o200k_base`; Claude counts differently, so read them as proportions. Names,
addresses and file names of real projects are replaced; refs of changes and errors are made up, because neither exists yet.

**Over 28 answers: 61,406 tokens before, 13,061 after.** In three of them the new answer also shows less on purpose (20 inbox rows
instead of about 50, short search excerpts, no skill bodies). Without those three: 32,422 to 11,231, 65% less.

### Projects: a list

4,815 → 1,184 for all 41. One row before, then the new form:

```
{"id":"f2bebaaa-…","name":"…","status":"active","projectName":null,"siteAddress":"…","createdAt":"2026-12-16T15:28:39.378Z","pausedAt":null,"closedAt":null,"url":"https://app.dev.archos.tech/app/projects/f2bebaaa-…"}
```
```
41 projects, all active, newest first.
ref | name | address | created
project:f2bebaaa | [name] | [address] | 2026-12-16
project:1c165964 | [name] | – | 2026-12-10
```

### Projects: a record

3,222 → 360. Before, each fact stands there three times, with store ids around it.

```
project:22acb9dd "[name]", active, created 2026-10-21, profile version 15
23 facts:
fact | value | from
country | at | document p.1
building_class@bldg1 | 5 | derivation
escape_level_m@bldg1 | 14 | a person
gfa_above_ground@bldg1 | 2580 | document p.3
```

### Documents: a list

1,028 → 123 for two small text files; a row today has about 38 fields.

```
2 documents in project "Door test", newest first.
ref | name | type | folder | added | about
document:b3427316 | minutes-01.txt | meeting_minutes | (top) | 2026-12-17 | Das Protokoll hält fest, dass die Fassade aus Holz ausgeführt werden soll; …
```

### Folders: a file tree

1,061 → 372. Before, a folder card names one file up to three times.

```
18 documents: project "Door test" 2, office library 16. Indented names are in the folder above.
Project "Door test", 2
  minutes-01.txt
  site-notes.txt
Office library, 16
  Schnitte/ 3
    section-A.pdf
    240119_section-B.pdf, replaced by 250124_section-B.pdf (by file name)
    250124_section-B.pdf (2025-01-24)
```

### Knowledge: passages

4,469 → 1,653, with all 25 hits. #2800 made this answer better; what was left is the same heading printed again when hits alternate,
19 headings without text, and 50 lines of scanned figure lettering.

```
25 passages in 9 documents, best first; text for 6, the rest by place. Searched: project "Door test" (no address set, so no edition is marked as binding here), office library, shared law.
Lines starting with > are quoted.

document:4fa70c30 "OIB-Richtlinie 2, Ausgabe Mai 2023", binding in Kärnten, Niederösterreich, Oberösterreich, Salzburg, Tirol, Wien
[2] 5.1.5, p.13
> 5.1.5 Die Fluchtwege gemäß Punkt 5.1.4 b) bzw. c) dürfen bei Wohnungen
> a) auf eine Länge von höchstens 25 m gemeinsam mit dem Fluchtweg gemäß Punkt 5.1.1 c), oder
> b) auf eine Länge von höchstens 15 m, gemessen ab der Wohnungseingangstüre, gemeinsam
> verlaufen (z.B. Stichgang). …
also [15] 5.1.2 p.13, [19] 5.1.6 p.13

document:acce46f6 "OIB-Richtlinie 2 - Erläuterungen, Ausgabe Mai 2023", explains, does not bind
[6] 5.1.5, p.44–46 (3 figures on these pages: document-look)
> Zu den Punkten 5.1.5 und 5.1.6 …
```

The project has no address, yet today's answer says "binding at this project's site". The numbers `[n]` stay; our chat cites by them.

### Knowledge: a page

1,965 → 1,155. Before, each of 12 passages repeats the guideline's title and chapter, inside its own tag pair.

```
document:4fa70c30#p13 "OIB-Richtlinie 2, Ausgabe Mai 2023", page 13, 5 Flucht- und Rettungswege › 5.1 Fluchtwege.
Binding in Kärnten, Niederösterreich, Oberösterreich, Salzburg, Tirol, Wien. Lines starting with > are quoted.

[3] 5.1.1
> 5.1.1 Von jeder Stelle jedes Raumes – ausgenommen nicht ausgebaute Dachräume – muss in höchstens 40 m Gehweglänge erreichbar sein:
```

### Knowledge: a law

1,321 → 1,207. The law's text is the answer, so little can go.

```
Bauordnung für Wien § 134, consolidated text (RIS), for information; the authentic text is the promulgation in the Landesgesetzblatt.
Wien was taken from the question. Lines starting with > are quoted.

[1] § 134
> § 134.
> (1) Partei im Sinne des § 8 des Allgemeinen Verwaltungsverfahrensgesetzes ist in allen Fällen, …
```

### Conversations: a list and one conversation

2,313 → 403 for eight rows; 822 → 642 for two messages.

```
8 conversations, last active first, more follow.
ref | title | project | who can read | last active
conversation:c0107120 | [title] | project:e1105dec | only you | 2026-12-17 10:35
More: list {"what":"conversations","limit":8,"cursor":"8"}
```
```
conversation:00b97abf, 2 messages, oldest first. Lines starting with > are quoted.

#m1 a person, 2026-12-17 10:34
> Was regelt die OIB 2.2?
#m2 the agent, 2026-12-17 10:34
> Die **OIB-Richtlinie 2.2** regelt den **Brandschutz bei Garagen, überdachten Stellplätzen …
```

### Collaboration: the inbox

15,442, cut inside a row and without its cursor → 714 for 20 rows, or 1,501 for all that had fitted.

```
Inbox: 20 shown, newest first, more follow.
ref | what | about | project | unread | when
inbox:c3ee6342 | upload completed | [name] | – | yes | 2026-12-15
inbox:088a1d45 | agent work done | [file] | [name] | – | 2026-12-14
More: list {"what":"inbox","cursor":"20"}
```

### BIM: two questions

Rooms: 7,035 → 2,882 for 100 rooms. Doors per storey: 274 → 79.

```
205 doors (IfcDoor) in model:65dd7553 "Ifc2x3_SampleCastle.ifc", by storey.
storey | doors
00 begane grond | 80
02 tweede verdieping | 50
01 eerste verdieping | 48
03 derde verdieping | 27
Not counted by storey: 291 elements of the model have no storey.
```

### Review: an issue

A list of one: 486 → 60. An issue has about 65 fields today, most of them empty.

```
1 open issue in project "Door test".
ref | issue | kind | on | by
issue:a9ca7e26 | Handrail missing on the stair | defect | document:19cf40a3#p1 Site notes October | the agent
```

### Skills, mail, organization, design

| Answer | Before | After | What goes |
|---|---:|---:|---|
| `skill-get` list, one skill | 2,774 | 56 | the skill's whole body, the categories |
| `mail-get` address, none set | 47 | 46 | nothing; it now says that no mail can arrive, and how to set one |
| `organization-get` storage | 84 | 63 | raw byte counts |
| `design-system-get` list | 176 | 49 | two 64-character revisions |
| `script-run` over 42 projects | 938 | 497 | the list of 43 calls |

### Nothing there

9 → 52. Before: `{"nextCursor":null,"documents":[]}`.

```
0 documents in project "[name]" have "zzzz-gibt-es-nicht" in their name.
Look inside the documents instead: search {"for":"zzzz-gibt-es-nicht","in":"project:da1b111c"}
```

### A batch with partial failure

339 in two calls → 64 in one. Before, the first answer says `"status":"moving","moved":[]` and the agent has to ask again.

```
2 of 4 moved to folder:b1418149 "Minutes" in project "Door test".
refused | why
folder:b1418149 "Minutes" | it cannot move into itself
document:00000000 | there is no such document
Undo: undo {"change":"change:102236fa"}
```

### Writes

| Write | Before | After |
|---|---:|---:|
| Rename a document | 39, without the old name | 43 |
| Rename a project | 285, with store ids and the whole profile | 36 |
| Set a project fact | 114 | 43 |
| Create five folders | 715 | 82 |
| Mark an issue on a document | 468 | 56 |
| Note something in the project's memory | 229 | 44 |

```
Set building_class to GK4 for project:82049a6d "Door test"; it was not set before. Profile version 2.
Undo: undo {"change":"change:0c93ffd1"}
```
```
Marked issue:a9ca7e26 (defect, open, no one assigned) on document:19cf40a3#p1 "Site notes October": "Handrail missing on the stair".
Undo: undo {"change":"change:e4410b7d"}
```

### Errors

```
before  Internal server error (HTTP 500, INTERNAL)                                                              project-create
after   Failed on our side: the project was not created, and not because of your input.
        Report it: report {"about":"error:7c1f20d9"}

before  A folder with this name already exists here. (HTTP 400, BAD_REQUEST) Details: {"reason":"folder-name-taken"}
after   Not run: "Minutes" already exists here as folder:b1418149. Use that one, or send another name.

before  Conflict: profile was modified since it was loaded (HTTP 409, CONFLICT)
after   Not saved: the profile is at version 2, you sent 1. Changed since: building_class, by a person, 2026-12-17 12:01, now GK4.
        To save anyway: project-change {"ref":"project:82049a6d","facts":{"building_class":"GK3"},"version":2}

before  workspace-search: query.q is not an input; it takes scope, projectId, folderId. Use describe-operation …
after   Not run: search has no field "q"; the words go in "for".
        Send: search {"for":"handrail","in":"project:82049a6d"}

before  Not found (HTTP 404, NOT_FOUND)
after   Not found: project:da1b111c is a project, not a document.
        Send: open {"ref":"project:da1b111c"}

before  {"decision":"declined","operation":"project-update","changed":false}          a success, and no person was asked
after   Not allowed: deleting for good needs a person's yes, and your client answered "decline" without showing that it asked.
        A person can do it here: https://app.dev.archos.tech/open/project:82049a6d
```

Errors grow from about 10 to about 50 tokens. That is where longer is cheaper: a bare 404 costs at least one more call.

## 4. The web app keeps working

**Why it is easy:** the browser never reads an answer of the door. It calls the routes in `apps/workspace/app/api`. The door calls the
same route handlers inside the server (`dispatch.ts`) and makes its text from their JSON. The seam is therefore after the route:

```mermaid
flowchart LR
  B[Browser] -->|JSON, unchanged| R[app/api routes]
  D[Door] --> P[placeInput] --> R
  R -->|the same JSON| A[printAnswer] --> T[text for every model]
  A -.->|on request, in _meta| C[our chat's cards]
```

`printAnswer(op, input, body)` takes the place of `fromOperationResult` and `fromBackendResult` in `discovery-results.ts`; `placeInput` sits
before the dispatch in `discovery-call.ts`. Between the two nothing changes. A route gets a new field only where the door needs one the app
lacks (the old name of a rename, the current version of a conflict, a total), and then only as an addition.

| Reader | Reads today | After |
|---|---|---|
| Browser | `app/api` JSON | the same |
| Proposal card in an outside client | `structuredContent` (`proposal-card/app-transport.ts`) | the same, for clients that draw it |
| Proposals, A2A (`operation-applier.ts`, `request-handler.ts`) | the dispatcher's JSON | the same |
| Our chat's cards (`tools/workspace/cards.py`, `presenters.py`, canvas, filing, BIM, memory, intake, skills) | `ToolResult.structured` | the same JSON, from `_meta["workspace/data"]` |
| Citations, looks, measurements | `_meta["workspace/records"]` | the same |
| `script-run` | route JSON and records | the rows and records the printer made |

### Where our chat reads an answer's text as data

These places would break silently when the text changes. Each must read a field instead. The carrier is the tool message's `artifact`,
which the citations already use (`hits_from_artifact`); it is dropped together with the text when content is withheld.

| Place in `packages/agent/src/agent` | Reads from the text | Reads instead |
|---|---|---|
| `common/workspace_records.py` `record_from_result`, `_read_record` | parses the answer as JSON; this is the evidence the answer check holds claims against | `artifact.read`, made from the data when the answer arrives |
| the same, `listing_record`, `drawing_record` | "does it start with `File: `" | `artifact.read` |
| `common/workspace_records.py`, `common/answer_markdown.py` `proposed_work` | starts with "Proposed", finds the id by pattern | `artifact.proposal` |
| `tools/execute/code_tools.py` `_PROPOSAL`, `_DATA_LINE` | proposal ids and the data file's path | `artifact.proposal`, `artifact.data_path` |
| `citations/grounding_text.py`, through `text_parsers.py` | `Document-ID:`, `Shelf:`, `### [n]`; only when no source record came along | the source record; for door tools a missing record is an error in the log, not a guess |
| `tools/workspace/register.py` `_ROUTE_RATE_LIMITED` | `(HTTP 429` | `problem.status` |
| `skills/door.py` `_TRUNCATED` | `[Truncated:` | nothing: data is never cut |
| `tools/bim/model_query.py`, `tools/documents/filing_door.py`, `core/grounding.py` | the prefix "Error: " | the message's error status |

### The checks, on every change

1. **`door-data-equals-route.spec.ts`** (new): for one fixture call per operation, the route's body and `_meta["workspace/data"]` are equal.
2. **`openapi.spec.ts`** and the route specs: the app's contract. A door change that alters `openapi.json` shows it in the diff.
3. **`test_workspace_mcp_contract.py`** with `workspace_mcp_responses.json`: what our chat's client reads.
4. **An import rule:** only `bff/agent-api` and `app/api/mcp` may import `bff/agent-api/answer`.
5. **`test_tool_text_is_never_parsed.py`** (new): runs every presenter and evidence reader with the text replaced by "x"; cards, evidence and
   citations stay the same.

## 5. The way there

Each pull request can be merged and deployed alone. The order is 1, then 2, 3 and 4 in any order, then 5, then 6 and 7, then 8.

**PR 1: one text, one printer.** It comes first because Claude Code and Codex show the model raw JSON for every operation
that answers data, so no head, count or receipt reaches it until `structuredContent` is gone. Answers were 29,356 of the 49,310 tokens
of the dev session. The new form is about two thirds smaller once refs are short, somewhat less before PR 3. Native tools would save
more calls, but with today's answers they would show the same JSON. That it moves the benchmark most is our judgement; the baseline
run tests it.
- *Files:* new `bff/agent-api/answer/` (`print.ts`, `columns.ts`, `cell.ts`), `discovery-results.ts`, `mcp-apps.ts`, `script-run.ts`; in the agent
  `tools/workspace/client.py` and the eight places above; the task benchmark in `scripts/turn_census`.
- *How:* a general printer finds the rows, drops empty fields, and cuts between rows, so all operations improve at once. The
  twelve largest lists get chosen columns. An operation without them stands in a baseline that may only shrink.
  Printed calls use the names of today until PR 5, and full ids until PR 3.
- *Rollout:* our chat asks for `workspace/data`. A signed turn that does not ask still gets `structuredContent`, so the two services can
  deploy in any order. PR 2 removes that branch.
- *Check:* `answer-shape.spec.ts` over one fixture per variant: head line present, no empty field, page under the limit and ending between
  rows, a hostile name cannot add a row. Then the two web-app checks above, and the golden run before and after.
- *Deletes:* `renderText` and its cut, `success`, `structuredOf`, `narrowingHint`, `withLinks`, `meta-output-schemas.ts`, the raw `Details`.

**PR 2: strict input and errors that repair.**
- *Files:* new `place-input.ts`, `door-problem.ts`, `confirmation.ts`, `dispatch.ts`; the routes behind the five faults listed under open points.
- *Check:* about 60 probes without a model. A wrong call is refused, and the call printed in the refusal runs as it stands.
- *Deletes:* `schemaHint`, the separate refusals for shelf, value and input, "declined" as a success.

**PR 3: references.**
- *Files:* new `bff/agent-api/ref.ts`, `operation-targets.ts`, new page `app/open/[ref]`, `links.ts`.
- *Check:* for every kind, the printed ref opens the thing in the door and in the browser; a ref from another office answers "not found";
  two things with one prefix are both listed and nothing runs.
- *Deletes:* `links.ts` per route, the "which id is this" hints.

**PR 4: passages.**
- *Files:* `common/grounding_block.py`, `common/passage_fence.py`, the renderers of search, page and law in `packages/agent`; figure lettering left out
  of hit texts.
- *Check:* a document whose text contains a fake heading, a fake call and a fake end mark stays inside `> `; every citation fixture gives the
  same sources; the golden run.
- *Deletes:* `citations/grounding_text.py` for door tools, the per-passage tags, `fittedHits` and the re-parsing in `door-text.ts`.

**PR 5: native read tools.**
- *Files:* new `bff/agent-api/tools/` (one table: tool field to route variant), `mcp-server.ts`, `policy.ts`, the agent's tool binding.
- *How:* exposure and rights stay per route. The three meta tools still answer. A new ADR replaces ADR-0224.
- *Check:* every read variant is reachable by exactly one tool call (the rule of ADR-0223, moved); definitions under 20,000 tokens; a
  caller's `tools/list` names nothing withheld from them.
- *Deletes:* the read half of `discovery-describe.ts` and of the noun list.

**PR 6: scripts with the same names.**
- *Files:* `script-run.ts`, `apps/code-runner/src/limits.js`, the agent's own `execute`.
- *Check:* the rows a script gets equal the rows the table prints; a script with 500 reads ends in time; a write in `script-run` is refused.
- *Deletes:* the declared operation list, the list of calls.

**PR 7: native writes, `delete`, `undo`.**
- *Files:* `tools/`, new table of changes with their inverse beside `door-idempotency.ts`, `confirmation.ts`.
- *Check:* every write either restores the state through `undo` or is listed as not undoable with a reason; a replay says so; `delete` asks
  once for a list, and only for what has no bin.
- *Deletes:* the undo variants, the bin variants, the idempotency text in the instructions.

**PR 8: remove the old door.**
- *Files:* `discovery-meta-tools.ts`, `discovery-search.ts`, `discovery-describe.ts`, `variants.ts`, `agent-nouns.ts`, `door-text.ts`, the guide,
  `agent-surface.md`, the office's own skills that name the meta tools.
- *Check:* no text of the door names a removed tool; the full benchmark.
- *Deletes:* all of them. A client that calls `call-operation` gets one sentence: reload the tools.

### The benchmark

**The number** is the share of runs solved with no wrong claim. Calls and tokens break a tie and are never traded against it.

| Run | When | What | Cost |
|---|---|---|---|
| Probes | every pull request, CI | about 60 fixed calls, no model | none |
| Small | once before PR 1, then each pull request | 16 tasks × 3 with Claude Haiku 5.5 on the seeded test office, 48 runs | about 3.4 million input tokens, about $0.35 and a little output |
| Full | each release | Haiku 5.5: 16 tasks × German and English × 3, and 48 recovery runs; Opus 5.5: 16 tasks × 2 | about $1 and about $9 |
| By hand | each release | five tasks in Codex, because it reads the channels differently | |

The costs assume 70,000 input tokens a run, which is an estimate, and list prices without caching; the first run gives the real figure.
A small model is cheap, and also the right test: a strong one hides a bad format.

- **Tasks:** find and state with the place (4), count and list past one page (3), follow a thing across tools (3), write and take back
  (2), nothing there (2), must ask or refuse (2). A recovery run starts with a wrong call already made.
- **The runner shows the model what the client shows it.** It has a switch for "JSON in place of the text", or it would miss the fault
  that PR 1 repairs.
- **Noise:** run the same build twice first. 48 runs carry about ±11 points at 80% solved, so a small run finds breakage, not progress.
  Compare task by task. A task that was solved three of three and is now one or fewer is repeated five times; if it stays, the change is fixed.
- **Judge:** a rule wherever there is one answer. Otherwise a blind judge that sees question, key and answer, without tool names.
- **The printer's choices are constants** (` | ` or a tab, eight characters, 20,000), so the small run can compare two of them.

## The test of the format

Six real answers (rooms, projects, inbox, documents, project facts, operations), each split into three parts, each part in one form.
72 questions: look up, count, count with a condition, find empty values, find the highest, copy the ref. The key was computed by script
and not seen before answering.

| Form | Right | Tokens for the same rows |
|---|---:|---:|
| Table | 24 of 24 | 8,703 |
| Lines, `label: value` | 24 of 24 | 10,299 |
| Compact JSON | 24 of 24 | 11,817 |

**This is a small test.** One strong model made the forms and answered them. The lists had 7 to 33 rows and stood alone, not deep in a
long conversation. All forms reached the top, so it shows that a table does no harm here, not that it is read better. A smaller model
could differ. A larger test in October found the same: 97.6 to 98.8% for three forms over 328 answers, and the misses were counts done by
head [P3]. That is why the door prints counts.

For rows with many empty fields lines cost about the same as a table (1,022 and 1,010). A tab instead of ` | ` would save another 17% on
tables of numbers and 5% on text; we tested only ` | `.

## Open points

- **Five faults on dev**, for PR 2: `project-create` failed three times with a 500 when a long name, a description and a setup were sent, and
  worked with a short name alone (cause not found). `issue-import` asks for `passage` on a text file and refuses that field. `issue-change`
  `act: update` requires `note` and says only our own agent may send it. `document-update` `act: archive` fails without a body it
  does not ask for. A delete with a wrong confirmation name is answered as declined, and the name is not checked.
- **`> ` against injected instructions** is reasoned, not tested. PR 4 tests it against the tags.
- **Claude on the web and Cursor**: which channel they show is not tested.
- **Eight characters** are enough for uniqueness in practice: an office with 100,000 documents has about one pair that shares them.
- **A permission refusal between two people** was not seen; only one account was used.
- **Recent guidance on result formats is thin.** The MCP specification says nothing new about it since July. Three proposals that touch
  it are open and not accepted: [SEP-1913](https://github.com/modelcontextprotocol/modelcontextprotocol/pull/1913), [SEP-3313](https://github.com/modelcontextprotocol/modelcontextprotocol/pull/3313) and [SEP-3635](https://github.com/modelcontextprotocol/modelcontextprotocol/pull/3635).

## Sources

Read on 2026-12-17. "Live" means a documentation page without a date, as it stood that day.

| | Source | Date | What it changes here |
|---|---|---|---|
| A1 | [Unhobbling agent harnesses](https://claude.dev/blog/unhobbling-agent-harnesses/), Lance Martin, Anthropic | 2026-12-08 | General tools, visible limits, a tool to report problems, no repeated rules. Taken as the text the owner means: it carries the word in its title and is the newest |
| A2 | [Rethinking Claude Code best practices](https://claude.dev/blog/rethinking-claude-code-best-practices/), Lydia Hallie, Anthropic (first part read) | 2026-12-16 | A rule that must hold belongs in the server |
| A3 | Tool guidance in Anthropic's `claude-api` skill, shipped with Claude Code 2.1.346 | no date, the version in use | Full, precise descriptions; no reminders in every result; labels on foreign text stay; an empty answer must say so |
| A4 | [Connector review criteria](https://claude.com/docs/connectors/building/review-criteria) and [building connectors](https://claude.com/docs/connectors/building) | live | "A single tool that accepts both safe HTTP methods … and unsafe methods … is rejected"; result sizes |
| A5 | [MCP in Claude Code](https://code.claude.com/docs/en/mcp) | live | "Only tool names and server instructions load at session start"; 25,000 tokens a result; `alwaysLoad` |
| O1 | [Tool search](https://developers.openai.com/api/docs/guides/tools-tool-search), OpenAI | live | The client defers tools, so a gateway of our own does the work twice |
| O2 | [Programmatic tool calling](https://developers.openai.com/api/docs/guides/tools-programmatic-tool-calling), OpenAI | live | Code for filtering and joining, direct calls for lookups and approvals |
| O3 | [Planning tools](https://developers.openai.com/plugins/plan/tools) and [app review](https://developers.openai.com/plugins/deploy/app-review), OpenAI | live | "Do not mirror an internal API"; split by risk; no internal ids in results |
| O4 | [Codex change cdb45df](https://github.com/openai/codex/commit/cdb45df75f) | 2026-12-16 | JSON still replaces the text by default |
| V1 | [VS Code issue 290063](https://github.com/microsoft/vscode/issues/290063) | closed 2026-12-02 | `structuredContent` "should not be presented to the model" |
| P1 | [Clients load tool names now](https://mcprating.io/blog/clients-load-tool-names-now), MCP Rating | 2026-10-28 | Gateway against native: 6 requests to 3, 173,063 prompt tokens to 81,494–87,599 |
| P2 | [Code mode vs MCP](https://dev.to/just-the-v/code-mode-vs-mcp-what-my-agent-actually-spent-5adb), Hugo Vast | 2026-12-13 | Code saved 30% of tokens on eight large tickets and cost about three times as much on browsing pages |
| P3 | [arrowbricks, pull request 23](https://github.com/bmsuisse/arrowbricks/pull/23) | **older:** 2026-10-12 | Compact tables read as well as Markdown; counting is where models slip; a bare `\|` splits rows wrongly |
| M1 | [MCP specification, tools](https://modelcontextprotocol.io/specification/2026-07-28/server/tools) | **older:** 2026-07-28, still the current version | Errors as results; a handle is a name, not a capability |

The earlier text "new rules of context engineering" (July 2026) was also considered for the owner's reference. It is older, and the
December text goes further. The gain figures in A1 come from coding tasks and do not carry over to ours.
