# Document Ingestion Pipeline

End-to-end flow from file upload to vector search, step by step.

The file service (`apps/files`) stores every file and reads every file kind. The
web app stores the bytes there, declares the document, and hears its state back;
it holds no object store client and starts no ingest job. An IFC model is the one
exception in the web app: the `bim_extract` job extracts it, and its digest is
what gets declared, at the priority the read of the model was asked at.

---

## Overview

```
Browser                 Web app (BFF)                    File service                 Object store   Search index
   │                         │                                │                            │              │
   │  POST /api/documents/   │                                │                            │              │
   │  upload (multipart)     │                                │                            │              │
   ├───────────────────────► │  files.upload (file id, home,  │                            │              │
   │                         │  quota as limit)               │                            │              │
   │                         │ ─────────────────────────────► │  store the bytes           │              │
   │                         │ ◄───────────────────────────── │ ─────────────────────────► │              │
   │                         │  sha256, size                  │                            │              │
   │                         │                                │                            │              │
   │                         │  INSERT documents + version    │                            │              │
   │                         │  (status uploaded, file id)    │                            │              │
   │                         │                                │                            │              │
   │                         │  declare (PUT /v1/documents)   │                            │              │
   │                         │ ─────────────────────────────► │                            │              │
   │  {documentId,           │ ◄───────────────────────────── │                            │              │
   │   status: "uploaded"}   │  the document's state          │                            │              │
   │ ◄───────────────────────┤                                │  read, screen, embed       │              │
   │                         │                                │ ───────────────────────────────────────► │
   │                         │  POST /api/internal/files/     │                            │              │
   │                         │  changed (state, revision)     │                            │              │
   │                         │ ◄───────────────────────────── │                            │              │
   │  shelf.changed (live)   │  UPDATE documents.status       │                            │              │
   │ ◄───────────────────────┤                                │                            │              │
```

---

## Step 1: Upload (`FileUploadZone` + `useFileUpload`)

**Frontend files**:
- `apps/workspace/ui/features/documents/components/FileUploadZone.tsx`
- `apps/workspace/ui/features/documents/hooks/use-file-upload.ts`
- `apps/workspace/ui/features/documents/orchestrator.ts`

The user selects files via the `FileUploadZone` (drag-and-drop or click-to-browse). The `useFileUpload` hook:

1. Validates files against configured limits (`FILE_UPLOAD_ACCEPTED_TYPES`, `FILE_UPLOAD_MAX_SIZE_MB`, `FILE_UPLOAD_MAX_FILE_COUNT`)
2. Checks for duplicate filenames in the current session
3. Creates `TrackedFile` entries in the Zustand store (status: `uploading`)
4. POSTs each file as `multipart/form-data` to `/api/documents/upload` with `projectId` + `file`, and takes the row's status from the answer (`trackedStatusOfRow`): a file read before, failed at once or held shows that at once
5. Follows every file still being read (`watchDocuments`): the listing's `inFlight` tells the tray row whether the file service has it `queued`, is `reading` it (and whether search already finds it, `findable`), or is `waiting` for a service with the reason and the time it tries again; the row settles when the row does. A chat session's upload is followed by polling the session's documents instead

---

## Step 2: BFF Upload Route

**File**: `apps/workspace/app/api/documents/upload/route.ts`

```typescript
POST /api/documents/upload
Content-Type: multipart/form-data
Body: { projectId: string, file: File }
```

1. **Auth check** — `requireAuthorizedSession()` + `requireProjectAccess(session, projectId, 'project:edit')`
2. **Admit the upload** — `prepareUpload` in `bff/documents/shelf-upload.ts`: write access to the shelf and the folder, the file-type allow-list, the size cap and the storage quota (`admitUpload`), the upload batch, and `revisionOf` (`resolveRevisionOf`: write access to the older document, same shelf and collection, active, past screening, person-uploaded; a name the older document holds in the same folder is a version and ignores it)
3. **Store the bytes in the file service** — `storeFile` in `bff/storage/admission.ts` calls `files.upload` with a new file id, the home of the shelf (`homeOf`: `project.<id>`, `office`, `personal.<user>`, `chat.<id>`) and the organization's quota as `limit`, so the service refuses an upload that would pass the quota (`507`) in the same step that stores it. A copy of a file already stored is `files.copy`, which sends no byte. The answer carries the size and the SHA-256 the service measured; the row takes both from it
4. **Decide the name** — `destinationFor`: a free name is a new document; a name the folder holds follows `onConflict`, and bytes the holder already has and can be read (`content_hash` equal to the hash the service answered) are `unchanged`. A file stored for an upload that ends `unchanged`, `skipped` or refused is forgotten (`files.forgetFile`). `onConflict: skip` onto a held name is decided before a byte is sent
5. **Write the row** — `admitDocument` inserts the `documents` row with `status: 'uploaded'`, storing `documentId`, `organizationId`, `projectId`, `createdBy`, `filename`, `fileId`, `collectionName`, `fileSize`, `contentType`, `contentHash`; a replacement points the existing row at the new file (`replaceDocumentFile`). What the upload dialog chose (document type, `revisionOf`, mail thread facts) is kept on the row as `metadata.filingChoice`. Bytes first, row second: when the row cannot be written the file is forgotten
6. **Record the version** — `recordUploadedVersionOrForget` writes the published version naming the same file id; a document deleted in between answers `409` `deleted_during_upload` and its file is forgotten
7. **Declare the document** — `declareDocuments(organizationId, [documentId])` (`bff/files/declaration.ts`) tells the file service the document exists and what it holds; the service decides what is read and reports each stage back. The upload route starts no ingest job itself
8. **Return response** — `{ documentId, status, filename }`, where `status` is the row's status after the declaration (`answeredStatusOf`: `pending` once the service took it, `completed` for bytes it had read, `failed` or `quarantined` when it said so at once, `uploaded` when the declaration did not go through), with `unchanged` or `skipped` and `existingDocumentId` when the upload left an existing document alone

