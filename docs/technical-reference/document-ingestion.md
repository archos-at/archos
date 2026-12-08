# Document Ingestion Pipeline

End-to-end flow from file upload to vector search, step by step. The file
service `apps/files` reads every file; steps 3 and 4 say what the Python backend
does around it.

**Since 2026-12-08 the file service (`apps/files`) reads every file kind**, and the
web app only declares a document (`declareDocuments`, `apps/workspace/bff/files/declaration.ts`)
and hears its state back (`POST /api/internal/files/changed`). The steps below that
name `dispatchDocument`, `/v1/ingest`, the `office_rendition` job or
`document-exists` describe the Python reader and the BFF code it needed, both
replaced: the web app queues no office conversion (the service reads Word,
presentation and spreadsheet files itself), and the service, which owns the index,
needs no question about a document's existence. An IFC model is still extracted by
the `bim_extract` job, after which its digest is declared.

---

## Overview

```
User's Browser                 Next.js BFF                    SeaweedFS          Python Backend          Qdrant
      │                            │                          │                      │                    │
      │   POST /api/documents/      │                          │                      │                    │
      │   upload (multipart)        │                          │                      │                    │
      ├───────────────────────────► │                          │                      │                    │
      │                            │                          │                      │                    │
      │                            │  PutObject               │                      │                    │
      │                            │ ──────────────────────► │                      │                    │
      │                            │                          │                      │                    │
      │                            │  INSERT documents (DB)   │                      │                    │
      │                            │                          │                      │                    │
      │                            │  Generate presigned URL  │                      │                    │
      │                            │ ◄────────────────────── │                      │                    │
      │                            │                          │                      │                    │
      │                            │  POST /v1/ingest         │                      │                    │
      │                            │  {file_ref, collection,  │                      │                    │
      │                            │   document_id}           │                      │                    │
      │                            │ ──────────────────────────────────────────────► │                    │
      │                            │                          │                      │                    │
      │                            │ ◄────────────────────────────────────────────── │                    │
      │  {documentId, jobId,       │  202 {job_id} at once:   │                      │                    │
      │   status: "pending"}       │  submit_job(), no GET    │                      │                    │
      │ ◄──────────────────────────┤                          │                      │                    │
      │                            │                          │  job: GET presigned  │                    │
      │                            │                          │  URL (deferred)      │                    │
      │                            │                          │ ◄────────────────── │                    │
      │                            │                          │ ──────────────────► │                    │
      │                            │                          │     file bytes       │                    │
      │                            │                          │                      │                    │
      │  Poll /api/documents/      │                          │                      │                    │
      │  {id}/status (5s)          │                          │                      │  Extract → Chunk   │
      │ ├─────────────────────────►│                          │                      │  → Embed → Store   │
      │ ◄──────────────────────────┤                          │                      │ ────────────────►  │
      │  {status: "completed"}     │                          │                      │                    │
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
4. Ensures the target collection exists via `ensureCollectionExists()`
5. Extracts `projectId` from the collection name (`proj_{projectId}` → `{projectId}`)
6. POSTs each file as `multipart/form-data` to `/api/documents/upload` with `projectId` + `file`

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
8. **Return response** — `{ documentId, status: 'uploaded', filename }`, with `unchanged` or `skipped` and `existingDocumentId` when the upload left an existing document alone

### Office files: convert, then ingest

**File**: `apps/workspace/bff/documents/document-dispatch.ts` (`beginRenditionIngest`)

An office file (`isOfficeRenditionSource` on the row's filename and stored type)
is converted to its PDF rendition before it is ingested, by a background job
rather than in the request ([ADR-0071](../adr/0071-word-and-presentation-files-are-indexed-from-their-rendition.md)):

1. The row is set to `processing`, an `office_rendition` job is queued
   (`interactive` for an upload, `bulk` inside a reindex) and the upload
   returns.
2. A `bff-jobs` pod claims the job (fairly across organisations) and runs
   `ensureRendition` (`lib/documents/rendition.ts`), which writes
   `<dir>/_render.pdf` through Gotenberg, with a 120-second timeout. Each BFF
   process runs at most `GOTENBERG_MAX_CONCURRENCY` conversions at once
   (default 2; a pool pod gets `bffJobsRenditionConcurrency`, 1), readers ahead
   of background work, and the 120 seconds start when a slot is held, not while
   the conversion waits for one. The pool's replicas times that number is the
   fleet-wide ceiling, held to Gotenberg's capacity by `gotenberg.spec.ts`.
3. `dispatchIngest` posts to `/v1/ingest` with `preview_ref`, a presigned GET of
   the rendition for the thumbnail, and, when `isIndexedFromRendition(filename)`
   (`lib/documents/preview-types.ts`: Word, presentations, `.xls`, `.ods`),
   `extraction_ref`, the same URL for text extraction. `.xlsx` and `.xlsm` get
   `preview_ref` only.
4. The dispatch sets the row to `pending` with the job id, or to `failed`. A
   throw anywhere around it is retried by the queue, and the last attempt marks
   the row `failed` first, so a row never stays at `processing` because of an
   error nobody saw.

There is no fallback reader. A failed or timed-out conversion of a Word,
presentation, `.xls` or `.ods` file marks the row `failed` with
`RENDITION_REQUIRED_MESSAGE` and dispatches nothing. Without `GOTENBERG_URL` the
dispatch marks such a file failed the same way, before any background work. A
`.xlsx` or `.xlsm` goes out without `preview_ref` and is indexed from the
original, only without a thumbnail. The re-ingest action („Erneut lesen“,
`POST /api/documents/{id}/reingest`) takes the same path and converts again. A
process restart during a conversion gives the claim back and another pod runs
it. A row left at `processing` without a live job (from before the jobs, or one
whose job died) is found by the `reconcile-background-work` Hatchet task, every minute: a row
with no job gets a new one, a row whose job is dead is failed with its reason.

A job that goes dead does not wait for that task: the run that buries it
(`buried`, `apps/workspace/bff/jobs-queue/task-run.ts`) fails the rows that name
it in the same run (`failDocumentsOfDeadJob`,
`apps/workspace/bff/documents/stuck-processing.ts`), with the sweep's own listing
and write, minus the quarter of an hour a row must otherwise have waited. That
covers what step 4's last attempt cannot: a run whose pod was lost on its last
attempt, a payload that no longer parses and a kind nobody knows never reach
the handler. Any kind is covered, because the rows are found by the job id
they name (`metadata.bffJobId`), one batch of 50; the sweep keeps its dead-job
branch for the rest, for a pod that died between the two writes and for a
release that buried a job before this existed.

**SeaweedFS config** (`apps/workspace/bff/s3.ts`):
- Endpoint: `process.env.SEAWEED_ENDPOINT`
- Bucket: `process.env.SEAWEED_BUCKET || 'grid-documents'`
- Region: `us-east-1`, `forcePathStyle: true`

---

## Step 3: Reading (the file service)

A file is read by the file service, `apps/files`: it parses the bytes, cuts the
passages, embeds them and writes them into the collection that is the document's
`scope`. The Python backend reads no file. Its routes and types are the contract
(`apps/files/openapi.json`); a caller sends `x-internal-token` and
`x-organization-id`.

The Python backend declares documents to it in two places, both through
`packages/agent/src/agent/common/file_documents.py` (`store_file`, `declare`,
`document`, `forget_document`, `forget_file`):

| What | Where | Organisation, home and scope |
|---|---|---|
| The base corpus | `packages/agent/src/agent/oib_sync.py` — `request_ingestion` stores the PDF and declares it; `settle` asks how far each file is read | `platform`, home and scope `base_corpus`; round `CORPUS_ROUND * 100000 + mark_generation`, so a changed mark is read again |
| A law text fetched in a conversation | `packages/agent/src/agent/knowledge/session_texts.py` — `index_text` | the conversation's organisation, home `chat.{conversationId}`, scope `s_{conversationId}` |

A corpus file's document id is derived from its name and its file id from name
and hash (`oib_sync.document_id`, `file_id`), so a second declaration of the
same bytes is the same document.

---

## Step 4: What the backend keeps of a read document

### `POST /v1/documents/learned`

**File**: `apps/agent-host/src/agent_host/routes/documents_learned.py`; the
writer is `packages/knowledge-layer/src/knowledge_layer/learned.py` (`apply`).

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
refuses reads and writes from any other with an `embedding mismatch` error (see
the gotchas register, `docs/contributing/gotchas.md`).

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

## Step 5: Status Polling

Two pollers read two different things.

**Upload progress**: `UploadOrchestrator` (`apps/workspace/ui/features/documents/orchestrator.ts`, a singleton outside the React lifecycle)
- Reads the backend JOB through the BFF proxy: `GET /api/v1/documents/{jobId}/status` (`documentsClient.getJobStatus`), which reaches `GET /v1/documents/{job_id}/status` in `documents.py` and returns `IngestionJobStatus` with per-file progress
- For a project or office-shelf upload it reads when the shelf's live channel says a read settled (`shelf.changed`, passed on by `useUploadOrchestrator` as `UploadOrchestrator.askNow()`; the server publishes it from `reconcileDocumentStatuses`, which the ingest worker's settle push reaches the moment the job ends), and once a minute otherwise (`FALLBACK_POLL_MS`), so a lost hint costs time and never strands a row. There is no attempt budget: a long read is followed for as long as it runs. After 35 minutes on one job the person is told once that it is still being read (`STILL_READING_AFTER_MS`). A hint that arrives while a status read is in flight asks once more after it
- A chat's attachments are on no shelf and have no channel: their listing is re-read every 5 seconds for 420 attempts (~35 minutes), then once a minute (`pollSessionDocuments`)
- A row no job follows (a detached extraction, a job the store forgot) is asked about by document id on the same hint and the same floor (`lib/document-watch.ts`)
- Persists job state to localStorage for recovery on page refresh
- Updates `TrackedFile` entries in the Zustand store from the job status. A file the job ends `failed` with a `quarantine` verdict becomes `held`, not `failed` (`trackedStatusOfJobFile`; a job from before the typed field is read by its `quarantined:{…}` error), so the tray never offers to retry a file the content check held back (ADR-0086). A row settled by a document status read takes the status's read family instead (`trackedPatchFromStatus`): `quarantined` is `held`, `uploaded` and `stored` are `stored`, never `success`. The tray's states: [`docs/ux/file-upload-and-explorer.md`](../ux/file-upload-and-explorer.md#the-rule)

**Document status**: `GET /api/documents/{id}/status` (`apps/workspace/app/api/documents/[id]/status/route.ts` → `getDocumentStatus` in `lib/documents/document-details.ts`)
- Reads the `documents` row, reconciling an in-flight row first (see below)
- Returns `{ id, status, filename, displayName, scope, fileSize, contentType, collectionName, errorMessage, createdAt, updatedAt, summary, pageCount, chunkCount, contentTypes, tags, authoredBy, openVersion, versionCount }`. `summary` through `tags` are read-only metadata merged from the backend's collection listing
- Read by the open file preview, the composer's subject bar and the chat's document peek

**The open file follows ingestion live.** `file-preview-host.tsx` polls
`/api/documents/{id}/status` while the open document's status can still change
(`useSettlingRefresh`) and patches every field the payload carries into the
open file: status, error, summary, page count, chunk count, content types, tags
and version count. The summary and tags appear in the pane the moment indexing
finishes, without closing and reopening the file. If a terminal answer still
arrives without a summary, the host polls up to three more times
(`METADATA_GRACE_POLLS`) and then stops, because some documents never get one.

### Status reconciliation (BFF)

**File**: `apps/workspace/bff/documents/reconcile-status.ts`

Backend ingestion is fire-and-forget from the BFF's perspective — there is no completion
callback, so the `documents` row would otherwise stay `pending` forever. Instead, the BFF
reconciles lazily on every read of document rows (`GET /api/documents` list and
`GET /api/documents/{id}/status`):

1. For each row with an in-flight status (`pending` / `processing` / `ingesting`), query
   `GET {BACKEND_URL}/v1/documents/{metadata.ingestJobId}/status`
2. Terminal job → update the row to `completed` or `failed` (+ `errorMessage`) in Postgres
3. Job unknown (404 — e.g. backend restart wiped the in-memory job registry) or no recorded
   job id (legacy rows) → fall back to `GET /v1/collections/{collection}/documents` and match
   by filename: `success` → `completed`, `failed` → `failed`
4. Backend unreachable → leave the row untouched; the next read retries

A job the backend lost to a restart is not an in-flight job forever: its status
row stops being vouched for by a heartbeat, and the status endpoint answers
`failed` with `error_message` starting `interrupted:` once the heartbeat is two
minutes old, which step 2 records like any other failure and re-ingest can
retry ([python endpoints](../api/python-endpoints.md#ingestion)).

Dispatch (`dispatchIngest` in `service.ts`) sends `POST /v1/ingest` with a
ten-second budget. A timeout is sent once more: the backend is idempotent per
document and object, so the second request joins the job the first one started.
Only a second timeout, a non-2xx answer or a connection that never reached the
backend records `failed` with „Ingestion could not be started".

The collection file list is fetched at most once per collection per request.

### Stopping a read (cancel)

A read in progress can be stopped from the file's own menu, or from the upload
list while the row is being read. Both send one request,
`POST /api/documents/{id}/cancel` (`cancelDocumentIngest` in
`bff/documents/reingest.ts`), which reads the row's `metadata.ingestJobId` and
forwards `POST /v1/documents/{job_id}/cancel` to the backend.

The answer is one of three: `cancelled` (a live job was stopped), `finished`
(no live job was left: the row the reader clicked was stale, or the job
completed or failed while its run was being cancelled), or `unavailable` (the
job has no Hatchet run, because it runs in an API pod's own pool or inside the
BFF, or Hatchet could not be reached). Only `cancelled` changes the document
row: to the terminal `cancelled` status (migration 0153). The files the job had
not finished were not indexed, the bytes stay, and a re-ingest reads them
again. `cancelled` is neutral in the UI („Abgebrochen“), never a failure.
Because a stop can land between the worker's last ownership check and its
write, a `cancelled` row is re-checked for thirty minutes like an `interrupted`
one (`resolveCancelledRow`, `reconcile-status/ingest-resolution.ts`): a job that did finalize
heals the row to `completed`.

### Which failures are read again

A terminal job also says *why* each file failed: `failure_category`,
`failure_reason` and `retryable` (the categories are spelled once, in
`packages/agent/src/agent/common/failure_categories.py`), and the reader's
version. Step 2 writes them onto the row
(`ingest_failure_category`, `ingest_retryable`, `ingest_reader_version`, migration 0134),
and `lib/documents/retry-policy.ts` (`canRetry`) decides from them whether reading the
file again can come out differently:

| category | read again |
|---|---|
| `transient` (timeout, connection, 5xx, 429) | yes |
| `configuration` (401/403/404, a missing vision model) | yes |
| `deterministic` (encrypted, empty, unparsable bytes, other 4xx) | only once the bytes changed or the deployed reader is newer |
| `quarantined` | no: a reviewer decides (ADR-0086) |
| `unknown`, or none recorded | yes, as before the column |

A refused „Erneut lesen“ answers 409 with `code: INGEST_WOULD_FAIL_AGAIN`. The bulk
„Alle erneut lesen“ and the org rescan select with the same rule in SQL
(`retryAllowedSql` in `repository.ts`, held to `canRetryRow` by
`retry-policy.integration.spec.ts`), so they never send a file that would fail the same
way. Raise `CURRENT_INGEST_READER_VERSION` when a
reader change could read bytes that failed before; that re-opens every `deterministic`
failure.


Metadata enrichment reads the listing through a 15-second cache
(`loadCollectionFilesCached`), except in two cases that read it fresh and
replace the cache entry:

- the read that moves a row to a terminal status. That read tells every client
  to stop polling, and a cached listing from before the file was indexed would
  have handed them a `completed` with no summary, counts or tags;
- a row whose `updatedAt` is newer than the cached listing, which covers a
  transition written by another read or by re-ingest.

---

## Step 6: Search (Knowledge Retrieval)

At query time, the `knowledge_retrieval` function:

1. Resolves target collections via `_resolve_target_collections()` (see [Collection Scoping](collection-scoping.md))
2. For each collection, calls `retriever.retrieve(query, collection_name, top_k)` (config `top_k`, default 5; the working OpenRouter config uses 8)
3. The `LlamaIndexRetriever` runs one hybrid Qdrant query (dense and German BM25, fused) for the `top_k` best chunks
4. Results from all collections are merged by relevance score (cosine similarity) with a per-document diversity cap (`max_chunks_per_document`, default 2): a first pass takes at most that many chunks per distinct document (keyed by its `document_id`, a chunk without one by collection + file_name), then remaining slots up to `top_k` are filled with the highest-scoring leftovers — so cross-cutting questions span multiple Richtlinien instead of all chunks coming from the 1-2 top-scoring PDFs
5. Formatted with citations (filename, page number) for LLM consumption (chunk content truncated at 2500 chars so OIB tables survive intact)

Note this search path reads **only** the Qdrant index — it is
independent of the SQL `document_metadata` table that feeds `available_documents`
(the per-document summary list injected into agent prompts, described in step 4
and in `docs/architecture/backend-deep-dive.md` §6). The two stores remain
architecturally distinct, so a document can in principle be returned here
without a `document_metadata` row (the reconciliation backstop above closes this for
every ingestion path in practice), and conversely `available_documents`
cannot show a document that failed to index into Qdrant.

---

## File: Download

**File**: `apps/workspace/app/api/documents/[id]/download/route.ts`
- Auth check (`requireAuthorizedSession`)
- Reads `storageKey` from the `documents` table
- Generates a presigned GET URL with `ResponseContentDisposition: attachment`
- Returns `{ downloadUrl, filename, contentType, fileSize }`
