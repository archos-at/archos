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

**A document the agent filed takes a same-name upload like any other.** Its row
keeps a storage name of its own, `generated/<document id>/<name>`, and shows its
title as `display_name`; an upload under either name is its next version. The
unique index, the upload's lookup (`findLiveDocumentByFilename`) and the upload
dialog's name probe read the same rows, `underLiveNameIndex`
(`bff/documents/visibility.ts`). When a person's document is stored
under the very name the agent's only shows, the upload goes to the person's.
An upload that already knows its document (`POST /api/documents/{id}/revisions`,
a move answered „Ersetzen“) names it by id, `onConflict: { replaces: id }`, and
looks up no name.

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
| Title block | The Plankopf: document number, Index, date, scale, title, read by the file service and pushed as the document's sheet facts | Same `document_number` means same document. Higher Index, else later date, means later state | None in the backend | `packages/agent/src/agent/knowledge/title_block.py`, `packages/knowledge-layer/src/knowledge_layer/learned.py` |
| LLM judge | Name, Dokumentart, tags and one-line summary of up to eight candidates in the collection | Whether the new file is a newer Fassung of exactly one of them, after its first read ([After a read](#after-a-read)) | One, on the summary model | `packages/agent/src/agent/knowledge/document_revisions.py`, `packages/knowledge-layer/src/knowledge_layer/after_read.py` |
| Derived on read | The rows already stored: title blocks first, then the name grammar | A suggestion for documents whose rows hold no suggestion | No | `packages/knowledge-layer/src/knowledge_layer/revision_suggestions.py`, `derive_suggestions` |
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

The file service reads a drawing's title block and reports it as the document's
sheet facts. Nothing is taken from the file name, and a field that is not printed
stays empty.

- `knowledge_layer.learned` writes it with `set_document_revision_facts` right
  after `register_summary`. A document read again without a title block clears
  the old record.
- A title block beats the file name, because it is what the office printed on
  the sheet. `compare_revisions` answers „unknown“ rather than guess when one
  side has an Index and the other has none, or when a letter meets a number.

### After a read

When the file service pushes an office document as `searchable` with a file the
learned route has not read before (`learned_revisions.file`), the route writes the
row and starts one step on the `document-after-read` Hatchet workflow
(`packages/knowledge-layer/src/knowledge_layer/after_read.py`), served by the
folder-cards worker. The push is answered before the step runs. The step's input
holds ids only: collection, document, file, organization and whether the file
holds drawings.

- **Revision judge**, for a document's first file. Candidates are the other
  documents of the collection with a summary, no newer Fassung, not being read and
  not refused. A drawing whose title block identifies nothing is matched first by
  its first page against the eight newest PDF sheets (`match_sheet`, the
  `revision:sheet_match` decision, 0.8 or more); otherwise `judge_revision` reads
  the candidates on the platform summary model. The verdict is stored as the
  document's `revision_suggestion`, with the older document's id.
- **Change summary**, for a later file of the same document. The route keeps the
  summary the row held before the new file was written
  (`learned_revisions.previous_summary`); `summarize_change` compares it with the
  new one and stores `change_summary`. A step whose file is no longer the last one
  read writes nothing: the newer read starts its own.

A step that cannot run says which fact it lacks: its result and an info log name
the row, the summary, the summary before, or the organization the sheet match
fetches pages with. A push of the same file again (a re-declaration the service
placed without reading) starts no step. A base-corpus text starts none. When
Hatchet cannot be reached, the step is logged and not retried.

A person's `revision_of` choice at upload is linked by the BFF once the push
settles the newer document (`linkChosenRevision`, `bff/documents/revision-service.ts`,
run by the `reading_settled` job). The choice stays on the upload
(`metadata.filingChoice.revisionOfId`) until the link holds: while the backend
does not know the newer document yet (a 404 from `PUT
/v1/collections/{collection}/revision`) the link waits 1 s and 4 s and tries
again, and the job's own retries try twice more. Before each try, the first too,
the job reads the newer row again and stops once its choice is spent, so a
„Nein“ or a link a person gave since the job read the row is neither overridden
nor joined by a second one. A request that timed out or met a 5xx reads the
newer document's links back, and finishes as linked when the backend holds the
pair after all; when those links cannot be read either, the attempt fails and
the job tries again, without marking the choice, and after its last attempt the
choice waits out its hour. A pair the backend refuses (400, 409, 422) forgets the
choice: the file stays uploaded and its suggestion asks, as without a choice. A
404, 5xx or timeout on the last attempt whose links could be read is marked
(`revisionLinkFailedAt`), and a
choice still waiting an hour after it was made (`chosenAt`, written with it, so a
replace upload onto an older row counts from its own upload;
`CHOICE_OUTLIVES_ITS_JOB_MS`, longer than the job and its retries take) counts
the same: the plan's one line
asks for it instead of a suggestion: „Als neue Fassung von „EG“ abgelegt, aber
noch nicht verknüpft. Verknüpfen?“ (`basis: 'upload'`, `revisionQuestionOf`,
`bff/documents/revision-question.ts`). When the chosen document can no longer be
asked about (archived, or the person cannot write both), the line falls back to
the suggestion. When the pair is already linked, because the backend kept a link
whose answer the job never read, the question finishes it as the job would have
(`finishChosenRevision`: the older one replaced and its number floor handed on,
the choice spent, the new Fassung told; each step is safe to run twice) and asks
nothing. „Ja“ links it as any answer does, and a link by hand
spends the choice. Every link, by hand or chosen at upload, hands the older
document's highest Anmerkung number to the newer one as its floor
(`keepNumbersAboveReplaced` from `markSuperseded`), so a carried Anmerkung keeps its
number there ([numbers](../design/document-workspace/anmerkungen.md#the-draft)). A link the upload made tells people as a link by
hand does (`announceChosenRevision`, `bff/documents/revision-notify.ts`): the
comparison runs and the inbox row follows it. When the upload's batch cannot be
read for whom it tells, it tells as an upload outside a batch does.

A suggestion carries `of`, `confidence`, `reason` (German, at most 160
characters), `basis` (`title_block`, `name`, `content` or `sheet`), `dismissed` and
`dismissed_of`: every file a person refused as the older Fassung of this one.
A refused pair is not offered again, by a suggestion derived on
read or by a later write: `set_revision_suggestion` keeps the refusals and stores
a suggestion that names a refused file as dismissed. A record written before the
list existed (one `of` with `dismissed: true`) reads as one refusal
(`document_metadata_store.dismissed_revisions`).

### Suggestions derived on read

A document has no stored suggestion until a person decides one. When the listing
is read, `derive_suggestions` computes one from the rows: the same
`document_number` with a later Index or date (`basis: title_block`), else the
index or date in the names (`basis: name`, confidence 0.9). It is stored nowhere,
and it is never made for a pair a person dismissed or linked, or for a file that
already has an open suggestion. When the sheets
say the name's newer file is not the later state, the sheets win and nothing is
suggested.

## How a person confirms

| Where | What happens | Code |
|---|---|---|
| **Upload dialog** | The dropped names are read with the grammar and probed against the shelf (`POST /api/documents/revision-candidates`), each with the folder it lands in (`PlannedFile.landsInFolderId`: the existing folder, or the nearest existing one above a folder the upload creates). Only documents of the collection that folder files into are offered, because a restricted folder is a collection of its own (ADR-0087) and a link lives in one. A name that continues a document offers „Als neue Fassung von X ablegen“. Forty such names become one decision with „Alle als neue Fassung ablegen“. | `lib/documents/revision-candidates.ts`, `features/documents/lib/revision-proposals.ts`, `components/folder-upload-dialog.tsx` |
| **Preview** | The section asks „Ist das eine neuere Fassung von …?“ with the reason and the basis. Yes links. No dismisses the suggestion. | `components/revision-notices.tsx`, `components/document-revisions.tsx` |
| **Older data** | The same question, on the file, from the suggestion derived on read. | `revisions.derive_suggestions` |
| **On the plan** | `GET /api/documents/[id]/revision-question` puts the newer document's open suggestion as one question, „Neue Fassung von EG, Index A? Ja · Nein“, only to a person who may link both documents, and null once linked or refused. When both were uploaded as sets (two upload batches), its `sheets` add every other sheet of the newer set whose own suggestion names a sheet of the older set, up to 40, so a set is asked once. `POST` with `{ older, answer }` links (`yes`) or refuses (`no`) every sheet through `setRevisionLink`; a sheet another reason refuses is in `skipped`, and a question that names another document now is `409 question_changed`. The one document view asks it over the plan, while no measuring tool is in hand, and reads the comparison again after „Ja“; the Fassungen section in Details does not open itself for the suggestion while the plan asks it (`askedOnPlan`). | `lib/documents/revision-question.ts`; `features/documents/components/document-view/link-question-line.tsx` |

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
declaration to the file service has no field for the choice, and the backend runs
no step after the read (above), so the read writes no link: a link is written
only by the PUT below. A file the screening holds (ADR-0086) is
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

The link is a fact on the knowledge layer's row, and the row goes whenever the
file service pushes the document in a state that is not searchable. The BFF
declares the document again and the service pushes; nothing in the BFF deletes a
row itself.

| What the BFF does | Pushed | Undone by |
|---|---|---|
| Archive, the bin, a text the office may not quote: the document is declared `kept` (`wantedOf`, `bff/files/declaration.ts`) | `kept` | Declaring it searchable again, which pushes `searchable` |
| Delete, Archiv delete, the bin's final purge: the document is forgotten (`eraseDocument`, `bff/documents/forget.ts`) | `forgotten` | Nothing |

**On `kept`, `held` or `failed`** the row goes, and what a person made on it is kept under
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

**On `forgotten`** nothing is kept, and every link to the file, on a live row or
a kept one, is cleared: a later upload under the same name is another document,
with an id of its own. The push record stays, so a late push of an earlier
revision is stale and cannot bring the row back.

„Erneut lesen" does not purge. A re-read of the same name keeps the row, so the
link was never at risk there (`register` writes only the summary, tags and topics).

## Freigabe on the same file

Freigabe is about the same-name chain. It says whether anybody stands behind the
content of a version. It is not the link between two documents.

A version is stored in one of four states. Review is not a state: it is the
`document_version_reviews` round beside the version, and what the list shows is
the **standing**, derived in one place, `versionStanding` in
`bff/documents/version-standing.ts` (ADR-0222).

| Stored | Standing | Meaning |
|---|---|---|
| `draft` | `draft` | Being worked on. At most one open version per document. |
| `draft` | `in_review` | A review round is open. Nobody edits it; the requester withdraws it first. |
| `draft` | `changes_requested` | The latest round asked for changes, and the bytes are still the ones it decided (`decided_content_hash`). |
| `published` | `published` | The current version, the one the index holds. |
| `superseded` | `superseded` | Replaced by a later published version. Bytes stay. |
| `discarded` | `rejected` | Closed by a reviewer's rejection. Bytes stay. |
| `discarded` | `discarded` | A draft nobody will sign off, discarded by its author. Bytes stay. |

Migration 0336 is the expand step: rows still stored as `in_review`,
`changes_requested` or `rejected` are read as those standings, and nothing
writes them any more. `approved` is gone.

- **A stale draft waits for a person's yes.** A draft remembers the version that
  was current when it began (`base_version_id`). When another version became
  current since, filing or approving the draft answers 409 `stale_draft` with
  both versions, and the version list says „Beruht auf Fassung 3; Fassung 4 ist
  neuer.“ The person's `overNewer: accept` moves the base and publishes; the
  agent never sends it. Creating, editing and submitting a stale draft go on as
  before. A person's upload, and a mail filing, that will leave an open draft
  stale say so. The agent's revision of a person's document checks this before
  it writes any bytes (`reviseWithAgentWork`), again once it has chosen the
  draft it writes into, and answers `stale_draft` too when a version that became
  current mid-write makes it lose the publish.
- **Withdraw, discard, restore.** The requester withdraws a round; anyone else
  needs `project:edit`, the reviewer's permission, so `documents:write` alone
  never closes someone else's round and then files the draft past its
  reviewers. A draft nobody will sign off is discarded; a person restores an
  older published or superseded version as a new draft based on the current
  one, and publishing it runs ADR-0216's title-block check (409
  `older_title_block`). The agent withdraws only a round it opened in this
  conversation, and discards only a draft it made here. The same rule holds its
  text write through the door (`document-version-content-replace`): it writes,
  without asking, only into a draft it forked in this conversation. Any other
  draft answers `not-agent-own`, and the door turns that call into a proposal
  the person accepts, as before the agent wrote drafts directly. Replacing the file of a draft that is not
  text (`document-upload` `as: draft`) judges the writer the same way
  (`draftWriteOf`), and the in-product agent always proposes it on a card. An agent call
  with no conversation owns nothing and gets the same answer: ownership is
  decided by the call's door (`kindOf(door, source) === 'external'`), never by a missing
  turn. Versions older than
  migration 0336 count as a person's: the agent's own-work rights start with
  the drafts made after it.
- **Every agent write carries `ifMatch`**, the hash it read; without it the
  write is refused (422 `if-match-required`), on approve, reject, request
  changes and discard as on every edit. A filing as a revision whose draft does
  not record the source version it was made from is refused with
  `source-version-unknown`: the agent reads the source again and makes the
  draft anew.
- **A refusal the agent is told about is the latest round's.** The chat's
  review-decisions block lists a version only while its standing is
  `changes_requested` or `rejected`, with that round's comment; a draft
  discarded after a request for changes, or withdrawn after an unchanged
  resubmission, drops out.
- **Only a published version is indexed.** The database holds the chain: a version
  that began as a draft (`origin = 'draft'`) may be published only if a person
  approved it, and only the `upload`, `file` and `approve` transitions promote
  a version. `ingestPublished` appears on the `file` and `approve` rows of the
  transition table and nowhere else (`lib/documents/lifecycle-transitions.ts`).
- **„Freigeben“ is one step** (ADR-0104 rule 5). Approving a version in review
  publishes it: it becomes the one the agent answers from, and the open review round
  is decided in the same transaction.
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
- **Actors.** Approve, request changes, reject, restore and replacing a draft's
  file are a person's. The agent may create, update and submit, files only at a
  person's request, and withdraws or discards only its own work.
- **The agent edits a filed text in one turn.** It forks a draft
  (`document-version-fork`), which keeps the hash of the version it read, and
  replaces the draft's text with that hash as `ifMatch`
  (`document-version-content-replace`). Both run without a card, because a draft
  changes nothing current and the agent writes only its own. The person then
  decides once: filing the draft or sending it to review, each a proposal.
  The fork meets the conversation's filing confinement (ADR-0087) before it
  opens anything, so a confined chat leaves no empty draft holding the
  document's one open slot. When the agent's write fails or it gives up, it
  discards its own fork (`document-version-discard`, direct for `agent_own`).
  A `409` on the fork names the draft already open: the agent writes into that
  one, which is a proposal unless the draft is its own.
- **Outside clients' drafts.** A draft forked by an external MCP or A2A client
  is stamped `created_by_actor = 'agent'` with no conversation
  (`created_in_conversation_id` null). No chat owns it: the in-product agent
  can neither write nor discard it directly, and the outside client writes it
  as the person it acts for.
- **Who wrote last does not count.** A draft the agent forked stays its own after
  a person edits it, because `document_versions` records who made a version,
  not who wrote it last, and a column for that would be a migration for a
  narrow case. What keeps a person's edit safe is `ifMatch`: the agent writes
  the whole body over the hash it read, so a person's edit after that read
  answers `409`, and the agent can overwrite it only after reading it.

The two notions meet in the timeline, and nowhere else: a Fassung under another
name shows as „Ersetzt“, while a same-name version shows its approval state.

## Compare

Four things, in rising cost. A plan that replaces an earlier revision shows
what changed on the plan itself: its Index chip counts the changes and opens the
list, and Details has one row in the chip's words („Index C · 3 Änderungen“,
`ChangesRow` in `change-panel.tsx`), as
[Änderungen](../design/document-workspace/aenderungen.md) decides. Side by side,
overlaid or swiped is „Vergleichen“ in the Fassungen section: a button on the
previous linked Fassung's row (`revision-compare-previous`) and an entry behind
⋯ on every linked row (`document-revisions.tsx`).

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
| `list_files(revisions_of=…, compare_to=…)` | What changed between two Fassungen of the chain: the Plankopf, pages aligned by their text, values that moved in printed lines, quantities and dimension strings from the drawing analysis (also a quantity only one of the two readings holds, named as the reading's; a cut list says how many more there are), and tables row by row. No model call; the stored change line rides along when its basis is exactly that older file. When `compare_to` names a file that is no Fassung of the chain, the two are compared the same way as two different documents, first → second, with no older or newer and no change line ([below](#two-different-documents)) | `browse/compare.py`, `resolve_compare`, `compare_files`; `packages/agent/src/agent/knowledge/revision_diff.py`, `table_diff.py` |
| `knowledge_search` | Leaves confirmed older Fassungen out of the ranking on the user shelves, so an older state cannot outrank its replacement on similarity. Says „Ältere Fassungen ausgeblendet: …“. `file_name=…` bypasses the exclusion, and when the named file is an older Fassung the result carries the same line `read_passage` gives („Ältere Fassung: … ist durch … ersetzt“, the end of the chain). The base corpus is untouched | `packages/knowledge-layer/src/knowledge_layer/register.py`, `_superseded_files`, `_named_older_revision_notice`; `document_metadata_store.get_superseded_files` |
| `read_passage` | Reading an older Fassung is allowed, because „Index B“ and „die alte Fassung“ ask for it. A one-line notice names the current one and tells the answer to say it read the older state | `packages/knowledge-layer/src/knowledge_layer/read_passage/revisions.py`, `_current_revision`, `_older_revision_notice` |
| Inventory | A row suffix carries only the confirmed link, never a suggestion | `packages/agent/src/agent/knowledge/inventory.py` |

### Versions of one file

A document's own versions (the same-name uploads, drafts and their replacements
in `document_versions`) are named in every reading tool by their number or id:
`Plan.pdf@v3` is the document's `version_number` 3, `Plan.pdf@<versionId>` that
version. One parser splits the name (`packages/agent/src/agent/common/version_ref.py`,
`split_version`): a name that is itself a file wins, so `x@v2.pdf` stays a name;
otherwise the last `@` splits it when the tail is `v<n>` or a uuid. `read_file`,
`grep` with a one-document `path`, `look`, `execute`'s `documents` and
`drawing_measure` take it; `list_files(revisions_of=…)` lists each file's own
versions after its chain (`browse/versions.py`), each with how to read it.
The four name resolvers (look, files, canvas, plan documents) share one matcher,
`common/document_names.py`, `documents_named`: id, folder path, exact name, name
without suffix, part of a name, the first rule that names any document wins.

Without a version the agent reads the current one, else, when nothing is
published, the newest draft. Every read says which version it read, its Index,
its standing, what is newer and the content hash to send as `ifMatch` when it
writes over it (`version_line`). The BFF decides which version it serves and
whether the agent may read it (`GET /api/internal/document-file`,
`bff/documents/served-version.ts`): what the person may see, screened bytes
(never the uploader's exemption for a held file), active and outside the
Papierkorb. Who wrote the file is no condition, so a filed table the agent made
is read like a person's upload (#2556). A refusal is final: a read the service
refused, and any read of a named version, is never answered from the search
index, which holds only the current version (`stored_pages.read_pages`,
`StoredReadRefused`). Only a file not stored yet, or a store that cannot be
reached, falls back to the index, and that text says it is "the current version
as last indexed".

A citation of an older Fassung says so. The citation peek shows „Ältere Fassung –
aktuell: …“ with a button that opens the current one
(`features/chat/components/CitationPeek.tsx`, `OlderRevisionLine`;
`features/chat/hooks/use-open-current-revision.ts`). The link is visible to the
peek only if the reader may open the newer document.

A citation of a stored file pins the version it quoted. A passage that
`read_file`, `grep` (on stored pages) or `look` read carries the version it was
served as `GroundingHit.version` (`common/source_records.py`, `SourceVersion.of`
over the read's `served`): its id, number and content hash. The model reads it as
the hit's `Fassung: v2 (version_id …, content hash …)` line, both read-backs
(`citations/extraction.py`, `citations/grounding_text.py`) put it on the
`SourceEntry`, and the wire sends it as the citation line's `version`
(`citations/wire.py`, `shared/citation-line.ts`), so the stored answer keeps it.
A passage from the search index carries only the content hash of the file the
indexer read (`content_hash` on each passage, written by `write()` in
`apps/files/service/src/outside/index.rs`), read as `SourceVersion.indexed` and
shown as `Fassung: as last indexed (content hash …)`; the peek finds the version
with that `contentHash` in the listing it loads. A passage indexed before the
hash was written (2026-12-15), whoever wrote the document, or a hash no version
has, opens as before. Such a passage gets its hash the next time its document is
declared: `place()`, which runs only when the index shows the declared file in
full, names that file on every passage without a hash and never changes a hash a
passage has. „Projekt neu indizieren“ (`POST /api/projects/{id}/reindex`) reads
every document of a project again, the agent's filed ones included; for single
documents in any office the operator has `scripts/files_read_again.py`
([how](../technical-reference/document-ingestion.md#the-operator-reads-named-documents-again)).
Only a passage of an office document carries it: a shared-corpus hit has no
stored versions to open, and an IFC model is indexed from its digest, whose hash
no version of the model has. The registry keeps each version of a page as its
own source and passage (`citations/registry.py`, the version id, or the content
hash of a hit that has none, is part of the `_by_document` key and of the
passage key): a read of v2 and a read of v3 of the same page stay apart, and a
versioned read never merges into an index hit's text or the other way round.

The version belongs to the citation, not to the document: the UI keeps it on
each citation's locus (`CitationLocus.version`, `lib/citations/model.ts`), so
one answer that quotes `Plan.pdf@v2` and `Plan.pdf` (v3) opens each at its own
version. The peek opens the cited version, not whatever is current now. Opening
asks the document's versions (`GET /api/documents/{id}/versions`) and, when the
cited one is no longer current, its bytes are open to the reader and the version
route shows it inline (a PDF or an image, `servesVersionInline` in
`bff/documents/inline-version-types.ts`, the set `streamVersionFile` serves
inline), shows that version's file (`features/chat/lib/citations/cited-version.ts`,
`citedVersionStanding`; `source-preview/use-document-preview.tsx`). Any other
type, an older `.xlsx` or `.md`, opens as today in the workspace viewer. When the
current version is newer, the peek's meta line says „S. 1 · Fassung v2“ and a
chip at the end of the source's label row, „v3 ist aktuell ›“, opens the current one
(`CitationPeek.tsx`, `SourceMeta` and `VersionMarker`; `hooks/use-cited-version.ts`;
the number is `currentNumber` of `citedVersionStanding`), only if the reader may
open it. When the cited version is a draft not signed off, the peek opens the
published version, its meta line says „Fassung v4“ and a chip says „Entwurf“
with an ochre glyph (its accessible name adds „nicht freigegeben“), only to a
reader whose version list shows that draft. A file a person has since replaced
by another (ADR-0099) is never called current: `VersionMarker` asks for
`supersededBy` first, so its one chip opens the replacing file, and the meta line
keeps the quoted version and a draft before „Ältere Fassung“ („S. 1 · Fassung v2
· Ältere Fassung“). The chip sits in the label row and leaves the title the full
width; on a touch screen its 44px target makes that row taller. A
citation stored before versions were cited has no `version` and opens as
before. An Office file shown through its rendition opens the current rendition,
which is the only one stored.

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
  `lib/upload-batches/settle.ts`) announces it the moment the document is
  readable.
- **After the comparison** (ADR-0218). Where a comparison is queued (below, „A
  new revision's unasked changes“), the announcement only claims and queues: the
  comparison job carries what to tell (`tell` in its payload) and writes the
  rows once every page is compared, before the open Anmerkungen move on, so the
  row says what it found (`variant` `compared`, `compared_guarded` or
  `compared_none`, with `changes` and `guarded`, the changes to a fire rating).
  A `revision_told` job queued in the same transaction for ten minutes later
  writes the row without numbers (`not_compared`, or the open marks' wording)
  for whoever the comparison has not told by then (`revision-told.ts`,
  `drawing-reviews/changes-queue.ts`). An unreadable or non-PDF pair tells at once
  without numbers. An announcement no comparison waits for (no person made it)
  writes its rows at once, as before.
- **A fire rating changed.** The same recipients get a
  `document.fire_rating_changed` row of its own when the comparison found a
  change to a fire rating; it, and `annotation.looks_done` (written only once
  „sieht erledigt aus“ is shown), are mailed when still unread after 60 minutes
  (`{ send: 'if-unread', afterMinutes: 60 }`), once a mail sender exists.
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
  Only open Anmerkungen count: a `change` row the comparison wrote is none
  (`isOpenItem`, `lib/annotations/types.ts`).
- **Where it leads, and when it is read.** The row, and
  `document.fire_rating_changed`, open the newer document with its change list
  (`?review=1&changes=1`, `shareableTarget` in `lib/inbox/targets.ts`). Opening
  that document in the one view reads the person's rows of both types for it
  (`POST /api/inbox/read` with `revisionOpened: true`, `markRevisionReadFor`);
  rows on its Anmerkungen stay until each is opened.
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
  The column `runs_document_check` (migration 0195) is read by nothing since
  the document check was deleted (ADR-0218); a contract migration drops it.

  | Upload batch | `upload.completed` | Filing reviews | Intake reading | `document.new_revision` |
  |---|---|---|---|---|
  | A person's upload (default) | yes | yes | yes | `all` |
  | `announces_completion` off | no | | | |
  | `reviews_filing` off | | no | | |
  | `starts_intake` off | | | no | |
  | `revision_notice = 'marks_only'` | | | | mark participants only |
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

## The agent speaks when asked

Nothing the agent proposes reaches a document unless a person asked
(ADR-0218, „The agent speaks when asked“). The
vision notice of a new Fassung and the check of a new upload against the
project's other documents (ADR-0130, both behind `revision-suggestions`) were
deleted with their jobs, their Langfuse scores and the flag. The marks they
proposed stay in `document_annotations`, and their `agent.revision_checked`
inbox rows still open the Prüfansicht. What a new revision changed is still
found unasked, because it is measured geometry rather than the agent's opinion:
the next section.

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
3. **Laid on each other.** `POST /v1/revision-changes` (`agent.knowledge.revision_changes`,
   [ADR-0218](../adr/0218-a-document-opens-as-the-plan-with-nothing-beside-it-and-the-agent-adds-nothing-unasked.md))
   pairs the sheets by drawing number, else page order, else shared text, and
   aligns each pair by the texts both print once, else by the page itself, else
   by two grid points a person picked. The BFF asks in slices of 12 pairs
   (`revisionChangesOf`). Per pair it answers `aligned`, with how (`aligned_by`,
   the grid labels, the largest deviation in mm on paper, the shift it detects
   from), every change once in reading order, what the title block declares
   (its index before and after, its new lines) and the open marks of the older
   revision answered (`changed_here`, `no_change_here`, `drawn_elsewhere`,
   `not_found`); or `failed`, with its reasons (`scanned`, `axes_unread`,
   `page_size`, `few_shared`, `points_apart`, `too_heavy`, …). A page past 15 %
   changed (`revision_changes.REDRAWN_SHARE`) is `too_different`, and the page
   says how much changed and that it is too much to tell a change from a new
   drawing; a question about two plans still compares up to 35 %. A sheet with
   no sheet before it is `page_missing`. Up to 400 changes per page are listed;
   the rest are counted (`left_out`).
4. **Kept.** One `revision_comparisons` row per page pair holds that answer,
   with its `older_page` and `declared` block, and each change of an aligned
   page is one `revision_changes` row: its kind, guard, area (the room name
   printed nearest, a room stamp's or a room label's, `revision_items.area_of`;
   a stamp's name line, past its number and its measure lines such as „RH 2,50“),
   words (by rule, from its values), its box on the newer and on the older page, its move and
   `ink_before`, the older strokes it replaced in ten-thousandths of the newer
   page, which mark D draws dashed in place at any zoom. A rerun rewrites the
   rows by their place in reading order (`found_at`), below 400; a change kept
   from an Anmerkung sits past that and no rerun touches it. An Anmerkung's
   change that a rerun no longer finds at its place (gone, or another change
   there) moves to 400 plus its place with its link and words, so it is never
   lost, and a new change takes the place. Places are matched by position,
   not by what changed: when a rerun finds one more change earlier in reading
   order, a linked change moves to 400 plus its place while the same change
   comes back unlinked one place later, and the list shows it twice. The
   engine answers the same on a retry, the only rerun of an aligned pair, so
   this stays rare. The rerun and the backfill's copy lock the pair's
   comparison row first, so neither writes over a link the other just set.
   Until the review panel reads these rows, each change is also written as an
   item, shared with every guest of the round, numbered from 1,000,001
   (`CHANGE_NUMBERS_FROM`, `bff/annotations/anmerkung-numbers.ts`) so it takes no
   number of the sheet's Anmerkungen, and written once (`found_in`,
   `found_at`, or a place an Anmerkung's change holds in `revision_changes`,
   `writtenFindings`), whatever reruns.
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
(`readRevisionChanges`, the operation `revision-changes-get`): the current
version's comparisons, the changes of the aligned pages, the answers on them,
the revision's number and uploader, and the bulk notes. Until a comparison is
kept it says why the lists are empty: `status` is `reading` while the new
revision is still read, `comparing` while its `revision_changes` job is queued
or running (`comparedRevision`, with `askAgainInSeconds`), else `none`. A page's
`differences` counts every change it found: those listed, `leftOut` past the
page's limit, and `unlisted`, counted by a comparison made before each change
was kept as a row (migration 0317), which lists none. The sheet's status
(`getDocumentStatus`) reads the same `comparedRevision`: its `comparison` carries
the status and the count, and once the comparison found changes its words
replace the change summary (`withComparedChange`), so the two never disagree. The
header counts the unasked changes and the asked items the revision touched
(`changesHeader` in `ui/features/documents/lib/revision-changes.ts`); the lens
narrows the list to those and counts the rest under "Also waiting on you", so
nothing open drops out of a count. On the sheet the lens keeps those items and
whatever waits on the reader as pins and turns every other pin into a dot
(`inLens` in `review/review-page-layer.tsx`); opening a person's group narrows
the sheet to that group instead. Noting by area or by kind skips the guarded
changes (a level, a dimension, a fire rating) and records one bulk note
(`annotation_bulk_notes`).

The one document view reads the same response and shows it on the plan instead
of as items. The job still writes each change as a numbered change item (kind
`change`), and the view keeps those items off the plan's pins, its Anmerkungen
list and the counts it shows (`changeItems: false` on `useDocumentReview`).
`tallied`, the counts it hands the file list, leaves them out as well, and they
are numbered from 1,000,001 (`CHANGE_NUMBERS_FROM`), so they take no Anmerkung
number. A link to a change item opens the change that
item was written for (`ChangeView.annotationId`, `usePlanChanges`). Each change
of an aligned page is a mark over its `newerBox`, its `inkBefore` drawn once it is opened, red
only for a `fire_rating` guard (`document-view/change-marks.tsx`). Its label
stands beside the patch where it covers no other label, no Anmerkung's pin and
no other patch's middle, with a finger's 44 px around each on touch; changes too
close for that share one „△“ that lists them, which on touch stays inside the
44 px checked for the label it replaced, and a change with no free place and no
„△“ within a fold's reach keeps no label. A relayout starts from the one
before: a label keeps its place while that place is free and of the kind the
zoom asks for (words come back on zooming in), and a folded change takes its own
label again only with 8 px to spare (`lib/change-mark-layout.ts`,
`layOutChangeLabels`). The pins it keeps clear of are the ones the plan draws,
an earlier Fassung's open ones included and a kept measure, drawn as its line,
left out, picked by the one function that draws them (`lib/drawn-pins.ts`,
`drawnPins`). A page that
failed `too_different` shows no marks and says its share. The marks, the chip's
count and the change list show on the newest Fassung only: a sheet revision
opened from the list, or a document another replaced, shows none
(`usePlanChanges`). The card ties a change to the open Anmerkung the
comparison answered `changed_here` at a place that meets the change
(`askedBy` in `ui/features/documents/lib/revision-change-list.ts`), or to the
copy a carry across documents made of it (`carriedFrom`); the wire holds no
direct link between the two. Across documents the response's `revision.number`
and `olderNumber` count linked documents, so the chip and the list name a
Fassung by them, never by this document's own uploads (`useComparedNames`).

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
  the item must have passed, and a version holding item bytes (`published`,
  `superseded`) must hold bytes a passing verdict judged, its own
  (`screened_hash = content_hash`) or the item's. Workflow text follows the
  item.
- **Who supplied the bytes decides, not who wrote the row.** On a document the
  agent filed, the agent's bytes are cleared as written: the filing stamps
  `documents.screened_hash`, and a version the in-product agent writes is
  stamped (`screenedHashAtWrite`). Each write names its supplier
  (`supplier` on `ReplaceVersionOptions` and `CreateVersionInput`); unnamed is
  a person, so a path that forgets it holds rather than clears. The agent
  supplies the bytes of a filing, of its own draft rewritten in its chat or a
  task run (`draftWriteOf` for `writer.by === 'agent'`), and of the agent's
  chat draft filed again (`reviseWithAgentWork`), whoever clicked. An outside
  MCP client is a person: `actingHuman: false` says who may act, not whose
  bytes they are. A filing that finds its reference already filed keeps the
  row's bytes as the agent's only while they are cleared
  (`recordGeneratedDraft`). When a version becomes the item, by a publish or as
  the draft that is the item's bytes, a version cleared this way or by its own
  verdict carries its `screened_hash` onto the item of an agent's document
  (`clearedItemBytes`); a person's document keeps its item verdict. A person's
  bytes on the agent's document, a revision upload, a replace under its name or
  new text in its draft, are stamped by nothing: the item is held from every
  member but its uploader and the quarantine's reviewers until a verdict passes
  them, as on a person's own document. Text a person writes into the draft
  that is the item's bytes makes them its uploader (`documents.created_by`,
  as a replace upload does), so they still open what they just wrote.
- **A held draft reaches its reading by its publish.** The file service never
  reads a draft (`mayBeIndexed` in `apps/workspace/bff/files/declaration.ts`), and its contract
  has no screening without indexing, so a person's text in the agent's
  unpublished draft is held until it is published. It cannot be submitted for
  review while held (409 `held`); its writer publishes it (`file`), the
  publish declares it, and the verdict opens it to colleagues.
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
- **Backfill (0341).** The agent's documents and versions written before carry
  no stamp. Each was stamped with its current bytes except a person's upload:
  a version or item whose bytes are an upload on the same document that no
  verdict passed keeps waiting for its verdict, whether it came as the upload
  (`origin = 'upload'`) or as a restored version or a person's fork that
  copied it. `scripts/rls-test-db.sh` checks it row by row.

## Observability

| Model call | Where it runs | Langfuse |
|---|---|---|
| Title block | In the file service, when it reads the drawing | None in the backend |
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
    participant IN as File service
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
    BFF->>IN: declare the document
    IN->>IN: read pages and the title block
    IN->>KL: learned push: summary row, revision_facts
    BFF-->>P: inbox: new Fassung, first line of what changed
    opt suggestion derived on read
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
- **What it brought** (`broughtBy` in `sheet-revision-facts.ts`): the
  differences of the newest comparison laid on it, counted as the changes view
  counts them (`comparedCounts`), and items marked done while it was current.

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

- **A person's text in the agent's draft written before 0341 stays open.** The
  rows do not tell it from the agent's, so the backfill stamped it as the
  agent's.
- **A person's text in the agent's unpublished draft waits for its publish.**
  The file service reads no draft and screens nothing it does not index, so
  until its writer publishes it only they and the quarantine's reviewers open
  it, and it cannot go to review. A screening-only reading in the files
  contract would close this.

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
  changed dimension, and the UI says so. On a drawing the comparison found
  changes on, the sheet's status says what the comparison found instead. Only what a title block prints (number,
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
  topics, Dokumentart and display title go with it; the declaration to the
  file service carries only the folder back when the document is read again.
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