### Office files

Word, presentation and spreadsheet files are stored and declared like any other
file. The file service reads them itself and makes their PDF form; the web app
queues no conversion and calls no converter. A reader who asks for the PDF form
of such a file gets it from the service (`files.link` with `form: 'pdf'`).

A workbook (`xlsx`, `xlsm`) is read from its cells. Its parts are first copied
under local ZIP headers written from the central directory (`read/kind/sheet.rs`):
calamine refuses a part whose local header differs from the directory in any
field, the modified time included, and some exporters write the save time only
into the local headers, which Excel and LibreOffice read without complaint.

---

## Step 3: Declaration

**File**: `apps/workspace/bff/files/declaration.ts` (`declareDocuments`)

A declaration tells the file service that a document exists, which file it
holds, and what is wanted of it. It is sent after every change that matters to
the service: an upload, a new version, a move or rename, an archive or restore,
a re-read, a stop.

For each document the web app sends (`FilesDeclaredAs`):

| Field | What it is |
|---|---|
| `id` | The document id |
| `file` | The file to read: the document's file, the published version's file for a document the agent wrote, or the digest of an IFC model |
| `scope`, `name`, `folder` | The collection, the file name and the folder path the passages are filed under. The name goes without control characters (`\p{Cc}`), which the service refuses in a name, so a stored name holding one is still read |
| `wanted` | `searchable`, or `kept` for a document that must not be in the index: archived, in the bin, a BCF file, an agent's document with no published version, a text held by the office's licence guard, a read a person stopped |
| `round` | A counter that grows by one when a person asks for the file to be read again |
| `reading.priority` | `normal`, or `bulk` for work nobody waits on (a folder upload, a mail import, „Alle erneut lesen“, the organization's re-read of failed documents, the copy job, the sweep). An IFC model's `bim_extract` job carries the priority in its payload, and the digest is declared at it |
| `reading.facts` | What the reader needs to know and cannot find in the bytes: the office shelf's licence mark, the project's facts, whether it is filed mail, who wrote an agent's document |
| `reading.screening` | The organization's upload screening policy, or `off`; `released` with the sha256 of the declared `file` once a reviewer released the bytes the document holds. The service checks that sha256 against the file it is declared with, so a released IFC model names its digest's, which the web app asks the service for (`releasedSha256Of` in `bff/files/declaration.ts`) |

The service refuses (`400`) a scope without an office prefix (`proj_`,
`office_shelf_`, `archiv_`, `personal_`, `s_`) from any organization but
`platform`: such a scope lands in the shared corpus every office reads.

A document whose status is `quarantined` is not declared: only a reviewer's
release or a re-screen moves it, and both set it to `uploaded` first.

A document whose row names no file is not declared either: its bytes never
reached the file service (`documents.file_id` is NULL on a row from before the
switch whose object the copy job found gone, `adopt-stored.ts`). The copy job
fails the row `bytes_missing`, then clears the key: a run that stops between
the two leaves the key to the next run, which finds the row failed already and
announces nothing twice (migration 0312 for the rows an earlier run left). The
list says „Die gespeicherte Datei dieses Dokuments
fehlt. Bitte laden Sie sie erneut hoch.“, and every read of its bytes answers
`410 FILE_MISSING` ([`bff-routes.md`](../api/bff-routes.md)). Such a row is
failed `deterministic` and not retryable (migration 0313 for the rows failed
before), so „Erneut lesen“ is not offered; uploading the file again is.

Before sending, the web app writes on the row which file, round and content hash
it declared (`metadata.filesFile`, `filesRound`, `ingestContentHash`;
`stampDeclarations`). A state that comes back for another file is ignored, so an
answer about an older version cannot settle a newer one.

A declaration that would start a read is refused when the organization's
ingestion allowance of the month is spent: the row fails with
`INGEST_ALLOWANCE_SPENT_MESSAGE` and nothing is sent.

The answer to a declaration is the document's state, applied like any pushed
state (Step 5). A told document carries its declaration back with the screening
named only by its kind (`reading.screening.check`), never the office's terms.

### When a declaration fails

The file service answers everything outside 2xx as a `Refused`; a request its
contract does not allow (a body, path or query it cannot read) is `bad_request`.
When it refuses a batch, the web app declares the documents one at a time: one
refused `no_such_file` fails `bytes_missing`, one refused `bad_request` fails
`refused` and is logged with the service's message, and the others are read.

Every row the web app fails on its own word, without a read (no file, a
refusal, the allowance spent, a failed IFC extraction, the copy job), goes
through `markFailed` (`documents/repository/failing.ts`), which announces
it as `document_ingest_finished` with `settled_by` naming where it was found
(`declaration`, `extraction`, `sweep`, `copy_job`), as the reading path
announces the rows the service settles. The `bytes_missing` incident row reads
both ([`metrics.md`](../observability/metrics.md#health-rows-for-the-file-service)).
An answer outside 2xx that is no `Refused` is a 5xx the caller may retry
(`503 FILES_UNAVAILABLE` with `Retry-After`) or, for a 4xx, a broken contract
(`FilesContractBroken`): an internal error logged with its status and body,
never reported as the service being unavailable.
A call that gets no answer at all is `FilesUnreachable`, with the route and
the reason: the socket's code (`ECONNREFUSED`, `ENOTFOUND`, `UND_ERR_SOCKET`)
or `TIMEOUT` when the route's patience (`FILES_PATIENCE_MS` in
`bff/files/client.ts`) ran out. The API wrapper answers it
`503 FILES_UNREACHABLE` with `Retry-After` and logs one
`[files] file service unreachable (<reason>) route=<route> requestId=…` line,
before it asks whether the database is down, so a file service that is gone is
never reported as the database. A call the caller aborted, or a `fetch` that
failed for no transport reason (a bad URL), passes on unchanged.

The bytes are stored and the row is written before the declaration, so a failed
declaration loses nothing. The upload answers `uploaded` for that row; the
error is logged (`leftToTheSweep`), and the sweep of unsettled documents
declares the document (below). A document the agent filed stays `stored` and is declared by
its next declaration.

### The sweep of unsettled documents

**File**: `apps/workspace/bff/documents/stale-pending.ts` (`reconcileStalePending`),
run every minute by the Hatchet task `reconcile-background-work`.

Rows at `uploaded`, `pending` or `processing` for more than five minutes with no
background job of their own are asked about (`files.states`), 200 at a time. A
state the service knows is applied. A document the service does not know was
never declared, and is declared now at `bulk` priority. This is what makes a
lost push or a failed declaration cost minutes and never strand a row.

---

## Step 4: The file service reads and indexes

**Code**: `apps/files` (its guide: `apps/files/AGENTS.md`)

The service decides what is read and when. It screens the text against the
declared policy before the first model call, reads the file by its kind, and
writes the passages to the search index. A document moves through these states,
each with a `revision` that only grows. Every revision is drawn from one sequence
(`files.revision`), so a document forgotten and declared again under the same id
starts its new life above every revision of the old one, even after the old
life's tombstone was told and deleted. A change takes `files.next_revision(revision)`,
the larger of the next sequence value and the row's revision plus one, so a
revision a replica of the last release wrote during a rollout is passed too:

| State | Meaning |
|---|---|
| `queued` | Declared, waiting for a reader |
| `reading` | Being read |
| `waiting` | Stopped for now, with a reason (`store_unreachable`, `index_unreachable`, `database_unreachable`, `provider_busy`, `provider_refused_payment`, `converter_unreachable`) and the time it tries again. Once one read finds a service down, the others wait for it without fetching their file until a pause ends (15 s, doubling to 15 min while it stays down) |
| `searchable` | Read and in the index, with page and passage counts, the screening result and what reading learned |
| `kept` | Stored and deliberately not in the index |
| `held` | The screening stopped it; the verdict says why |
| `failed` | Not read, with one of `encrypted`, `unreadable`, `unsupported`, `bytes_missing`, `refused`, `crashed`, `gave_up` (it waited more than a day) |

A read stores each page a model answered as the answer comes, so a crash or a
deploy costs at most the pages still being asked. A pod asked to stop claims
nothing more and gives back what it is reading without counting an attempt, so
a deploy never makes a read `crashed`.

A PDF page's own text is what its fonts map each glyph to, less any control
character: a glyph a font maps to nothing but control characters (`U+0000`,
`U+0003`) counts as unmapped like one it maps to nothing, so a page of such
glyphs goes to the model to be transcribed, and no page text holds a character
Postgres refuses.

Postgres `text` and `jsonb` cannot hold `U+0000` at all, whatever a text came
from: a model's answer, a spreadsheet cell, a mail body, a title block. The file
service drops it where it writes: every free text and every JSON value it binds
(page texts and reads, a document's name, folder and reading, what a read
learned, its progress, a screening verdict, a booked model call) goes through
`TextWithoutNul` or `JsonWithoutNul` in `storage/db/without_nul.rs`. A `NUL`
never fails a read; the text is kept without it. Identifiers are not touched:
an office, home or scope is a plain name, and an object key is minted by the
service or refused with a control character where it is adopted.

A document is findable long before it is `searchable`. Its text goes into the
index first, in batches (16 passages, then 64 at a time), and the first batch
raises `searchable_passages` above 0 and is pushed at once. Everything slower
streams in after it while the state stays `reading`:

- Every page that is not plain text is drawn once and looked at by the decision
  model; a page whose look asks for it is described or transcribed as soon as
  its own look returns, at most `FILES_PAGES_AT_ONCE` pages of one file at a time,
  each once there is [memory](#memory) for it.
  A busy provider halves that number for the file and the page is asked again
  later; the file's other pages go on.
- A page is plain text when its text layer reads, it shows no picture and fewer
  than 1,500 line segments, and its text names no drawing. A picture counts when
  any part of it shows on the page, cropped by a clip or reaching past the page
  edge. Text names a drawing with a sheet number (*Plan-Nr.*) or with a view title
  (*Grundriss*, *Schnitt*, *Ansicht*, *Detail*) and a scale or *nicht maßstäblich*,
  each on a line of at most eight words.
- A page the look calls a drawing or a photo is described, and so is any page it
  is at least 0.8 sure must be looked at. A page of text is transcribed when its
  own text is garbled, or when its only lettering is in a picture at least
  1,000 px on its long side; below that the picture is described, not copied out
  line by line. Without a decision model
  the same rules settle the page, and linework or a text naming a drawing is
  described.
- A floor plan's storey comes from its own text first: a *Geschoss* field, a plan
  title (*Grundriss EG*), or a line that is only a storey (*Hochparterre*). Two
  different storeys name none. Without one, the look's answer counts from 0.8.
- A described drawing's passages go into the index as each description returns.
- The document's summary of a file whose every page is plain text is asked
  for as soon as the file is open; any other file's waits for its pages.
- `progress` says how far the read has come: `drawings` (pages to describe),
  `drawings_read`, and `summary_pending`. It is pushed as it changes, at most
  about once a second per document, and is `null` once the document settles.

### What a read again asks

A read keeps each page's answers (`files.page.read`), and reading the same file
again („Erneut lesen“, a project's re-index, a read taken up after a crash or a
deploy) starts from them, so a page whose answers are still current costs no
model call. Each answer is kept with the version of the step that gave it
(`versions`), and a read asks again exactly the answers an older version gave:

| Step | Version | Raise it when |
|---|---|---|
| Look: the decision model's answer and the rules that judge it (plain text or not, the picture count, the storey, which reading a page gets) | `look::VERSION` | the question, the picture it is sent, or a rule that routes a page or names its storey changes |
| Transcribe | `transcribe::VERSION` | its prompt or the picture it is sent changes |
| Describe | `describe::VERSION` | its prompt, the shape it asks for, or the picture it is sent changes |

- What the rules settle (a page of plain text, the printed title block, a
  storey its own text names) is worked out again on every read, at no cost.
- A look the model gave is kept while its version is the current one; an older
  one is asked again (about USD 0.00006 a page).
- A transcript or a description is kept while its version is current and the
  page's look still asks for it. An answer the look no longer asks for is
  dropped, and a page the look now routes to a reading is asked for it (a
  description about USD 0.0007 a page).
- An answer stored without a version counts as version 0, older than any raised
  version. A page that was not read (a failed answer, over the cap, not
  drawable) is tried again.
- The passages are cut from the pages as they now read. A passage whose text and
  header the index already holds for this file, name and `CUT_VERSION` keeps its
  vector, so only a passage that changed is embedded again.
- The document's summary is asked again on every read.

Each step's prompt and rule constants are pinned with its version in a unit test
(`*_pinned_with_the_version_a_read_again_compares`), which fails on a change
until the version is raised, or, when the answers already stored stay right, the
digest is pinned again. The look's pin also holds what its rules decide for a
table of pages and answers, so a change to the code that judges them moves it too.

### Memory

**Code**: `apps/files/memory`, `apps/files/reader/src/footprint.rs`

The service fits its work to its pod's memory, whatever mix of files a bulk
read brings. At start it reads its limit from its cgroup (`memory.max`, or
`memory.limit_in_bytes` under cgroup v1; the machine's memory outside a
container) and shares it out: the file bytes get `FILES_MAX_BYTES`, a quarter
stays in reserve for what nothing claims (the runtime, open connections, the
allocator's slack), and the rest is the room for reading and drawing pages.
`memory is shared out` in the log at start names each share.

Work claims room by the bytes it will hold, not by a count, and waits for it
before it starts, in arrival order:

- Opening a PDF claims what reading its text takes: the content it keeps
  decompressed (`KEPT_CONTENT`) and the largest page's content stream.
- A page is measured before it is drawn: its content is interpreted without
  drawing, and the footprint counts its paths and glyphs by height on the page,
  each embedded picture by its pixels and how it decodes (a JPEG to its
  components, a JPEG 2000 or progressive JPEG with its coefficients, a 1-bit
  scan unpacked to a byte a pixel, a colour key with every sample unpacked
  to two bytes and a mask beside them), and its soft masks. A page whose content
  would hold more than 48 MiB of drawing state at once is drawn in up to 64
  horizontal bands, each from the same parsed page; the renderer skips what
  lies outside a band. Drawing then claims the worst band, the pictures it
  meets and the drawn page.
- An uploaded picture is held as its bytes until it is drawn. A grey or RGB
  JPEG is decoded straight to a half, a quarter or an eighth of its width when
  that still covers the size it is drawn at; any other picture is decoded whole
  and claims that.
- A grey or RGB baseline JPEG embedded in a PDF is shrunk the same way before
  the page is drawn, as the renderer decodes every picture whole, and further
  until it holds at most 2^25 pixels however large it is drawn (an orthophoto
  drawn metres wide behind a site plan shows a small window of itself, blurred
  rather than decoded whole). The drawing works from a copy of the file in
  which that picture's bytes are replaced by the smaller JPEG, and claims the
  copy and the shrinking. A picture with its own soft mask, an indexed colour
  space or decode parameters is decoded whole.
- A page drawn for the models keeps four times its JPEGs claimed until the
  model has answered.

A claim larger than the whole room waits until the room is empty and then runs
alone: no page is skipped for its size. At most one claim per CPU works at
once. While the room holds any claim, a new one also waits while the cgroup's
working set (`memory.current` less inactive file pages) is above seven eighths
of the limit, so memory no claim counts still cannot push the pod over.

What a footprint does not bound is a single embedded picture larger than the
pod that cannot be shrunk: a progressive or CMYK JPEG, a JPEG 2000 or a
compressed bitmap of well over 100 million pixels inside a PDF runs alone and
needs its decoded size. `reader/tests/peaks.rs` and `memory/tests` measure peak memory for
the worst pages and a bulk read at full concurrency on every pull request.

The service keeps the system allocator. On that bulk read every allocator
`memory/tests/resident_*.rs` measures peaks below a third of the pod; jemalloc's
peak is the lowest, about a tenth lower, and its read takes about a tenth
longer; mimalloc's peak is the highest. The system allocator keeps what it
freed for the next read rather than handing it back, which the reserve covers.

### How a read is cut into passages

**Code**: `apps/files/passages`

A law text is cut by its numbered clauses, an office document by its headings
(sections), a page without either whole; a captioned table is its own passage
under its caption, a drawing region one passage each. A table without a caption
belongs to the clause or section it stands in: it carries that `clause_id` and
path and follows its text. Above the first clause it belongs to none and opens
with „[TABLE from page n]“. A word broken at a line end inside a cell is joined. The footnotes that close a
table („(6) Laubhölzer … sind zulässig;“, a row whose other cells are empty) stand under it as lines, in every
part they fall in. Values stacked in two or more cells of one row, one of them a placeholder („1“ over „--“
beside „--“ over „je ≤ 400“), are rows of their own; stacked values without a placeholder („REI 30“ over
„EI 30“) stay one row and read „REI 30 / EI 30“: a line under another is a value of its own when both open
with a number, a comparison sign or a class („REI“, „A2“, „E 30-C“), the upper one does not run on („und“,
„mit“, a comma, a lowercase word that is no unit), and the lower one would have fit beside the upper one or
both are values alone (`reader/src/stack.rs`); a line set lower for want of room stays joined by a space. A
value cell that spans several columns of a body row (Tabelle 2b 10 Außentreppen, across the four GK 5
columns) stands in each of them, when the row has its label and the grid has one row with a value of its own
in every column; a form drawn on a fine grid, a heading across the row, a row without a label and a group
heading that starts in the label columns („4 | Wände und Türen“ in Tabelle 5, where the header's first cell
spans the number and the name) keep it in the first column it covers (`tables::spread`, `label_width`). A label cell that stacks sub-items, each opening with
its number or a dash („1.2.1 Gesamtsystem oder“, „1.2.2 Einzelkomponenten“, „- Außenschicht“), is a row per
sub-item: each value line goes to the sub-item whose lines it stands beside, so „B-d1 (1)“ and „A2-d1 (2)“
land in the rows of Gesamtsystem and Außenschicht; a value line between two sub-items keeps the row whole
(`cell::banded`). A row the PDF draws without the column rules of the rows above it, one cell from the first
column to the last, takes its text apart at those columns when no word crosses a column edge (`tables::parted`:
Tabelle 1a 1.3 Vorhangfassaden); a sentence or a heading across the row stays in its first cell. A column rule the PDF draws in pieces, with a gap beside a
line that spans the row and no rule across at either end, is one rule (`tables::bridged`), so the values
under it stay in their columns. A lowered run („fl“ in „Cfl-s1“, „ROOF“ in „BROOF“) reads in its line even
when a raised footnote number („(6)“) stands beside it (`text::risen`). A small „2“ or „3“ raised right
behind a unit („m“, „cm“, „mm“, „dm“, „km“) reads as its power, „1.200 m²“, in text and in drawings
(`text::Piece::powers`); after any other word a raised digit stays a plain digit. An explanatory note with
five or more „Zu Punkt 7.8.11: …“ headings is cut by those headings, each passage
named by the Punkt it explains; a heading that names several Punkte („Zu den Punkten 7.8.12 und 7.8.13“, „7.8.7 bis 7.8.10“, a comma list, „sowie“) keeps the first as `clause_id` and lists every one in `clause_ids` (a range expands to its members at the same depth, at most 60), which `read_passage` matches beside `clause_id` and the header of the embedded text names. Lines that repeat at the top or bottom margin of most pages (a document header, „Seite 57 von 59“, a document number, digits ignored) are no text, so a clause's last page is the page of its last content line. A „Seite 2 von 2“ is
no text on any page. A heading set over several lines is one title, in the clause
and in the path of everything below it: it takes the next lines of its own block
in its own size and weight, up to 6, when it stands out from the body text, when
its own sub-clause follows, or when it has the block to itself; a run that ends
like a sentence is text. A word broken at a line end is joined, and a hyphen the
document also writes before a space („Rauch- und Wärmeabzug“) stays. A clause's passage holds only its own text: from
a line that opens another clause (a „Zu Punkt“ heading of another Punkt, or a
numbered heading that sorts between this clause and the next one found) to the
next clause, the text is a passage without a clause. A passage spans at most
`passages::MAX_PASSAGE_PAGES` (4) pages and names the pages its own text is on,
never those of the whole clause or table it is part of; `read_passage` looks
back 8 pages from the pages it is asked for, so it finds a passage on every page
the passage spans (`test_read_passage_ranges.py` holds the two numbers together). A passage and its header
(`file_name`, the clause or heading path, the page, `doc_class`) stay within
1,024 `cl100k_base` tokens, and a section's parts within 640, with the heading
path opening each part. What is longer is cut by `text-splitter` (`split.rs`) at
the largest unit that fits, in this order: a sentence, a line, a word. Sentence
ends are Unicode's (UAX #29), except after an abbreviation (`z. B.`, `gem.`,
`Abs.`, `Nr.`, any single letter and the list in `split.rs`), and a sentence
wrapped over several lines of the page is one sentence. Consecutive parts
overlap by whole sentences, up to 128 tokens (96 in a section). A table is cut
between rows into parts of at most 1,600 characters, every part repeating the
head rows and the caption with „(Teil n von m)“; a row longer than a part stays
whole unless it alone passes the token limit. `text-splitter` keeps no unit
whole and repeats no head, so the rows are packed by `table.rs`. A read joins the
parts again, with the head once and the footnote rows as lines under the table
(`knowledge_layer/read_passage/tables.py`).

A change list marks its changes in colour and says so in its own text: the OIB's
„Änderungen zu …“ PDFs state „blau = inhaltliche Änderung gegenüber Ausgabe April
2019, grün = editorielle Änderung“. The reader keeps the colour of every glyph
that is not black or grey as runs on its line (`reader::Tint`), and the cutter
reads a document that states that legend as a change list (`passages/src/marks.rs`):
the most used blue of its lines is a content change, the most used green an
editorial one, so a cover in another blue marks nothing, and a run that is only a
web address is a link, not a change. Both colours must be written somewhere in the
document, or none of it is read for marks. A table keeps its colours cell by cell
(`reader::Table::tints`, carried through every row, part and caption by
`reader::Tinted`), and a page cut whole because the list has no Punkte, as in
the Begriffsbestimmungen and the Zitierte Normen, keeps them line by line; the
running header and footer repeated on every page and the page that states the
legend mark nothing; the legend page's colours are taken off before the cut, so a
clause or table that runs on from it keeps the marks of its next page. Each passage cut from its text carries
`change_marks` (`start`, `end` in characters of `text`, `kind` `content` or
`editorial`, an empty list where nothing is marked) and `changes_against` (the
edition the legend names); a passage of another document carries neither field,
and so does a passage of a page read from its picture, whose colours cannot be
read: a page with no glyphs, or one transcribed over garbled glyphs, which the
transcript's page records as holding none. Nothing is
struck through in these PDFs, so deleted text is not in the passages. The cut
text is the same with or without the colours, so `CUT_VERSION` stays: a change
list read before carries no marks until it is read again (the operator's
`files_read_again.py` below), and until then its print says the marks are not in its text.

`passages::CUT_VERSION` names how passages are cut, and the version a
document's passages were cut by is kept beside it (`files.document.shown_cut`).
Raise it with any change that reads or cuts the same bytes differently:
`apps/files/passages/tests/cut_version.rs` compares what the reader and the
cutter make of its documents with `tests/cuts/<CUT_VERSION>.json`, and fails
until the version moves. A document
read again („Erneut lesen“, a project's re-index, the base corpus's re-ingest)
is cut the new way from its pages as they now read: the read keeps every page
answer still current and asks again only what an older version of a step gave
([What a read again asks](#what-a-read-again-asks)). One declared again in the
same round (a move, a rename) is cut again from its kept page reads. Every other document
cut by an older version is cut again by the service's own sweep
(`read/recut.rs`), so after a deploy that raised it the index holds both cuts
only until the sweep is through (for the base corpus too: a write into `base_corpus` also deletes the older points of the same `file_name` that carry no `document_id`, in `base_corpus` and the legacy `oib_knowledge`, which the retired Python ingest wrote and the document-id match never reached; an office scope keeps them, as names repeat across folders):

- It works only while no read is queued or running, a batch of 4 documents at a
  time, one after the other, and rests a minute when it finds nothing or a
  dependency it needs is down. A fresh read never waits for it.
- It cuts each document again from its kept page reads and embeds the passages
  with the platform's key: no model reads a page, and nothing is booked to the
  office or counted against its allowance. The new passages replace the old ones
  of the document in the index; the state stays `searchable` throughout, and the
  new passage count reaches the listeners with a new revision.
- It leases each document as a read does, so a declaration that arrives
  meanwhile waits for the lease, and a document whose lease lapses (a restart, a
  deploy) is taken up again. What is left to do is the rows still on an older
  cut, so a restart loses nothing.
- A document it cannot cut again keeps its passages and is marked skipped under
  this version (`files.document.recut_skipped`), with the reason in
  `recut_skipped_why`, until a new read cuts it: `kept_reads_missing` (its page
  reads were not kept), `failed` (its file is gone or does not open), or
  `crashed`. Taking the lease counts an attempt (`recut_attempts`) before any
  work, a finished cut resets it, and waiting for a dependency gives it back, so
  only a cut that ended the service is left counted. After 3 such attempts the
  next pass skips the document as `crashed` and logs it once, so a document that
  ends the service cannot keep a replica restarting.
  `files_documents_outdated_cut` ([metrics](../observability/metrics.md#the-file-service))
  counts both, and every batch logs how many it cut, skipped and left for later.
- A document read before screening existed (`screened` NULL, as the base corpus's older files) is cut again like any other and recorded as `unchecked`; one without `learned` is skipped as `kept_reads_missing`. A document holding passages of an older cut that the sweep does not take (a read queued or running, or its shown file or round not the declared one) shows as `unswept`, so no document stays on an older cut unseen.

---

## Step 5: The state comes back

**Files**:
- `apps/workspace/app/api/internal/files/changed/route.ts` (`POST /api/internal/files/changed`)
- `apps/workspace/bff/files/listener.ts` (`hearFilesChanges`)
- `apps/workspace/bff/files/changes.ts` (`applyFilesStates`)
- `apps/workspace/bff/files/state-mapping.ts` (`changeOf`)
- `apps/workspace/bff/documents/repository/reconcile.ts` (`applyFilesState`)

The service posts every document whose state changed to two listeners, with the
internal token, at least once, each with its own cursor (`apps/files/service/src/outside/changes.rs`):
the web app at `FILES_CHANGES_URL` and the agent host at `FILES_AGENT_CHANGES_URL`
(`POST /v1/documents/learned`, one organization per push), which writes what
reading learned into the rows search and chat read. The web app finds each
document's organization and applies the states inside that organization's tenant
context. Either listener answers the documents it could not take (`refused`, a
document that does not fit the contract or whose write failed); the service tells
those again on their own, backing off to 15 minutes, and counts the rest as heard,
so one bad document or one listener's outage holds back nothing else.

A state is applied to a row only when its `revision` is larger than the one the
row last took (`documents.files_revision`) and its `file` is the one the row
declared. Three paths apply a state: the push, the answer to a declaration, and
a read of the row (`reconcileDocumentStatuses` asks `files.states` when a list or
a status is read, about rows still in flight only). The push and the read hold to
that larger revision. The answer to a declaration also applies at the revision
the row already took, when the row is settled, not cancelled, and the answer
moves its status: a declaration that
changes nothing answers the state the service already holds, and the web app may
have written the row on its own word since (the sweep failing a stuck IFC
extraction `extraction_failed`), so the answer is the newer word. A row in flight
keeps its status, since the web app started that work (an extraction) after the
revision it took.
A `completed` row keeps what reading learned (summary, page count, tags, dossier,
coverage) in `metadata.filesReading`, written with the state, so a list answers
settled rows from the row and needs no service; a `completed` row from before that
key is asked once and the answer is kept on it (`rememberReading`).

| Service state | Row status |
|---|---|
| `queued`, `waiting` | `pending` |
| `reading` | `processing` |
| `searchable` | `completed`, or `stored` when `kept` was wanted |
| `kept` | `stored` (`cancelled` stays `cancelled`) |
| `held` | `quarantined`, with the verdict on the row and a quarantine decision recorded |
| `failed` | `failed`, with a message, a failure category and whether it can be read again |

A failure the web app records itself (`markDocumentIngestFailed`: `dispatch_failed`,
`allowance_spent`, `extraction_failed`, or a service reason met at the
declaration, `refused` or `bytes_missing`) stores the category and the
retryable its reason has in `READING_FAILURES`' table (`bff/documents/reading-failure.ts`):
the service's reasons as the service reads them again, `dispatch_failed`
`transient`, `allowance_spent` `configuration`, and `extraction_failed`
`unknown`, because it covers a file that is no IFC model as well as a job that
died; all three may be read again. The same table gives the category of a
service's `failed` state, whose retryable is the service's `read_again`. No
reason is stored without both (`repository/failing.spec.ts`).

A row that is `completed` and is only being placed again (same file, same round:
a move or a rename) stays `completed` while the service works. The service asks
no model for it: a change of folder or facts rewrites the passages' fields; a
new name or document class, a move to another shelf, or passages cut by an
earlier `CUT_VERSION` cut the passages again from the page reads it kept and
embed them under the new name (`files.document.shown_label` names what they were
embedded under, `files.document.shown_cut` how they were cut).

### The hold (ADR-0086)

- A `held` state sets the screening outcome `quarantined`.
- A `searchable` state of a screened reading writes the outcome the service
  reports (`clean`, `partial`, `released`), which is what lets other people see
  a person's upload.
- A reading declared with the screening `off` writes no outcome. The outcome on
  the row stays, so a document that was held stays held: no verdict lifts a hold.
- A row whose status is `quarantined` takes only a `held` state. Every other
  state is ignored until a release or a re-screen has moved the row.

### When a row settles

`settleApplied` in `changes.ts`: the shelf's live channel is told
(`shelf.changed`), upload batches are counted down and the ingest event is
recorded. A `completed` row whose reading is searchable queues a `reading_settled`
BFF job in the same transaction that moves the row to that revision
(`bff/files/reading-settled.ts`, one job per document and revision). The job asks
the service for the current reading and, while the row is still `completed`,
projects the search facets, stores the page map and the permit record, and links
the Fassung its uploader chose. A failed store fails the attempt and the job is
tried again, so a slow service at the moment a read settles loses nothing.

### Status in the browser

**Upload progress**: `UploadOrchestrator`
(`apps/workspace/ui/features/documents/orchestrator.ts`) follows an uploaded row
by its document id (`lib/document-watch.ts`): it reads when the shelf's live
channel says a read settled, and once a minute otherwise (`FALLBACK_POLL_MS`). A
chat's attachments are on no shelf and have no channel: their listing is re-read
every five seconds, then once a minute.

**Document status**: `GET /api/documents/{id}/status`
(`getDocumentStatus` in `bff/documents/document-details.ts`) reads the row,
asking the service for its state while it is in flight, and answers the status, the error, the
quarantine verdict and what reading learned (summary, page and passage counts,
content types, tags). The open file preview polls it while the status can still
change.

### Stopping a read (cancel)

`POST /api/documents/{id}/cancel` (`cancelDocumentIngest` in
`bff/documents/reingest.ts`). A row that is not in flight answers `finished`.
Otherwise the row is set to `cancelled` and declared again; a cancelled row is
declared as `kept`, so the service stops reading it and keeps the bytes. The
answer is `cancelled`. „Erneut lesen“ reads it again.

### Reading again

`POST /api/documents/{id}/reingest` (`reingestDocument`) declares the document
with `readAgain`, which raises the `round`. A document still in flight answers
409 `INGEST_RUNNING`. The read keeps the page answers still current and asks
only those an older version of a step gave
([What a read again asks](#what-a-read-again-asks)).

### Which failures are read again

`changeOf` writes a category and a retryable flag for each failure reason, and
`bff/documents/retry-policy.ts` (`canRetry`) decides from them whether reading
the file again can come out differently:

| Reason | Category | Read again |
|---|---|---|
| `encrypted`, `unreadable`, `unsupported` | `deterministic` | only once the bytes changed (the service answers `read_again: false`) |
| `bytes_missing`, `crashed`, `gave_up` | `transient` | yes |
| `bytes_missing` of a row that names no file | `deterministic` | no: there are no bytes to read; uploading the file again gives the row new ones |
| `refused` (the model provider, or the file service, refused) | `configuration` | yes |
| held by the screening | `quarantined` | no: a reviewer decides (ADR-0086) |

A refused „Erneut lesen“ answers 409 with `code: INGEST_WOULD_FAIL_AGAIN`. The
bulk „Alle erneut lesen“ and the organization rescan select with the same rule in
SQL (`retryAllowedSql`, held to `canRetryRow` by
`retry-policy.integration.spec.ts`). Whether reading the same bytes again can
help is the file service's word (`read_again` on a `failed` state, from
`Failure::read_again` in `apps/files/service/src/domain.rs`); the web app stores
it as `ingest_retryable` and keeps no reader version of its own. The row keeps
the reason code itself (`unreadable`, `crashed`, …) as `error_message`, and the
UI says it in a sentence (`ingestFailureSentence`).

### The operator reads named documents again

A failure marked as one that would repeat stays so after the reader is fixed:
the office cannot read the document again, and neither can the bulk rescan. The
platform operator can, in any office, with `scripts/files_read_again.py` in the
backend image. It asks `POST /api/internal/maintenance/read-again`
([`bff-routes.md`](../api/bff-routes.md)), which finds each document's
organization and declares the ones to read there with `readAgain` at `bulk`
priority (`readDocumentsAgain` in `bff/files/read-again.ts`). It does not ask
`canRetry`: the operator has decided. A document the screening holds is
checked again, the way a reviewer's „Erneut prüfen“ does (`markForRescreening`,
then a read): the screening of today runs again on it, so a hold a since-fixed
detector made goes, and a real finding holds it again. Nothing is ever released
this way; a reviewer still releases (ADR-0086). It skips, and says why:

| Reason | Which document |
|---|---|
| `being_read` | still pending or being read |
| `changed` | a held document that changed or was decided between the plan and the check |
| `no_file` | its row names no file: uploading it again gives it one |
| `kept` | one the file service keeps unread: archived, in the Papierkorb, a BCF file, an agent's document with no published version, a text the licence guard holds |
| `allowance_spent` | every one of an office whose ingest allowance of the month is spent |

Without `--apply` the script only checks: the route answers the same plan
(`?check=1`) and declares nothing. Each document is one JSON line (`declared`,
`would_declare`, `rechecking`, `would_recheck`, `skipped` with its reason, or
`not_found`), then a total; the
script exits 1 when one was skipped or not found, 2 when a call failed. It asks
in calls of 100 ids. Run it in an `agent-worker` pod, which holds
`FRONTEND_INTERNAL_URL` and `INTERNAL_API_TOKEN` (on dev the tier scales to
zero; any pod of the backend image holds them too):

```bash
kubectl -n grid exec deploy/agent-worker -- python /app/scripts/files_read_again.py <document id> <document id>
kubectl -n grid exec -i deploy/agent-worker -- python /app/scripts/files_read_again.py --apply < document-ids.txt
```

---

## What the backend keeps of a read document

### `POST /v1/documents/learned`

The file service pushes every change of a document to this route as `Changed`
(`{documents: [Document]}`), and the route writes the `document_metadata` row
the answer reads: summary, tags, document class, dossier, coverage, page count
and provenance. Per document, under a lock on its id:

1. A push no newer than the last one applied is `stale` and changes nothing. The
   last one applied is a row of `document_learned_revisions`
   (`packages/agent/src/agent/knowledge/learned_revisions.py`): revision, the
   service's `changed` time, the state, the file last written and the summary
   the row held before that file.
2. A document that moved to another scope loses its row in the old one.
3. `searchable` writes the row (`written`), with the tags and topics a person
   chose when the declaration carries them. `kept`, `held` and `failed` remove it
   (`removed`), as does a `searchable` document whose passages are not in the
   collection. `forgotten`, pushed once a document is no longer declared, removes
   the row for good with every link to it; the recorded push stays, so a late
   push of an earlier revision is `stale`. `queued`, `reading` and `waiting`
   write nothing (`unsettled`).
4. The push is recorded, whatever the outcome.
5. A written office document whose file the route has not read before starts
   its after-read step on Hatchet: the revision judge for a first file, the
   change summary for a later one
   ([revisions](../architecture/revisions.md#after-a-read)).

The answer counts the outcomes. A document that could not be written makes the
whole answer a 503, so the service sends the batch again; a repeat of what was
written is `stale`.

The base corpus does not wait for a push: `oib_sync.settle` applies what the
service says of a settled file itself, and marks the file ingested only after
the row is written.

### Which documents are still being read

`learned_revisions.in_flight_files(collections)` names, per collection, the files
whose last recorded state is `queued`, `reading` or `waiting` and whose `changed`
is at most 30 minutes old. The turn's inventory (`agent/turn/inventory.py`), the
listing tools (`knowledge_layer/browse/tool.py`) and the reconcile pass below
read it; past the 30 minutes a document the service never settled no longer
counts.

### Folder cards

The three folder card workflows (`folder-cards-build`, `folder-cards-sweep`,
`folder-cards-reconcile`) run on a worker of their own, the image role
`folder-cards-worker` (`apps/agent-host/src/agent_host/jobs/folder_cards_worker.py`),
because the sweep and the nightly reconcile need a process that is always there
([`hatchet.md`](../deployment/hatchet.md)).

### Chunking by structure, as a reference

The chunkers that cut a law text by its own structure are no part of reading any
more. They stay as the reference the retrieval evaluation measures against:
`evals/oib-retrieval/src/oib_retrieval/chunking/`.

### Configuration

| Parameter | Default | Description |
|-----------|---------|-------------|
| `embed_model` | `openai/text-embedding-3-large` (via OpenRouter) | Embedding model of the query side; the file service embeds passages with the same one — see "Embedding-model changes" below |
| `generate_summary` | false | Enable document summarization |
| `summary_model` | null | LLM reference for summarization |

### Embedding-model changes invalidate stored vectors

Stored vectors are only comparable to query vectors from the same model, so
changing the embedding model invalidates every stored vector. A Qdrant
collection records the embedder its vectors came from when it is created, and
refuses reads and writes from any other with an `embedding mismatch` error.

After any embedding-model change:

1. Rebuild the collections empty under the new model (`scripts/qdrant_rebuild.py`
   and [the runbook](../deployment/qdrant-runbook.md)); a dev stack can drop its
   Qdrant volume instead.
2. Have the base corpus (OIB sync) and every project collection read again.
3. Pin `EMBED_MODEL` explicitly wherever the deployment must survive the
   next default change (production does this and is unaffected).

### TTL Cleanup

Session-scoped collections (`s_*`) are automatically reaped by a background thread, measured from the newest `indexed_at` on their points. Default TTL is 24 hours (`COLLECTION_TTL_HOURS`), checked every 3600 seconds (`TTL_CLEANUP_INTERVAL_SECONDS`). Base/project collections are never auto-deleted.

### A summary row without passages

`POST /v1/maintenance/reconcile-summaries`
(`apps/agent-host/src/agent_host/routes/maintenance.py`) forgets a
`document_metadata` row whose file is neither in the collection nor still being
read ([deletion pipeline](../architecture/deletion-pipeline.md)).

---

## Step 6: Search

A question is answered from the index the file service writes. The backend
reads an office's documents through the service as well (`FILES_URL`): the bytes
of a file, its page text (one window of pages, with the file's page count), a
page's picture or the picture of a part of it, and a page's positioned words. How collections are
chosen for a question: [Collection Scoping](collection-scoping.md).

---

## File: Download

**File**: `apps/workspace/app/api/documents/[id]/download/route.ts`
(`getDocumentDownload` in `bff/documents/document-delivery.ts`)

- Reads the document through its reader (`getAccessibleDocument`)
- Asks the file service for a signed link to the document's file (`files.link`),
  as the original or, with `format=pdf`, as its PDF form; the link lives
  `DOCUMENT_LINK_TTL_SECONDS` (default 600). The service serves a link inline
  only for a PDF or a picture (the web app's preview list); anything else, HTML
  included, is handed out as an attachment
- Records the access in the download log
- Returns `{ downloadUrl, filename, contentType, fileSize }`
