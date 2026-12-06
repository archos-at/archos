# Fassungen: how a document keeps its history

A document in the agent is one entry with every Fassung inside it. This page follows
that from the upload to the answer, and says which module owns each step. What
the word means: [`CONTEXT.md`](../../CONTEXT.md), „Fassung“. What a person sees
and does: [`documents.md`](../user-guides/documents.md#fassungen-und-freigabe).
Why the link is not a merge:
[ADR-0099](../adr/0099-fassungen-across-file-names-are-a-confirmed-link-not-a-merge.md).
Why a same-name re-upload is a version:
[ADR-0054](../adr/0054-document-versions-and-the-publish-door.md). Why only in
the same folder:
[ADR-0200](../adr/0200-a-document-is-its-id-and-its-name-is-unique-within-its-folder.md).

A file name with an index says a file has Fassungen. It does not say what kind of
file it is; only the Dokumentart says that.

> **The model below is being replaced.** [ADR-0104](../adr/0104-a-document-is-a-timeline-of-fassungen-and-approval-is-separate.md)
> (accepted) makes every Fassung, under any name, a row of one document's
> timeline, keys the index by Fassung, and takes approval out of the history.
> This page describes what runs until each of its slices lands, and changes
> with it.

## The model

A Fassung is stored in one of two ways, and the reader sees one of them.

| | Same name | Another name |
|---|---|---|
| Gesture | Drop `EG_Grundriss.pdf` into the folder that holds `EG_Grundriss.pdf` and keep „Ersetzen“ | Drop `EG_Grundriss_Index_C.pdf` where `EG_Grundriss_Index_B.pdf` lies |
| Stored as | A new row in `document_versions` of the same `documents` row (ADR-0054) | Two `documents` rows, and a link on the knowledge layer's `document_metadata` row |
| The link | None. The item keeps its id | `superseded_by` on the OLDER row, set only by a person |
| What else is stored there | State per version, who approved, who published | `revision_suggestion`, `change_summary`, `change_basis`, `revision_facts` (the title block) |
| Who decides it is one | The name in its folder, and the person's „Ersetzen“ when the upload asks (the folder-upload dialog preselects it) | A person, after a suggestion |
| Undo | Not needed, the old bytes stay | Unlink. No citation, share, assignment or folder placement moves |
| Owner | `apps/workspace/bff/documents/lifecycle*.ts`, `version-repository.ts` | `packages/agent/src/agent/knowledge/document_metadata_store.py` |

`supersedes` is never stored. It is the reverse of `superseded_by`, derived when
the listing is read.

**The UI shows one entry and one timeline.**

- The file listing shows the current Fassung only. Quiet text, „3 Fassungen“,
  says how many the document has: beside the name in the list, after the
  approval state on a card, never in the „Freigabe“ column. The older documents
  leave the listing, and the filter „Auch zeigen: Ältere Fassungen“ brings them
  back, each with one badge, „Ältere Fassung“, whose tooltip names what replaced
  it; their approval state („Ersetzt“) is not shown beside it
  (`features/documents/lib/revision-chain.ts`, `revisionCount`,
  `withoutOlderRevisions`; `components/revision-badge.tsx`).
- The folder brief and the folder tiles count the same entries: `buildFolderBrief`
  leaves out every older Fassung whose newer one is in the corpus, whatever the
  filter says, so its headline, pages, chips, „Hier sind Sie gefragt“ and „Alle N
  erneut lesen“ never count or re-read a replaced Fassung.
- The preview's section „Fassungen und Freigabe“ lists every state, newest first:
  the same-name uploads and the older documents under other names, merged by date
  (`lib/documents/revision-timeline.ts`, rendered by
  `components/document-revisions.tsx`), numbered „Fassung 3, 2, 1“ across both.
  Each row has its index or date as a tag, who and when, what changed, Öffnen,
  and download and compare behind its ⋯. An earlier upload under the same name
  offers none of the three to a reader who may not receive its bytes
  (`bytesReadable` on the version listing, see Privacy). The header speaks about the newest
  Fassung and names the older one the agent still answers from by number
  (`features/documents/lib/revision-standing.ts`). Which one that is follows the
  reading status as well as the review state: a published upload that is still
  being read, or failed, is not current, and the upload it replaced is
  (`answeringVersionId` in `revision-timeline.ts`), because a person's re-upload
  retires the old passages only after the new ones are stored.
- Nothing about the link model reaches the person.

## Detection

The agent recognises a new Fassung in seven places, cheapest first. Each one produces
a suggestion or a decision. None of them links two documents without a person.

| Layer | Reads | Says | Model call | Code |
|---|---|---|---|---|
| Name grammar | The file name: `Index C`, `idx-B`, `Rev 12`, `v3`, a date as `2026-08-14`, `14.08.2026`, `260814_…`, a bare letter after a sheet number (`A-101_C_…`) | Which names are one series, and which looks current | No | `apps/workspace/bff/documents/revision-series.ts`, `packages/knowledge-layer/src/knowledge_layer/revision_series.py` |
| Title block | The Plankopf: document number, Index, date, scale, title, read once per drawing page during ingestion | Same `document_number` means same document. Higher Index, else later date, means later state | No extra call: it rides the drawing analysis | `packages/agent/src/agent/knowledge/title_block.py`, `packages/knowledge-layer/src/knowledge_layer/ingest/visual_analysis.py` |
| Page map | Where the title block sits on each page (a decision), then the PDF's text layer inside it: drawing number, Index, scale | The same, for a document the drawing analysis read no title block of: a CAD sheet with a text layer, a page past the render cap, an office without a vision key | Two decisions per page (the page, then its title block cropped), no generative call | `packages/knowledge-layer/src/knowledge_layer/ingest/page_map.py`, `knowledge_layer/sheet/title_block_text.py` |
| Sheet look | When no drawing number was read: the new upload's first drawing page beside thumbnails of up to eight existing PDFs of the collection | Which existing sheet is an earlier revision of this one, or none; at 0.8 a suggestion with `basis: sheet` | One decision, images only | `packages/knowledge-layer/src/knowledge_layer/ingest/sheet_match.py` |
| LLM judge | Name, Dokumentart, tags and one-line summary of up to eight candidates in the collection | Whether the new file is a newer Fassung of exactly one of them | One, on the summary model | `packages/agent/src/agent/knowledge/document_revisions.py` |
| Derived on read | The rows already stored: title blocks first, then the name grammar | A suggestion for documents ingested before the Fassung step existed | No | `packages/knowledge-layer/src/knowledge_layer/ingest/revisions.py`, `derive_suggestions` |
| Upload decision | A tick in the upload dialog | „Als neue Fassung von X ablegen“ | No (only the change summary) | `revision_of`, below |

### Name grammar

The same grammar runs in TypeScript and Python. One fixture holds both to the same
reading, so the upload dialog and the agent's `list_files` cannot disagree about
which Fassung is current: `tests/fixtures/revision_series_cases.json`, run by
`apps/workspace/bff/documents/revision-series.spec.ts` and
`tests/knowledge_layer_tests/test_revision_series.py`. Change a rule on one side
and the fixture must move.

- A name with an index or a date has a **series key**: the name without index,
  date and extension. A series needs two different revisions; one Fassung
  uploaded twice is a duplicate.
- A PDF and a DWG of one Fassung are not versions of each other, so the format is
  part of the series.
- When every revision has an index of one kind, the index orders them, then the
  date. Otherwise the date leads. Upload time settles what is left, so the order
  is total.

### Title block

The vision call that already reads every drawing page also fills
`document.title_block` (drawing analysis schema v5). Nothing is taken from the
drawing body or the file name, and a field that is not printed stays empty.

- `revision_facts_from_documents` picks the record a document stores: the first
  page, in page order, whose title block names the document or its state. Pages
  are not merged. The record carries the `page` it came from.
- `adapter.py` writes it with `set_document_revision_facts` right after
  `register_summary`. A re-upload without a title block clears the old record.
- When no page's drawing analysis named the document, the page map's reading
  is the record (`row_facts.store_read_facts`, `page_map.revision_facts_of`):
  the first page whose title block, read from the PDF's text layer, prints a
  drawing number or an Index. Nothing in it comes from a model's reading of the
  sheet, only from text the PDF holds inside the box the decision model drew
  (ADR-0064 use 16). So `EP-03 Index C` uploaded as `scan_0314.pdf` is offered
  as the newer Fassung of `Planung_alt.pdf` printing `EP-03 Index B`, with
  `basis: title_block`, and a person confirms it.
- A title block beats the file name, because it is what the office printed on
  the sheet. `compare_revisions` answers „unknown“ rather than guess when one
  side has an Index and the other has none, or when a letter meets a number.

### Judge and its order

`record_revisions` runs once per file after the summary row is written, bounded
by `REVISION_TIMEOUT_SECONDS` (45 s) and fail-open: it cannot fail an ingest.

1. A `revision_of` choice from the upload dialog is written as a confirmed link
   (`confirm_revision`).
2. A document that already had chunks (the same id, uploaded again into its
   folder) is a same-name version. Only a change line is written (`record_change`).
3. A new name goes to `suggest_revision`. The title blocks settle it first
   (`settle_by_title_block`): the newest older state with the same number is
   stored with `basis: title_block` and confidence 0.95, and no model is called.
   If the blocks cannot say which is later, or there is no title block, the judge
   reads the candidates. It stores a suggestion only when the answer names one
   candidate exactly, with confidence of at least 0.7 and a reason.

A suggestion carries `of`, `confidence`, `reason` (German, at most 160
characters), `basis` (`title_block`, `name`, `content` or `sheet`), `dismissed` and
`dismissed_of`: every file a person refused as the older Fassung of this one.
A refused pair is not offered again, by the judge, by a suggestion derived on
read, or by a later write: `set_revision_suggestion` keeps the refusals and stores
a suggestion that names a refused file as dismissed. A record written before the
list existed (one `of` with `dismissed: true`) reads as one refusal
(`document_metadata_store.dismissed_revisions`).

### Suggestions derived on read

A document ingested before this existed has no stored suggestion. When the listing
is read, `derive_suggestions` computes one from the rows: the same
`document_number` with a later Index or date (`basis: title_block`), else the
index or date in the names (`basis: name`, confidence 0.9). It is stored nowhere,
and it is never made for a pair a person dismissed or linked, for a file that
already has an open suggestion, or for a name the job store lists as held or in
flight. When the job store cannot be read, nothing is suggested. When the sheets
say the name's newer file is not the later state, the sheets win and nothing is
suggested.

## How a person confirms

| Where | What happens | Code |
|---|---|---|
| **Upload dialog** | The dropped names are read with the grammar and probed against the shelf (`POST /api/documents/revision-candidates`), each with the folder it lands in (`PlannedFile.landsInFolderId`: the existing folder, or the nearest existing one above a folder the upload creates). Only documents of the collection that folder files into are offered, because a restricted folder is a collection of its own (ADR-0087) and a link lives in one. A name that continues a document offers „Als neue Fassung von X ablegen“. Forty such names become one decision with „Alle als neue Fassung ablegen“. | `lib/documents/revision-candidates.ts`, `features/documents/lib/revision-proposals.ts`, `components/folder-upload-dialog.tsx` |
| **Preview** | The section asks „Ist das eine neuere Fassung von …?“ with the reason and the basis. Yes links. No dismisses the suggestion. | `components/revision-notices.tsx`, `components/document-revisions.tsx` |
| **Older data** | The same question, on the file, from the suggestion derived on read. | `revisions.derive_suggestions` |

A row of the timeline can also **unlink** an older Fassung.

**At upload.** The form field `revisionOf` carries the older document's id.
`resolveRevisionOf` checks it before a byte is stored: write access to the older
document, same shelf and collection, active, past screening, a person's upload.
A name the older document holds in the same folder returns nothing, since that is a version and never a Fassung; the same name in another folder is another document, and can be linked like any other. A
choice that fails a check (the older document moved into a restricted folder
after the dialog asked, was archived, is not this person's to change) never
refuses the upload: the file is stored as a document of its own, the answer
carries `revisionOfIgnored` with the reason, and the `document.uploaded` audit
event records it. A document the person may not see and one they may not
change are both `unavailable`, so the answer says nothing about which. The
dispatch then sends `revision_of: <older file name>` and `revision_of_id: <older document id>`, which wins, to `POST /v1/ingest`. Once
the new file has been read, `confirm_revision` writes what the PUT below writes,
through the same store step. The link is the person's and waits for nothing: it
is written when the summary model is off (then without a change line) and when no
summary could be made (the new file's row comes later, from the listing's
reconciliation backfill, and the link counts from then). An older file the
collection no longer holds, or a link that would close a loop, falls back to the
ordinary suggestion. A file the screening holds (ADR-0086) is
never read that far; the dispatch keeps the choice on the BFF row
(`documents.metadata.filingChoice`, `lib/documents/filing-choice.ts`) and the
reviewer's release sends it again, for the same bytes only. The choice is kept as
the older document's id, and the release checks it again
(`resolveReleasedRevisionOf`: active, past screening, same shelf and collection)
and sends the older file's name as it is then; a choice that no longer resolves
is dropped, since the release can come days later.

**After reading.** `PUT /api/documents/[id]/revision` takes `{ older, linked }`.
`setRevisionLink` loads both documents with write access and refuses a held
upload, a chat attachment, an archived document and two collections. It calls
`PUT /v1/collections/{c}/revision` with `{ newer, older, linked }` and their ids
(`newer_id`, `older_id`, which win over the names), and the organization and user headers, so the change summary runs on the
organization's credential and data policy (BYOK, ZDR) and its spend is booked
to it,
audits `document.revision_changed`, and answers with the facts of both documents
as this reader now sees them.

On the Python side, `linked=true` goes through `link_revision`
(`document_metadata_store.py`): in one transaction, under an advisory lock per
collection on Postgres and a process lock on SQLite, it reads the links, refuses a
loop (409), sets `superseded_by` on the older row, clears a suggestion on the newer
row that named the older one (its refusals stay), and, when the older row was
replaced by another file X until now, drops X's change line told against it. Two
people confirming A over B and B over A at once therefore store one link, not a
loop. Then the summary model writes what changed onto the newer row with the older
name as `change_basis`; a model failure leaves the link and an empty change line.
The model reads each document's description, its title block, and its `sheets`:
what each page's title block prints (drawing number, Index, scale), as the sheet
index holds it (`GET /api/internal/document-pages`, `read_document_sheets` in
`packages/agent/src/agent/knowledge/document_sheets.py`; at upload, the newer
file's own page map). A scale the sheet prints is never reported missing because
a description leaves it out; without the BFF the sheets are empty and the title
block remains.
`linked=false` lifts the link, removes the change line written against it, and adds
the older name to the newer row's refusals (`dismiss_revision_suggestion`).

## When a document leaves and comes back

The link is a fact on the knowledge layer's row, and several BFF operations take
that row away with the chunks (`DELETE /v1/collections/{c}/documents`, which ends
in `DocumentMetadataStore.unregister`). Most of them are undone later by reading
the document again. A link only a person makes has to survive that.

| BFF operation | Undone by | Sends |
|---|---|---|
| Archive (`archiveDocument`, `lib/documents/version-content.ts`) | An un-archive, which re-reads the index (the row and every version stay; the BFF has no un-archive yet) | nothing (`permanent: false`) |
| Folder to the bin (`purgeChunksOf`, `lib/projects/folder-bin.ts`) | Restore from the bin (`restore_folder_bin` job) | nothing |
| Publish purges the replaced version (`purgeSupersededChunks`, `lib/documents/version-ingest.ts`) | The publish re-reads under the same name | nothing |
| Delete, Archiv delete, the bin's final purge (`eraseProjectDocument`, `lib/office-shelf/service.ts`) | Nothing | `permanent: true` |
| Move to another collection (`moveDocument`, `lib/projects/collection-placement.ts`) | Nothing in the old collection: Fassungen share one collection, so its links end there | `permanent: true` |

The flag is one option of the one purge call, `purgeIngestedChunks(…, { permanent: true })`
(`lib/documents/collection-file-ref.ts`); every caller that omits it asks for the
reversible purge, and the specs of each caller above pin which one it sends.

**Without `permanent`** the row goes, and what a person made on it is kept under
its document id (else `(collection, file name)`) in `document_revision_retained`: the row's own
`superseded_by`, its refusals (`dismissed_of`), and a change line whose
`change_basis` is another file (one told against the document's own earlier
upload describes bytes the re-read replaces, and an open suggestion is the agent's,
read again). The links other rows hold TO it are left alone. While it is gone they
read as nothing, because `_attach_supersedes` and `get_superseded_files` count a
link only while both rows exist: the older Fassung it replaced answers again. The
next `register` of the document (its id, else its name) takes the kept facts back in the same transaction, and
a column the row already fills wins. A kept link that would now close a loop (the
other direction was linked while the file was gone) is not taken back.

**With `permanent`** nothing is kept, and every link to the file, on a live row or
a kept one, is cleared: a later upload under the same name is another document,
with an id of its own.

„Erneut lesen" does not purge. A re-read of the same name keeps the row, so the
link was never at risk there (`register` writes only the summary, tags and topics).

## Freigabe on the same file

Freigabe is about the same-name chain. It says whether anybody stands behind the
content of a version. It is not the link between two documents.

| State | Meaning |
|---|---|
| `draft`, `in_review`, `changes_requested` | Being worked on. At most one open version per document. |
| `approved` | Only a version approved before approval became one step (ADR-0104): asserted, not yet answering, published by „Veröffentlichen“. Nothing lands here any more. |
| `published` | The version the index holds. |
| `superseded` | Replaced by a later published version. Bytes stay. |
| `rejected` | Closed without publishing. |

- **Only a published version is indexed.** The database holds the chain: a version
  that began as a draft (`origin = 'draft'`) may be published only if a person
  approved it, and only the `upload`, `approve` and `publish` transitions promote
  a version. `ingestPublished` appears on the `approve` and `publish` rows of the
  transition table and nowhere else (`lib/documents/lifecycle-types.ts`).
- **„Freigeben“ is one step** (ADR-0104 rule 5). Approving a version in review
  publishes it: it becomes the one the agent answers from, and the open review round
  is decided in the same transaction. `publish` remains only for a version
  approved before this.
- **A person's upload is born published, and approved by nobody**
  (`origin = 'upload'`, migration 0137). Putting the file there is the assertion;
  no approver column carries the uploader's name. Approval matters for what
  the agent wrote and for revisions that need a second pair of eyes.
- **A person's filing of a file the agent made is born published too**
  (`origin = 'filing'`, migration 0249, ADR-0054 update of 2026-11-18). The
  person who files it signs it off; the version list says „Abgelegt“, not
  „Hochgeladen“.
- **The agent answers from the published version** while a newer one is in review,
  and from the previous upload while a person's re-upload is still being read
  or after its reading failed. The section says so („{productName} antwortet weiter aus
  Fassung 1.“).
- **Publishing purges first.** The previous version's chunks go before the new
  bytes are sent, so a failed dispatch stops the document answering instead of
  answering from the version somebody replaced. ADR-0104 rule 2 (every read
  Fassung stays indexed, keyed by its id) is accepted and not built: until it
  is, search sees only the current Fassung of a document. Fassungen under
  different file names are both indexed.
- **Actors.** Approve, request changes, reject and publish are a person's. The agent
  may create, update and submit.

The two notions meet in the timeline, and nowhere else: a Fassung under another
name shows as „Ersetzt“, while a same-name version shows its approval state.

## Compare

Four things, in rising cost. A plan that replaces an earlier revision says so
under its name in the preview, with „Änderungen zeigen“ beside it
(`revision-compare-row.tsx`): the compare is one click from the plan, not only
from the revision timeline, an inbox item or the chat.

| | What | Model | Code |
|---|---|---|---|
| **Look** | Two Fassungen side by side, overlaid (older cyan, newer orange) or swiped, page by page, through the preview's pdf.js runtime | No | `features/documents/components/revision-compare/` |
| **Pages and values** | For the agent: which pages changed, the values that moved in the printed text, the quantities and dimension strings that changed in the drawing reading, and the Plankopf. Read from the index, so nothing is read again | No | `packages/agent/src/agent/knowledge/revision_diff.py`, `list_files(compare_to=…)` |
| **Rows** | For the agent: tables and lists (xlsx, csv, tables in a PDF) row by row. Rows are matched by the column that identifies a row in both files, else in their order; a deviating row names its column, both values and its place in both files. A list that runs over several pages is one table, whatever the page breaks, and each row keeps its page. A sheet is its own table, whatever its name, and is paired with the sheet of the same name and header before any other of that header. The same number written two ways (`12,50`, `12.5`) is no deviation; a trailing zero is ignored only beside a unit or another decimal mark, so `1.1` and `1.10` differ, and a code with a leading zero (`01`) and a dot before exactly three digits (`1.250`) are compared as text | No | `packages/agent/src/agent/knowledge/table_diff.py`, in the same `list_files(compare_to=…)` report |
| **Marks** | On request, or unasked where the office switched it on (below, „Piloti notices a new Fassung“), the newer page's changes are boxed and said in words. Two vector PDFs are compared from their files: laid on one another by the texts both print once (a different Blattschnitt or scale lines up), linework and printed text that differ become places, a changed dimension reads „3,51“ jetzt „3,26“ (also inside a dimension chain whose numbers shifted, while a number that only moved along its chain is no change), the title block's changes (its index, date and change line) are folded into one place, and markups drawn over the PDF are named as such. Anything else goes to the vision model | Geometry: the decision model, one call per place. Otherwise one vision call per page pair, cached | `lib/documents/revision-compare-service.ts`, `routes/revision_compare.py`, `packages/agent/src/agent/knowledge/revision_geometry.py` on `packages/agent/src/agent/drawings/sheet_diff.py`, else `packages/agent/src/agent/knowledge/revision_compare.py` |
| **Words** | The change summary: what differs between two descriptions, title blocks and the sheets each page prints (number, Index, scale, as the sheet index reads them) | Summary model, at ingest or at confirmation | `document_revisions.py`, `summarize_change`, facts from `document_sheets.py` |

`POST /api/documents/[id]/revision-compare` takes `{ older, page }`.
`compareRevisionVisually` requires read access to both, neither held, both active,
one collection, and refuses a restricted folder (422, `restricted_folder`). It
forwards to `POST /v1/collections/{c}/revision-compare`, which first reads both
stored originals as drawings when both are PDFs (`revision_geometry.compare_pages`):
with linework on both pages and a placement found from shared printed texts, it
answers `method: "geometry"` with the places, the sentences and `alignment.matrix`,
which the overlay uses to lay the older page exactly on the newer one. The
decision model then looks at each place, older and newer crop side by side, and
adds `triage` (`kind`, `sure`, `matters`); the places come back ordered by
`matters`, and the change list shows the ones below 0.5 under "probably no design
change" (ADR-0064, use 13). The title block is no question for the model: the
place whose printed text reads as a revision index („Index C“) or a date, with the
text-only places on its rows and an Index letter printed alone in its own cell of that column (`B` → `C`, never an axis letter away from the title block), becomes one place with `change.title_block` set,
labelled „Title block changed: index B → C“, and takes the fixed triage `sheet`,
`matters` 0.05, whether or not the model ran (`packages/agent/src/agent/knowledge/revision_head.py`,
`revision_triage.known`); the sheet index already reads the Index.

The same compare lays a consultant's plan on ours (the engineer's Durchbruchsplan
as `older`). There a diff of linework and text alone cannot single out an opening:
every tag the engineer prints („WD 01“ to „WD 07“) is missing from our plan, so each
reads „gone“ at its place, whether our plan has an opening there or not. So each
plan's tagged openings are matched by place as well (`packages/agent/src/agent/drawings/sheet_openings.py`):
an opening is a rectangle drawn with both diagonals, in a wall gap, with the
tag printed nearest it within 12 mm on paper (a short code: letters and a number)
and the size printed with it („100/210“). Its box is laid on the other plan
through the alignment, and the other plan has `counterpart: "wall"` there when two
wall faces, a wall's thickness apart, run across at least 90 % of the box's length,
else `"opening"` (a door leaf or a threshold line across a gap is no wall). The
answer's `openings` lists each with its `tag`, `size`, `side` (which plan tags it)
and box on the newer page, those against a wall first; the summary says them in
words right after the count („Opening "WD 05" (100/210) of the older plan has no
opening at its place in the newer plan: the wall is drawn through.“), and the
drawn place nearest such an opening starts its label with it. An opening a plan
tags but draws without a gap is not judged; a turned alignment that is not a
multiple of 90° judges none. The compare view lists these openings beside the
changes (`plan-findings.tsx`): those against a wall first, each as its tag and
size and „No opening in the newer revision: the wall is drawn through“, those
the other plan opens too folded under one line; choosing one rings its box on
the newer sheet in every view.

When the openings come only from the older plan (a consultant's, which our plan
does not tag), a place where only the newer plan prints text and no linework
changed is left out: our plan's room areas and stamps are no change against
another discipline's plan. The summary says how many („Left out: 3 places where
only the newer plan prints a label …“). The title block reads its index from
either cell form, „Rev. 2“ in one text or „Index:“ with „C“ in the cell beside
or under it, so the head reads „index 2 → C“.

The answer's `moves` carry what the diff measured as moved: linework taken away
at one place and drawn again, the same, elsewhere (`sheet_moves.py`, a door moved
along its wall). One new place takes one moved piece: where two equal pieces
taken away fit the same new place, only the nearer is a move. Each has `before` and `after` on the newer page and `shift_mm`
on the sheet (x to the right, y down). `shift_m` is that shift in metres of the
building, with the `scale` it was read at, only where the sheet's scale holds at
the new place by the rule every drawing measurement keeps (`sheet_scale.scale_at`:
a stored region or a printed scale note that the sheet's dimension figures bear
out; the compare has no person's calibration); otherwise it is null, never a
guess from a scale note nothing confirms. The compare view says each move as
„Door or window moved 1.10 m to the right“, naming what moved by the triaged
place around it, or in sheet millimetres with „on the sheet“ and why, and draws
an arrow from the old place to the new on the newer sheet. A move whose old or
new place meets a numbered change is said in that change's row („Measured: 0.60 m
to the right“, the most important change taking it), so one place is said once;
only a move no change covers is listed under „Moved“. The side list puts a
consultant plan's openings above the changes, the ones our plan draws a wall
through first, and choosing a change lets go of a chosen opening or move. A dimension
pairs with the old number on its own line within 30 mm on paper when the
number nearest it differs, and an unchanged number on that line is the same
figure, moved (`sheet_diff._Placed.on_chain`). A place without an answer (a markup, a licensed
copy not confirmed for AI processing, a decision that did not run) carries no
`triage` and is listed with the places that matter, never under the minor ones.
The compare view numbers the places page by page and, on a page, by `matters`
(untriaged first among equals), so the numbered boxes on the sheet and the rows
of the list agree (`numberRegions`, `byImportance`); a page's sentences stay
paired with the place they were said of. The chat card orders its lines the
same way and folds the minor ones into „und 1 kleinere Änderung“
(`RevisionCompareCard`, `rankedChanges`); `triage` reaches it on each change
(`tools/workspace/cards.py`, `_compare_triage`). Nothing is cached: reading is faster than a cache round trip. A scan, a
page without enough linework, two sheets that share no texts and differ in size,
or two drawings that differ in more than a third of their linework fall through to
the picture comparison, which

1. renders the same page of both stored originals,
2. sends both pages, older first, in one call on the organization's vision
   credential and its `ingest_vlm` model,
3. keeps at most 12 boxes in page-relative `0..1` coordinates. A box outside the
   page or without a label is dropped, never repaired,
4. caches the result by the content hashes of the two rendered pages, the model,
   the collection, the page and `PROMPT_VERSION`. A second click costs no model
   call. A failed call is never cached.

„Keine sichtbare Änderung“ is an answer. When no box and no sentence survive, the
person is told that, rather than shown an empty panel that could mean a failure.
Errors are 404 (page missing), 409 (not ingested), 503 (no vision model) and 502
(model failed). The text comparison of two same-name versions is a line diff
(`client.diff` in `document-revisions.tsx`).

### The compare view

The dialog's title names the plan both files are of, without what tells them
apart („Grundriss 1OG: was sich geändert hat“, `sharedSheetName`); each file
name stands once, on its pane (side by side) or its tag (swiped); overlaid, the
colour key says older and newer and names the file under the pointer. „Einpassen“ fits the whole sheet at the largest scale its pane allows
in both width and height, centred; side by side, the two panes stand beside each
other or one above the other, whichever shows the sheet larger
(`sideArrangement`: a landscape plan on a phone is stacked, a tall schedule on a
desk is not). **The plans are the hero.** The view opens in the mode that shows
the drawing largest for the page's aspect, measured once the stage and the first
page are known (`largestView` in `revision-compare/lib/pages.ts`): side by side,
in columns or rows, while its sheets stand at 90% or more of one sheet's scale
(`SIDE_BY_SIDE_SHARE`: both drawings unblended, nearly as large), else overlaid
(Wischen on a phone). At 1440×900 a landscape A3 opens overlaid (one sheet
998×706 against two of 660×467), a portrait sheet side by side, and on a 390px
phone a landscape plan stacked. A view the person chose by hand (a press or the
keys 1, 2, 3) wins from then on and is remembered in their browser
(`revisionCompare.mode`, `lib/compare-memory.ts`); one a caller passes
(`initialMode`) wins for that opening. **The change list folds to a 48px rail**
on a desk (the glyph press at its top, or the key L; the rail's press or L opens it again) and
the numbered markers stay on the sheet; the fold is remembered the same way
(`revisionCompare.changes`). Folded, each side-by-side sheet of a landscape A3
at 1440×900 is 660×467 px against 524×371 beside the open list (+59% area). On
a phone the changes open from a button under the sheet, so the three views keep
the toolbar's row; L opens and closes that sheet below desk width too. Opened from a chat card, the view starts at
the card's page with the card's changes: the card asks through `requestRevisionCompare` (`apps/workspace/bff/documents/compare-request.ts`, which imports nothing of the view) and the app's `ViewerActionHost` opens it.

### Open marks on the new revision

When the compare view opens, it asks once for the open marks of the older
Fassung (`POST /api/documents/[newerId]/annotations/recheck` `{ older }`,
operation `annotation-recheck`). `recheckAnnotations` checks the pair as the
compare does (read on both, screened, one collection, no restricted folder),
lists the older document's open marks the reader may see, leaves out
measurements, and forwards them to `POST /v1/collections/{c}/revision-recheck`.
No open mark, no backend call. Each mark comes back with a verdict and where it
lies now:

| Verdict | When | Model |
|---|---|---|
| `still` (Still there) | nothing of the drawing changed at the mark's place | No |
| `gone` (Not on the new sheet) | the place left the newer sheet; or the decision model says what the mark points at is gone | No / Jev |
| `changed` (Changed — check) | the place changed and no decision said more, or the decision was unsure | Jev or none |
| `fixed` (Looks fixed) | the decision model, at two in three or more, sees the place changed the way the note asked | Jev |
| `null` | not two PDF drawings, a page one file lacks, sheets that cannot be laid on one another and the decision model did not find the place, marks on more than 12 pages | No |

A `fixed` or `gone` the model gives at less than two in three is said as
`changed`: about as likely as another verdict is unclear, never a verdict.
The model is shown evidence, not left to find it: where the compare measured
that what stood at the mark's place was taken away and drawn again, the same,
elsewhere (a door moved along its wall), it is told that shift in sheet
millimetres, with the compass direction a north-up sheet gives it (notes say
„nach Osten versetzen“, not „to the right“), and the newer crop frames where the
piece went, beside the emptied place; the answer's `placed` is the new place, so
carrying the mark lands on the door, not on the wall it left (`Move` in
`sheet_diff.py`, `moved_from` in `revision_recheck.py`). A
straight line alone is never measured as moved, since it could have slid along
itself.

Where geometry loses a place (the sheets cannot be laid on one another, or the
place maps off the newer sheet), the decision model is first asked to find it
again: one choice whose options are up to 24 crops of the newer page, each an
image inside the option (the changed places, then tiles around where the place
is expected), and "none of them". A sure pick becomes `placed`
(`method: "decision"`) and the verdict is asked on it; anything else keeps the
geometry's answer (`revision_place.py`, at most 12 marks per recheck).

The list stands after the changes, since the changes are what the view was
opened for. When the recheck fails, one quiet line after the changes says so,
with „Erneut versuchen“; it is never shown when the older Fassung had no open
mark to recheck (`useMarkRecheck` asks for the older document's marks before it
says anything).

The list in the compare view ("Open marks from …") shows each mark's number,
text and verdict; "Show" frames its place on the older sheet and where it lies
on the newer one; "Resolve" and "Carry over" are the mark's own update
(`status: resolved`, `carryToCurrent`), so the agent does the same through the
operation and the same update, its writes a proposal where the office says so.
A mark carried to a replacing document lands where the recheck finds it on the
newer sheet (`carry-place.ts`; a pin at the centre of that place); where nothing
is found it keeps its old place. A licensed copy not confirmed for AI processing gets the
geometry's answers only (ADR-0064, use 15).

### A site photo against the open marks

A photo from the building site uploaded into a project (not in a restricted
folder) is checked against the open marks by itself, no button: when its upload
settles, `announceSettledVersions` hands it to `queueSitePhotoCheck`
(`bff/annotations/site-photo-queue.ts`), which queues the BFF job
`site_photo_check` once per photo; `runSitePhotoCheckJob`
(`site-photo-job.ts`) runs the check as the uploader, within the project's
budget for unasked spend, and records `upload` as the checker. A refusal (not a
photo, no write, a restricted folder) ends the job; an unreachable model lets
Hatchet try again. A photo is a JPEG, PNG or WebP whose name, if it has
an extension, is one of theirs (`isSitePhoto`, `bff/annotations/site-photo-subject.ts`):
the queue and the operation ask the same question, so a PDF that arrived
labelled as an image, or an SVG drawing, is never checked and is
refused with `not_a_photo`. Preview: `/dev/file-preview?variant=photo|photo-checked|photo-clear`.
The photo's side panel shows the result quietly once it exists, "Shows 2 open
marks fixed" with those marks, or nothing (`site-photo-findings.tsx`).
The agent runs the same check on demand through
`POST /api/documents/[photoId]/site-photo-check`, operation `site-photo-check`
(an older photo, or a check again);
`GET` on the same path (`site-photo-check-get`) reads the last check back.
`checkSitePhoto` needs write on the photo, lists the project's open marks the
reader may see (measurements left out, at most 96, none on the photo itself or
in a restricted folder) and forwards them to `POST /v1/site-photo-check`. The
decision model is asked which mark the photo shows, among each mark's note and
a crop of its plan, in batches of 24 with "none of them", and for every mark it
picks at 0.5 or more whether it looks fixed, is still there or needs a look
(ADR-0064, use 17). The verdict is shown in time order, each image after its
own label: the note, then the plan crop "as drawn when the note was written",
then the photo "taken later", and it is asked from the photo alone. The crop is
the mark's own revision, which is the state the note speaks of; a plan that
still draws the old state is no evidence that the building does, so a door the
photo shows built in reads as fixed although the plan draws only the opening:

| Verdict | Said as | When |
|---|---|---|
| `fixed` | Looks fixed | the photo shows the note dealt with, at 0.5 or more |
| `still` | Still there | the photo shows the problem as it was, at 0.5 or more |
| `unclear` | Unclear | the model chose it, was below 0.5 on the others, or the verdict did not run |

Each mark the photo shows keeps it as evidence (`mark_site_photos`, one row per
mark and photo; a recheck replaces the verdict and, when it ran in full, drops
the marks it no longer found). The mark's thread names the photo and its
verdict. The check itself never resolves. A check whose decision did not run
answers `failed` or `partly`, never "the photo shows none", and keeps the
earlier links.

**Back to who raised it.** Where a mark's newest photo shows it fixed and the
mark is open, the ball goes back to who raised it (`looksFixedOnPhoto` in
`lib/review-balls.ts`, the rule in `sitePhotoProposalOf`): its row sits in their
"Waiting on you" and reads "Looks fixed on the site photo of <date> · confirm"
(the date the photo was taken, else its upload), its ball line reads
"{productName} → <who raised it> · confirm" (`ballOfCard` in `thread-card/ball-line.tsx`),
and the card names the photo
with two presses (`thread-card/site-photo-lines.tsx`). "Close it" resolves the mark and leaves a reply naming the photo
and its date; "Not yet" stores who said it and when on that mark and photo
(`dismissed_at`, `dismissed_by`, migration 0295), and a recheck keeps it, so the
same photo never asks again while a newer one may. "Still there" and "Unclear"
ask nothing. Both presses are
`POST /api/documents/[photoId]/site-photo-check/[annotationId]` with
`decision` `close` or `not_yet`, operation `site-photo-proposal-decide`.

## The agent

The agent reads the same facts the UI does, through the knowledge layer.

| Tool | What it does with Fassungen | Code |
|---|---|---|
| `list_files` | Marks a row that a person replaced („ersetzt durch X (bestätigt)“), then rows that share a title-block number („aktuelle / ältere Fassung laut Plankopf“), then the name reading. A confirmed link beats the sheets, which beat the name. Prints `Plankopf: Nr. …, Index …, Stand …` | `packages/knowledge-layer/src/knowledge_layer/browse/rows.py`, `confirmed_revision_marks`, `title_block_marks` |
| `list_files(revisions_of=…)` | The whole chain of one document, newest first, with Index and date, upload date and what changed against the one before. The chain follows a confirmed link in both directions, the same title-block number and the name series, transitively. The index keeps only a document's current version, so a file uploaded again under its own name reads as one file whose change note compares it with that earlier upload, never as its only Fassung | `browse/revisions.py`, `render_revisions`, `_chain_members`, `_chain_order` |
| `list_files(revisions_of=…, compare_to=…)` | What changed between two Fassungen of the chain: the Plankopf, pages aligned by their text, values that moved in printed lines, quantities and dimension strings from the drawing analysis, and tables row by row. No model call; the stored change line rides along when its basis is exactly that older file. When `compare_to` names a file that is no Fassung of the chain, the two are compared the same way as two different documents, first → second, with no older or newer and no change line ([below](#two-different-documents)) | `browse/compare.py`, `resolve_compare`, `compare_files`; `packages/agent/src/agent/knowledge/revision_diff.py`, `table_diff.py` |
| `knowledge_search` | Leaves confirmed older Fassungen out of the ranking on the user shelves, so an older state cannot outrank its replacement on similarity. Says „Ältere Fassungen ausgeblendet: …“. `file_name=…` bypasses the exclusion, and when the named file is an older Fassung the result carries the same line `read_passage` gives („Ältere Fassung: … ist durch … ersetzt“, the end of the chain). The base corpus is untouched | `packages/knowledge-layer/src/knowledge_layer/register.py`, `_superseded_files`, `_named_older_revision_notice`; `document_metadata_store.get_superseded_files` |
| `read_passage` | Reading an older Fassung is allowed, because „Index B“ and „die alte Fassung“ ask for it. A one-line notice names the current one and tells the answer to say it read the older state | `packages/knowledge-layer/src/knowledge_layer/read_passage/revisions.py`, `_current_revision`, `_older_revision_notice` |
| Inventory | A row suffix carries only the confirmed link, never a suggestion | `packages/agent/src/agent/knowledge/inventory.py` |

A citation of an older Fassung says so. The citation peek shows „Ältere Fassung –
aktuell: …“ with a button that opens the current one
(`features/chat/components/CitationPeek.tsx`, `OlderRevisionLine`;
`features/chat/hooks/use-open-current-revision.ts`). The link is visible to the
peek only if the reader may open the newer document.

### Two different documents

„Vergleiche die Raumliste mit dem Raumprogramm“ names two files that are not
Fassungen of one document. `resolve_compare` looks for `compare_to` in the chain
first and, when it is not there, among the other files of the turn's rows on the
same shelves (`restrict_rows_to_turn`, so a shelf the turn did not ask for, a
restricted folder's collection and a held upload are not in it). One match is
compared; none or several are refused with the names to choose from. The report
says that neither file is the older state, reads every „→“ as first file → second
file, and tells the answer to name both files as its basis and to read the place
beside a difference before stating it. A licensed copy is refused: its text is
given only as a cited passage (ADR-0164), so the agent reads the passages and
holds them against the other file itself.

A stored suggestion is advice to a person and is not shown to the agent's model.
What the agent sees is the confirmed link and two readings, the sheets and the
name, each labelled as what it is.

## Notifications

`document.new_revision` is one inbox item per recipient (`lib/documents/revision-notify.ts`).

- **When.** A person confirms a link; a same-name version is published; or an
  upload settles after screening. A link written at ingestion exists before the
  job ends, so `announceSettledVersions` (called from
  `lib/upload-batches/settle.ts`) tells people the moment the document is
  readable.
- **Who.** The people assigned to the older document and its uploaders, and
  everyone working on an open Anmerkung the new Fassung leaves behind (its
  `markParticipants`: who set it, its Zuständige, who delegated it, answered or
  was mentioned in it; for a same-name version the open marks set on another
  version, for a link every open mark of the older document), minus the person
  who made the change, then cut to those who may open both documents. The row
  then says how many open marks to check and from which Fassung („4 offene
  Anmerkungen aus Fassung 2 prüfen“; „aus der vorigen Fassung“ when they sit on
  several, or on another document): `openMarks`, `marksRevision` and the
  `variant` that picks the words (`openMarksFacts`). Each is carried on in the
  Prüfansicht ([`document-annotations.md`](document-annotations.md#a-mark-goes-on-with-a-new-fassung)).
- **Who, for a quiet upload.** The upload batch that brought the newer
  document can narrow that to the mark participants alone
  (`upload_batches.revision_notice = 'marks_only'`, migration 0195):
  `announceSettledVersions` looks up the batch each settled document carries
  (`findMarksOnlyBatchIds`) and passes `audience: 'marks_only'`, which drops the
  assignees and uploaders before the access cut. The next Fassung of an
  E-Mail-Verlauf is news to nobody else, but a mark it leaves behind must not be
  orphaned silently. With no open mark nobody is told, and the Fassung is still
  claimed, so a later re-read does not announce it to everyone. A batch opened
  by the browser or an agent is always `all`: only a server-side caller sets
  the column. The `upload` transition's own announcement (`version-effects.ts`)
  carries no audience; for a person's upload it says nothing, because the new
  bytes are held until screened, and the settle hook is the one that tells.
  The agent's notice of a cross-name Fassung is not people being told and does
  not read the column. The document check (ADR-0130) reads its own,
  `runs_document_check`: off, no document of the batch is checked, so a
  conversation's next Fassung buys no model call, while a mail's attachments
  keep the check a filed drawing is worth.

  | Upload batch | `upload.completed` | Filing reviews | Intake reading | `document.new_revision` | Document check |
  |---|---|---|---|---|---|
  | A person's upload (default) | yes | yes | yes | `all` | yes, where the office has it on |
  | `announces_completion` off | no | | | | |
  | `reviews_filing` off | | no | | | |
  | `starts_intake` off | | | no | | |
  | `revision_notice = 'marks_only'` | | | | mark participants only | |
  | `runs_document_check` off | | | | | no |
- **What.** The first line of the change summary, at most 200 characters, and
  only when the summary was written against the older document of THIS
  notification (its basis). A summary against the earlier upload under the
  newer document's own name, or against a third document, describes another
  comparison, possibly with a document the recipient may not open, and is left
  out (`changeSummaryAgainst`, `changeAgainstName`). The
  names are the documents' display names without the file extension
  (`revisionRowNames`), unless the two would then read the same. Who made the
  change is the row's `actorUserId`, resolved to a name when the inbox is read,
  so the row reads „Sabine Gruber hat eine neue Fassung von „Grundriss EG
  Index B“ hochgeladen“ with the excerpt as its only body.
- **Next move.** For a link across two names the row's first action is
  „Fassungen vergleichen“: `…?doc=<newer>&compare=<older>`
  (`features/documents/lib/revision-compare-link.ts`), which the files workspace
  reads (`hooks/use-compare-param.ts`) to open the preview with the visual
  comparison on top. „Mit {productName} besprechen“ follows it.
- **Once.** Each Fassung is announced once: `notifyNewRevision` claims the newer
  document and the item's anchor (the new version, or the older document for a
  link) in `document_revision_announcements` (migration 0130) before it writes,
  and writes only when the claim took. The settle hook runs on every re-read
  („Erneut lesen“, the folder brief's bulk re-read, a retry), and without the
  record a person assigned since, or whose item had aged out, was told again.
  The claim is taken only once both documents are screened, so a held upload is
  announced when it passes, and a failed announcement gives it back. A
  recipient who still holds the item is skipped too, not folded, so a read item
  is never marked unread.
- **Never fails the caller.** `announceNewRevision` is detached and logs.

## Piloti notices a new Fassung

Where the office switched it on (WorkOS flag `piloti-notices`, off by default),
a Fassung under another name is compared without anyone asking, and what moved
is proposed as marks on it ([ADR-0130](../adr/0130-piloti-notices-a-new-fassung.md),
`apps/workspace/bff/revision-notice/`).

1. **Queued.** `notifyNewRevision` queues a `revision_notice` job right after it
   claims the announcement of a cross-name Fassung, so once per Fassung; the
   job id is uuid5 of the pair, and it waits `REVISION_NOTICE_DELAY_SECONDS`
   (120 s). A same-name version is not noticed: its older bytes left the index
   when it was published.
2. **As the person who made it.** The job runs as the announcement's actor (the
   uploader, or the person who confirmed the link), resolved from WorkOS when it
   runs, and asks the switch again from their session, then their budget
   (fail-closed). Every check of a click on „Vergleichen“ holds: both readable,
   neither held, one collection, no restricted folder.
3. **Which pages.** `POST /v1/collections/{c}/revision-pages` reads the changed
   pages of the newer Fassung from the index (`revision_diff.changed_pages`), no
   model call. Nothing changed: silence. A scan with nothing read: the first
   pages. At most `REVISION_NOTICE_MAX_PAGES` (3).
4. **What changed.** `compareRevisionPage` with `purpose: notice`, the compare a
   click runs, queued as `bulk` and traced with `purpose` in its metadata; the
   route returns the generation's `trace_id`.
5. **What it leaves.** Each box becomes a proposed `hint` on the new Fassung
   through `runAgentAnnotationRequest` (`op: propose`), its body what moved
   against which Fassung, its basis „Bildvergleich … nicht geprüft“. One message
   in the person's thread about the document names the pages compared, the
   proposals and the pages not looked at, and carries the trace id; the marks'
   change rows point at it, so a decision on a mark is a `piloti-decision` on
   that trace. One inbox row, `piloti.revision_checked`, opens the Prüfansicht at
   the first mark. Nothing found writes nothing but the score. Marks, basis and
   message are in the person's language (`personLocale`: their own choice, else
   the office's default, else German), and a place read from the drawings is
   worded from its `change` data by the same words the compare view uses
   (`apps/workspace/bff/documents/revision-change-words.ts`), never from the backend's label.
6. **Measured.** `revision-notice` (how many marks) on the trace of the first
   compared page.

It never links, unlinks, sets a mark open or says whether a change is allowed.
Checking what a new document states against the project's other documents is
the second notice, the `document_check` job: a headless turn that proposes cited
marks only where facts disagree, queued for a first upload too
(ADR-0130, „Second slice“). Its instruction, like a plan check's run request,
names the language to write in (`personLocale`, `writtenLanguageLine` in
`apps/workspace/bff/turns/written-language.ts`), and the agent takes no answer language from the
wording of a turn the workspace wrote (`SENDER_WRITTEN_TRIGGERS` in
`common/question_language.py`): before, the English instruction made the turn
English and the marks followed whatever the sheet printed.

## A new revision's unasked changes are items

Every new revision of a PDF drawing is laid on the one it replaces, and each
difference nobody asked for becomes a numbered review item, `kind = 'change'`
([ADR-0215](../adr/0215-a-revisions-unasked-differences-are-items.md)). It needs
no switch and no model: the comparison is geometry only, from the two files.

1. **Queued.** `notifyNewRevision` queues a `revision_changes` job in the same
   transaction that claims the announcement, for a same-name version and for a
   confirmed link alike (`planRevisionChanges` in
   `apps/workspace/bff/drawing-reviews/changes-queue.ts`). The job id is uuid5
   of the pair, so a second announcement or a retry queues nothing new.
2. **As the person who made it.** The job runs as the announcement's actor
   (`resolvePinnedRequesterSession`), reads both documents through
   `SCREENED_ONLY` and stops while either revision's bytes are held. A
   same-name version is compared with the version before it; a confirmed link
   with the older document's published version.
3. **Laid on each other.** `POST /v1/revision-items` (`agent.knowledge.revision_items`)
   aligns each page by the texts both print once, else by the page itself,
   else by two grid points a person picked. Per page it answers `aligned`, with
   how (`aligned_by`, the grid labels, the largest deviation in mm on paper, the
   shift it detects from), the differences found and the open marks of the
   older revision answered (`changed_here`, `no_change_here`, `drawn_elsewhere`,
   `not_found`); or `failed`, with its reasons (`scanned`, `axes_unread`,
   `page_size`, `few_shared`, `too_different`, `points_apart`, …). At most 12
   pages and 60 changes per page are listed; the rest are counted (`left_out`).
4. **Kept.** One `revision_comparisons` row per page of the pair holds that
   answer. Only an aligned page writes items: each difference is one item,
   shared with every guest of the round, numbered after the highest number the
   sheet's earlier documents gave (`sheetNumberFloor`), and written once
   (`found_in`, `found_at`), whatever reruns.
5. **A failed page.** The panel says why and that nothing is listed or pinned.
   Where two points can help (`axes_unread`, `page_size`, `few_shared`,
   `points_apart`), a person with write access picks the same two grid points on
   each revision (`POST /api/documents/{id}/review/changes/align`); the page
   goes back to `pending` and the job runs again with them, for that page alone
   (`pages` in its payload), so a page that aligned before keeps its items as
   they are. A page still `pending` once that run is over (skipped, failed on
   its last try, never queued, or the same points tried before) is `failed`
   again and waits for other points (`releasePickedPages`).

The panel reads it through `GET /api/documents/{id}/review/changes`
(`readRevisionChanges`): the current version's comparisons, the answers on the
aligned pages, the revision's number and uploader, and the bulk notes. The
header counts the unasked changes and the asked items the revision touched
(`changesHeader` in `ui/features/documents/lib/revision-changes.ts`); the lens
narrows the list to those and counts the rest under "Also waiting on you", so
nothing open drops out of a count. On the sheet the lens keeps those items and
whatever waits on the reader as pins and turns every other pin into a dot
(`inLens` in `review/review-page-layer.tsx`); opening a person's group narrows
the sheet to that group instead. Noting by area or by kind skips the guarded
changes (a level, a dimension, a fire rating) and records one bulk note
(`annotation_bulk_notes`).

## Privacy

| Rule | Where it holds |
|---|---|
| A held or unscreened document's name or content never reaches a model, or a reader who may not see it (ADR-0086, ADR-0087) | `held_file_names` removes held and in-flight names from the judge's candidates, and when the job store cannot be read nothing is suggested. `derive_suggestions` does the same. The BFF refuses a held document in the link, compare and `revisionOf` paths with a 404. `revision-notify.ts` re-reads both documents with the screened-only reader before it writes a row |
| An earlier upload's bytes reach a person only if a passing verdict judged them | `mayReceiveVersionBytes` (`version-content.ts`) on `…/versions/{id}/file` and `/content` (and so the diff): bytes a passing verdict judged (`versionBytesPassedScreening`), or the uploader and the quarantine's reviewers (`maySeeHeld`). Everyone else gets a 404, and the version listing's `bytesReadable` keeps the timeline from offering it. Each version records its own verdict, below |
| A name the reader may not open never reaches the browser | `resolveRevisionLinks` drops a reference it cannot resolve, and a change summary that describes it. `loadRevisionLinks` resolves names only to documents of the same collection, active, visible to this reader and outside a closed folder |
| The history walk drops what the reader cannot see | `walkHistory` follows `supersedes` breadth first (cycle-safe, at most 40), then each entry is looked up with the reader's visibility. A hidden direct predecessor leaves the document's own facts empty while older Fassungen behind it may still show |
| A restricted folder is never compared by a model | 422 `restricted_folder` in `compareRevisionVisually` |
| GPS never goes to a model | A photo's latitude and longitude are stored for the BFF and are never printed into a prompt (`factory.py`, `set_document_capture`). The judge and the change summary read name, Dokumentart, tags, summary and title block, none of the capture facts |
| Traces carry no pixels | `revision_compare.traceable` replaces each page image by its size before it reaches Langfuse |

### Each version carries its own screening verdict

A verdict lives on the item (`documents.screened_hash`, ADR-0086), and a
re-upload resets it, because the new bytes are unscreened. So the verdict about
an earlier upload's bytes is kept on its version: `document_versions.screened_hash`
(migration 0131) is the `content_hash` of those bytes when a verdict passed them.

- **Written with the item's verdict, by one writer.** `recordVersionVerdict`
  (`lib/documents/repository.ts`) runs in the transaction that records the
  item's verdict. When the reconcile settles a job as `completed` with a passing
  outcome, every version of the document holding the bytes that job judged
  (the hash the dispatch recorded) is marked. A quarantine of those bytes clears
  the mark, so the latest verdict about the bytes is the one on record. A
  reviewer's release marks the released bytes. A forked draft carries its
  source's value with the bytes it copies.
- **Read by one rule.** `versionBytesPassedScreening` (`document-reader.ts`):
  the item must have passed, and a version holding a person's upload
  (`published`, `superseded`) must hold bytes a passing verdict judged, its own
  (`screened_hash = content_hash`) or the item's. Workflow text follows the
  item, the agent's own documents are never held.
- **So** a member opens, downloads and compares every screened earlier upload,
  and an upload replaced while it was still being read, after its reading
  failed or while quarantined stays closed to everyone but its uploader and the
  reviewers.
- **Backfill (0131).** A version was marked where the rows prove a pass about
  exactly its bytes: the item's passing verdict about them, or a reviewer's
  release of them (`screening_released_hash`) that no current quarantine of the
  same bytes overrides. A version superseded before 0131 whose item verdict a
  re-upload had already reset carries no proof and stays closed to members, as
  it was before. `scripts/rls-test-db.sh` checks the rule row by row.

## Observability

| Model call | Where it runs | Langfuse |
|---|---|---|
| Title block | Inside the drawing analysis, the vision call that reads the page | No generation of its own. Ingest spend is on the usage ledger as `activity=ingest` |
| Page map | Two decisions per page at ingest (`ingest:page_map`) | Generation `decide.ingest:page_map`, its answers as numbers, never the page image |
| Sheet look | One decision per new upload without a drawing number (`revision:sheet_match`) | Generation `decide.revision:sheet_match`, never the thumbnails |
| Judge and ingest-time change summary | On the summary model at ingest (`record_revisions`) | Same as above |
| Change summary at confirmation | `PUT /v1/collections/{c}/revision` | Generation `change-summary` |
| Visual compare | `POST /v1/collections/{c}/revision-compare` | Generation `revision-visual-compare`, pixels left out |

`apps/agent-host/tests/test_model_calls_are_traced.py` keeps both route calls
observable. The catalogue of trace names is in
[`langfuse.md`](../observability/langfuse.md).

## From upload to answer

```mermaid
sequenceDiagram
    autonumber
    actor P as Person
    participant UI as Upload dialog
    participant BFF as BFF
    participant IN as Ingest job
    participant KL as Knowledge layer<br/>document_metadata
    participant PV as Preview
    participant AG as the agent

    P->>UI: drops EG_Grundriss_Index_C.pdf
    UI->>BFF: probe the names (revision-candidates)
    BFF-->>UI: continues EG_Grundriss_Index_B.pdf
    UI-->>P: Als neue Fassung von Index B ablegen?
    P->>UI: ticks it
    UI->>BFF: upload with revisionOf
    BFF->>BFF: resolveRevisionOf (access, shelf, screening)
    BFF->>IN: POST /v1/ingest with revision_of
    IN->>IN: read pages, title block from the vision call
    IN->>KL: summary row, revision_facts
    alt chosen at upload
        IN->>KL: superseded_by on Index B, change summary on Index C
    else not chosen
        IN->>KL: revision_suggestion (title block, else name, else judge)
    end
    BFF-->>P: inbox: new Fassung, first line of what changed
    opt suggestion only
        PV-->>P: Ist das eine neuere Fassung von …?
        P->>PV: yes
        PV->>BFF: PUT /api/documents/[id]/revision
        BFF->>KL: PUT /v1/collections/c/revision
    end
    P->>AG: What are the dimensions of the ground floor?
    AG->>KL: knowledge_search leaves Index B out
    KL-->>AG: passages from Index C, notice: older Fassungen hidden
    AG-->>P: answer from Index C, citation opens Index C
    P->>AG: What changed between B and C?
    AG->>KL: list_files(revisions_of=…)
    KL-->>AG: chain, newest first, with change lines
```

## Revisions in the drawing review

The drawing view counts revisions as the versions of ONE document
(`document_versions`, `published` and `superseded`), numbered by
`version_number`, the number a review round names (`drawing_reviews.version_id`,
ADR-0210). A Fassung link across file names (above) is not a revision here.

**The list** (`GET /api/documents/{id}/revisions`, `listSheetRevisions` in
`bff/documents/sheet-revisions.ts`) reads the versions, the sheet's items and
its rounds after `getAccessibleDocument` read the sheet. Per revision:

- **Title block.** `document_versions.title_block_code` and
  `title_block_issued_on` (migration 0302). The knowledge layer reads only the
  current bytes, so the reading is kept on the version the first time the list or
  an upload check sees it while its `content_hash` still matches
  (`currentTitleBlock` in `revision-title-block.ts`); a revision replaced before
  anyone looked has none and the row says „uploaded“ instead of „issued“.
- **Review.** The round whose revision number is this one, else a round started
  while this revision was current.
- **What it brought** (`broughtBy` in `sheet-revision-facts.ts`): items of kind
  `change` raised on it, and items marked done while it was current.

**One revision** (`GET /api/documents/{id}/revisions/{versionId}`,
`readSheetRevision`) answers its review read-only and its items: those raised on
it (by `version_id`, else by when they were raised) and those earlier revisions
still had open when it came. Each is `open` or `closed` as of `asOf`: when the
revision after it was replaced in turn, so what the next revision did about an
item counts („closed in Revision 3“ on Revision 2); for the current revision and
the one before it, now. The client cuts replies, notes and done marks at the
same moment and makes every item read-only (`asTheyStood` in
`ui/features/documents/lib/sheet-revisions.ts`); the file comes from
`/api/documents/{id}/file?versionId=`.

**In the view.** `useDocumentReview` holds the revision on the stage and the
changes against the one before, so the pins, the list and the cards follow an
older revision without asking (`useRevisionView`, `useRevisionChanges`, for a
drawing the office reads; a guest has neither). On an older revision nothing
takes a new item: Annotate stays in the pill, greyed, saying why, while
measuring and asking the agent stay on. `revisions-in-review.tsx` mounts the
menu, the changes chip, the "Revision 3 | Revision 4" segment and B held (the
revision before, by the comparison's `olderVersionId`, in place), "Swipe to
compare" beside the segment (the same two revisions in the compare's swipe
mode, on the page in view, each side named by its revision), the bar back
to the current revision, its read-only panel (the list's bottom sheet below
desk width, `presentation="sheet"`), and the upload's warning and receipt. An
older revision draws every pin it held, a closed one with its check. While the
segment shows the older revision, "Showing Revision 3" stands under it beside
the B key; a touch screen gets the words without the key, and no hold hint.

**The older-file check.** An upload that replaces a document (`destinationFor`
answers `replace` in `shelf-upload.ts`) and asked to be warned
(`olderRevision: warn`, the default of `POST /api/documents/{id}/revisions`,
opt-in on `POST /api/documents/upload`) reads the file's text layer on the page
and in the box where the page map found the sheet's title block
(`readUploadedTitleBlock`, pdf.js, at most 2.5 s) and compares it with the
current revision's (`isOlderTitleBlock`): a lower code of the same kind is
older, a higher one never; equal or incomparable codes fall to the issue dates.
Older is a `409` with `details.reason = older_title_block` and both readings;
the person answers with `olderRevision: accept`. No reading on either side, no
warning. Warned or not, a replacing upload first stamps the current revision's
title block on its version (`keepCurrentTitleBlock`), so the revision list
still shows its code and date once the new file is current.

## Known gaps

- **An earlier upload superseded before migration 0131 may stay closed to
  members.** Where the item's verdict about it had already been reset by a
  re-upload, nothing on record proves its bytes passed, so the backfill left it
  unmarked and only its uploader and the reviewers open it. Nothing re-screens
  such a version today; a reviewer's release is per document, not per version.

- **A re-read after a failed first ingest loses `revision_of`.** `reingestDocument`
  dispatches without it (`apps/workspace/bff/documents/reingest.ts`), so the
  confirmed link is never written. The file falls back to the ordinary path: a
  title-block, name or content suggestion, which a person must confirm again. If
  none of the three fires, nothing is offered.
- **Visual compare of two same-name uploads is not supported yet.** The compare
  view loads pages by document id. Two versions of one document get the text
  comparison only (the TODO in `components/document-revisions.tsx`). Linked
  documents under different names compare visually.
- **Compare is page for page.** Page `n` of the older Fassung meets page `n` of
  the newer one. A sheet added in the middle shifts every pair after it. The
  change items share this.
- **Only a moved piece has a dashed line of the revision before.** A change in
  place has no other place to draw: its card leaves the dashed line out, and the
  older revision is seen by holding B. A moved piece keeps where it stood
  (`change.beforeBox`, drawn by `ChangeBeforeOutline`).
- **The number floor covers the change items only.** A mark a person sets on a
  replacing file still counts from that file's own highest number.
- **Geometry is exact for what the file holds, not for what it shows.** A wall
  plotted as a filled polygon is read by its edges; AutoCAD SHX text is linework,
  so its change reads as „Linien geändert“, not as old and new text; a raster
  image placed in the PDF is not compared. The title block is compared like the
  drawing: a new Index or date is a change.
- **Live vision quality is unmeasured.** Title-block reading and the change boxes
  are tested against fixtures and mocks. No set of real drawings has been scored
  for the Index and number the model reads, or for how many boxes land on the
  right spot. Treat both as suggestions, as the UI does.
- **The change summary compares descriptions, not drawings.** It can miss a
  changed dimension, and the UI says so. Only what a title block prints (number,
  Index, scale) comes from the sheets themselves. The visual marks are the check on the
  page itself.
- **A revision's title block is kept only once it was read.** Nothing stamps
  it when ingestion finishes; the list and every replacing upload do. A
  revision replaced while its own reading was still running carries no code or
  date.
- **The older-file check covers the same document only.** An upload that
  continues another document through `revisionOf` is not compared.
- **One title block per document.** The first page that names the document or its
  state is stored. A set of sheets under one file name has one number and one
  Index.
- **The link lives on the knowledge layer, not in the BFF database.** A document
  purged on one side leaves a dangling name, on purpose while the purge can be
  undone (above). The BFF drops a reference it cannot resolve, and the search
  query checks that the newer row still exists.
- **Only the Fassung facts are kept across a purge.** The row's person-set tags,
  topics, Dokumentart and display title go with it; `POST /v1/ingest` carries
  only `folder_path` (and `revision_of`) back when the document is read again.
- **Restricted folders cannot be compared** by a model.
- **A comparison is two files.** Three or more files, a folder against a folder
  and a file against a Richtlinie or Norm are read and held together by the agent,
  not by `compare_to`. Nothing in the Files pane starts a comparison of two
  different documents; it is asked for in the chat.
- **A list is compared as the index holds it.** A table the ingestion did not read
  as one (a scan, a drawing's schedule) is compared as printed lines or not at
  all. Rows are matched by one column; a list whose rows are identified only by
  two columns together is matched in its order. At most 60 deviating rows per
  table are listed, and the report says when it is cut. Tables of a PDF that
  have no caption and the same header are read as one list, so two such lists
  in one file are compared together.

## Where to change what

[`where-is-what.md`](where-is-what.md) lists the owning module for each piece
above. The ingestion contract is in
[`document-ingestion.md`](../technical-reference/document-ingestion.md),
the routes in [`python-endpoints.md`](../api/python-endpoints.md) and
[`bff-routes.md`](../api/bff-routes.md).
