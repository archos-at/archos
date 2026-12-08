# OIB Richtlinien Sync

How the base corpus (the OIB, Österreichisches Institut für Bautechnik, Richtlinien and the other documents the platform owner uploads) is stored and read into the `base_corpus` collection in Qdrant (named `oib_knowledge` until 2026-11; the file service files every passage it writes under the new name, and routes still take the old one). ADR-0082 step A2.

There is one design and no switch: the corpus is stored once, in the file service (`apps/files`), one table says what is in it, and every file that is not read yet is declared to the service as one document. The file service reads it; nothing is read in the web process or in any Python process, and no Python process keeps a copy. The code is `packages/agent/src/agent/corpus_store.py` (the table), `packages/agent/src/agent/oib_sync.py` (declaring and bookkeeping), `packages/agent/src/agent/common/file_service.py` (the calls to the file service), `packages/agent/src/agent/oib_status.py` (the status view) and `apps/agent-host/src/agent_host/routes/oib.py` (the routes).

---

## Where things live

| Piece | Where |
|-------|-------|
| A PDF | The file `uuid5(name, sha256)` in the home `base_corpus` of the organisation `platform`, stored with `PUT /v1/files/{id}` and read with `GET /v1/files/{id}/bytes` and `GET /v1/files/{id}/pages/{number}/picture`. The same bytes under the same name are the same file. The id is a function of the row (`FileRow.file_id`, `corpus_store.file_id_of`); no column holds it |
| The list of PDFs and what the bookkeeping knows about each | One table in the knowledge database (`SUMMARY_DB`), `oib_corpus_files`, created on first use |
| The document | `uuid5(name)` in the scope `base_corpus` of the organisation `platform`, declared with `PUT /v1/documents/{id}`: one document per file name, whatever its bytes |

Both ids are version 5 UUIDs in the namespace `corpus_store.IDS`: the file's name is `file\0<file name>\0<sha256>`, the document's `document\0<file name>`.

```
oib_corpus_files
  file_name              text pk
  sha256                 text not null      -- of the stored bytes
  size_bytes             bigint not null
  uploaded_at            timestamptz not null default now()
  ingested_sha256        text null          -- the bytes the index was last built from
  chunk_format_version   int null           -- the corpus round (CORPUS_ROUND) the index was last built at
  mark_generation        int not null default 0  -- bumped by a re-read (read_again); a mark is declared without one
  job_mark_generation    int null           -- the mark_generation the document was last declared at
```

A table from before the file service also holds `failed_job_id`; nothing reads or writes it. It held `storage_key` too, the object `base-corpus/<file name>` the PDF had in the object store: the first use of the table drops that column (`DROPPED_FILE_COLUMNS`). The deploy's backfill `files-adopt-stored-objects` moves that object under the row's `file_id_of` once (see the copy job in [`schema.md`](../database/schema.md)).

The last two were added after the table (`ADDED_FILE_COLUMNS`): a table created before them gets them on first use, under the schema lock and only when the catalog says they are missing.

```
oib_corpus_marks                            -- ADR-0173: the platform record a file is the text of
  file_name    text pk
  country_id   text null                    -- its pack's country (ISO 3166-1); ZZ on a row a rollback withdrew before `released`
  edition_id   text null                    -- its knowledge edition's record id
  released     boolean null                 -- a release writes true, a rollback false; NULL (a row from before it) reads by country
  marked_at    timestamptz not null default now()
```

The platform's indexing job (`platform_text_index`, `bff/base-knowledge/platform/indexing.ts`) sends a published text's country and edition with its re-ingest (`marks` on `POST /v1/admin/oib/reingest`); every declaration of the file carries them as reading facts (`country`, `edition`, `released`), and each chunk gets `country_id` and `knowledge_edition_id`. Every base-corpus read filters by the countries its request may see (`vector_store.scope.scope_filter`): the turn's gate, or the office's entitled countries signed onto the base corpus's scope entry. A chunk without `country_id` is read by nobody: a base-corpus document declared with no country is written `released: false`, and the first sync after the deploy marks the corpus that predates the field as Austrian and released, once, and declares each of those files again with the round it was read in, so the service places the country on its passages without a read (`backfill_legacy_marks`, recorded by a marker row; a file the service refuses takes it with its next declaration). A rollback that leaves a text unreleased marks its row `released: false`, keeps its country and declares it again (`platform_text_deindex`, through `PUT …/knowledge-mark` with `released` alone, `oib_sync.declare_mark`; the BFF checks the answer echoes it); the service places the flag on the passages without reading the file, so a re-ingest keeps it unread until a re-release marks it released again. A chunk or row from before the flag has none and is read by its country alone, so the flag hides nothing that was readable; a rollback before it marked the country `ZZ`, which no office is entitled to. `released` (`ADDED_MARK_COLUMNS`) is added to an older mark table on first use, like the file table's columns. While an image from before the flag still serves (a rolling deploy, a revert), the BFF refuses its answers so the job retries on the new one: a withdrawal must echo `released: false` and may not answer 404 (the new route writes the row and answers 200 with 0 chunks), and a re-index with release marks must list each marked file under `released`, since the old upsert leaves a withdrawn row withdrawn. What the flag does not hold across a revert: an image from before it reads a withdrawn text by its country. The prod revert target named in the rollover predates the country filter altogether, so `ZZ` held nothing there either.

Without `SUMMARY_DB` the store fails with an error. It does not fall back to a local SQLite file, which would recreate the per-replica state it exists to remove.

There are no corpus files on the backend at all: no cache directory, no bind mount, no PDF in the image, and no object-store credential. Whoever needs a file's bytes asks the file service as the organisation `platform`.

---

## The one rule: when a file needs reading

A file needs reading when

```
ingested_sha256 IS DISTINCT FROM sha256
OR chunk_format_version IS DISTINCT FROM CORPUS_ROUND
```

(`FileRow.needs_ingestion`). That single rule is the whole change detector:

| Case | Why the rule fires |
|------|--------------------|
| A new upload | `ingested_sha256` is `NULL` |
| An upload that replaces a file | `sha256` changed, `ingested_sha256` is still the old one |
| A failed reading | Nothing was recorded, so the rule keeps firing, but the document is not declared again: the file reads `failed` (see below) until its bytes change or an admin re-indexes it |
| A corpus the service must read again from the start | Bump `CORPUS_ROUND` in `oib_sync.py`: every file's recorded round differs and every declaration names a new `round`, so the next cycle has the service read the whole corpus again. It replaces a document's passages once the new reading is searchable |
| A Qdrant cluster that was wiped or repointed (`QDRANT_URL`) | The cycle sees rows claiming a reading while the collection is empty, bumps every `mark_generation`, forgets every `ingested_sha256` and declares every file again |
| An admin's "re-index" | `POST /v1/admin/oib/reingest` clears `ingested_sha256` for the named files and declares them at a new `round` |

The hash and round are written only after the file's document is `searchable` in the service, and only if the row still holds the bytes the document names (`mark_ingested` is a conditional update), so a file replaced while it was being read still needs reading afterwards. No timestamp decides this, and the file service never writes the table: whoever reads the document next does (`oib_sync.settle`, called by the sync cycle and by the status view).

---

## Who reads a file

**The file service does.** The file is stored there when it is uploaded, and a file that needs reading is declared once:

| Piece | Value |
|-------|-------|
| Organisation | `platform` (`PLATFORM_ORGANIZATION`), sent as `x-organization-id` with the internal token |
| File | id `uuid5("file", name, sha256)`, home `base_corpus`, `application/pdf`. Storing bytes the service already holds under that id is not an error |
| Document | id `uuid5("document", name)`, scope `base_corpus`, `wanted: searchable`, `priority: bulk`, screening off |
| `round` | `CORPUS_ROUND * 100000 + mark_generation`. The service reads a document again when its declaration changes, so a new round is the one way to ask for a new reading of the same bytes |
| Reading facts | `doc_class` (the admin's choice, else the one stored on the row, else the file-name guess) and the mark's `country`, `edition` and `released` |

**How the bookkeeping learns the outcome.** `settle` reads `GET /v1/documents/{id}` for every file that needs reading. A document that names other bytes or another round says nothing about this file. Otherwise its state decides:

| State in the service | The file |
|----------------------|----------|
| `queued`, `waiting` | waits |
| `reading` | is being read |
| `searchable` | what the service learned is written to `document_metadata` (`knowledge_layer.learned.apply`, the writer behind `POST /v1/documents/learned`), then `mark_ingested` records the bytes and the round |
| `kept`, `held`, `failed` | failed: the row an earlier reading wrote is removed, and the document is not declared again until the bytes change or an admin re-indexes it |

The sync writes what the service learned itself, so the corpus does not depend on the web app passing on the service's push for a document it does not list. The writer drops a revision it already applied, so the push and the sync may both arrive. If the write fails, the file stays unrecorded and the next cycle writes it.

**An upload** (`POST /v1/admin/oib/documents`, one PDF or a ZIP of PDFs) calls `oib_sync.store_and_request(name, bytes, doc_class)`: under the document's lock it stores the file in the service, writes the row and declares the document, then answers. The row is written only after the service holds the bytes, so a file service that gives no answer fails the request and lists nothing. A service that keeps the file and then refuses the declaration fails the request too; the file stays listed, and the next cycle declares it. Uploading the same bytes twice is one declaration, and other bytes under a listed name are refused (`CorpusFileImmutable`, 409): delete the document first.

**A fetched public text** (`POST /v1/public-sources/corpus-text`) is kept the same way, through `store_and_request`.

**A sync cycle** (`oib_sync.sync()`) is housekeeping. It runs

- every ten minutes, as the base-corpus housekeeping route `POST /v1/maintenance/housekeeping/base-corpus` (internal token). On Kubernetes that is the `housekeeping-base-corpus` CronJob (`deploy/pulumi/src/app/workers.ts`, `*/10 * * * *`, `concurrencyPolicy: Forbid`); each Kubernetes deploy also runs one cycle as soon as the api tier has rolled out, the Job `housekeeping-base-corpus-deploy` (`syncBaseCorpusAfterRollout`, same Job spec, not awaited by the deploy); in Compose it is the housekeeping clock (`apps/workspace/workers/housekeeping-clock.js`);
- on demand, as `POST /v1/admin/oib/sync`, the admin's "run it now". It calls the same function.

There is no sync at boot and no boot thread. A cycle does bookkeeping and declares; it reads nothing:

```
sync()
  keyed_lock("oib-sync")                       one cycle at a time, across replicas
  ├─ read every row
  ├─ if rows claim a reading but the collection is empty: new round for every file, forget all recorded hashes
  ├─ settle(rows)                              read each unfinished file's document in the file service
  │     searchable                  → write what was learned, then mark_ingested(name, sha256, CORPUS_ROUND)
  │     kept / held / failed        → remove what an earlier reading wrote; counted as failed
  └─ for each file with no document for its current bytes and round:
        request_ingestion(name)
          keyed_lock("oib-file:<name>")
          ├─ re-read the row; if current, or a document exists → nothing
          └─ PUT /v1/documents/{document id}
  returns {enqueued, ingested_recorded, failed, total}
```

Run twice, the second cycle declares nothing: the document exists. A cycle stores no bytes. A file the table lists and the service does not hold (`404 no_such_file` on the declaration) is logged as an error and counted in `failed`, and the cycle goes on with the other files; it is declared once the bytes are stored under its id. A file service that gives no answer fails the cycle with its error, and the next cycle goes on where this one stopped. The wire names `enqueued` and `ingested_recorded` are from before the file service; they count declarations and recorded readings.

---

## Who reads a file's bytes

Every read goes to the file service as the organisation `platform`, for the file id the row gives (`FileRow.stored`, a `StoredFile`). A name the table does not list is not in the corpus; a listed file the service cannot serve is an error, never "not in the corpus".

| Reader | What it asks for |
|--------|------------------|
| The chat tool `look` (`knowledge_layer.view_image`) | A whole page as the service's picture of it; a region from the PDF bytes, rendered in the tool. A file is looked at only when its release marks it for a country the turn may read |
| `GET /v1/corpus/documents/{file_name}` for an office | The PDF bytes. It serves a file only to a reader of a country its release marked it with and answers 404 otherwise |
| `GET /v1/admin/corpus/documents/{file_name}` for the platform operator | The PDF bytes of any listed file |
| The corpus export `GET /v1/admin/oib/corpus.tar.gz` | The PDF bytes of every listed file. It fails rather than ship half a corpus |

Both PDF routes answer 404 for a name the table does not list and 503 for a listed one the file service does not serve.

---

## Deleting

`DELETE /v1/admin/oib/documents/{file_name}` deletes. There is no exclusion list and no second kind of removal. It takes the document's lock, then, in this order, has the file service forget the document and the file (so a queued reading never runs, and its passages and bytes go), removes the chunks and the `document_metadata` row here, then the table row and its mark. A file service that gives no answer fails the request before anything here is removed, so the document stays listed and a retry finds it. A name only the index knows (chunks a half-finished delete left behind, a restored vector store) is cleared the same way; the status shows it as `removed`. Uploading the same file again adds it back.

---

## The status view

`GET /v1/oib/status` merges the table with the Qdrant file listing and with the file's document in the file service, one entry per file. It calls `oib_sync.settle` first, so a file the service has just made searchable reads `ingested` at once instead of at the next cycle. If the file service gives no answer, the status shows the table and the index without the progress of unfinished files:

| State | Meaning |
|-------|---------|
| `ingested` | The index was built from the file's current bytes in the current corpus round, and chunks exist |
| `stale` | The file changed (or the corpus round did) since it was read; the index still reflects the old version |
| `pending` | Never read, or its document is queued or being read |
| `failed` | The file service could not make its document searchable (`failed`, `held` or `kept`). It is not declared again until the file changes or an admin re-indexes it |
| `inconsistent` | The table says ingested, the collection holds no chunks for it |
| `removed` | The collection holds chunks for it, the table does not list it. Delete the document to clear them |

The fields per file are `file_name`, `state`, `size_bytes`, `chunk_count`, `ingested_sha256`, `current_sha256`, `ingested_at`, `summary`, `doc_class`, `doc_class_suggestion` and `display_title`; the summary carries a count per state (`ingested`, `stale`, `pending`, `failed`, `removed`, `inconsistent`) and `total_chunks`. `ingested_at` is when the collection's chunks for the file were last written (`indexed_at`).

---

## Concurrency

| Lock | Protects |
|------|----------|
| `keyed_lock("oib-sync")` | One sync cycle at a time, across replicas |
| `keyed_lock("oib-file:<name>")` | The decision to declare **one** document, an upload's store plus its declaration, `mark_for_reingest` (so a document is declared wholly before a mark or wholly after it) and `remove_document`. Held for the calls to the file service, never for a reading. Different documents stay fully concurrent |
| `keyed_lock("learned:<document id>")` | One write of what the service learned about a document at a time, whether the push or the sync brings it |

`keyed_lock` waits, in this process and, on Postgres, across replicas (a Postgres advisory lock); without Postgres only the process lock holds. The file service reads one document once at a time, whoever declares it.

---

## Collection management

The file service writes the `base_corpus` collection (`BASE_CORPUS_COLLECTION`) when it makes the first document searchable. Base and project collections like `base_corpus` are **never** subject to TTL auto-deletion (only `s_`-prefixed session collections are reaped).

---

## Environment variables

| Variable | Default | Description |
|----------|---------|-------------|
| `SUMMARY_DB` | none | The knowledge database; holds `oib_corpus_files`. Required |
| `FILES_URL`, `INTERNAL_API_TOKEN` | none | The file service that stores and reads the corpus. Without it an upload, a sync cycle and every read of a corpus file fail with an error |
| `QDRANT_URL` | none (required) | The Qdrant cluster every chunk is stored in |

---

## Getting PDFs in

Upload them in the platform-admin UI. A developer with a directory of PDFs runs

```bash
ADMIN_TOKEN=... uv run python scripts/upload_oib_corpus.py data/oib --url http://localhost:8000
```

which sends each PDF through `POST /v1/admin/oib/documents` (header `X-Admin-Token`). The upload declares one document per file to the file service; watch `/v1/oib/status`.

---

## The collection catalogue

`oib_sync` reads and cleans the collection through the catalogue the knowledge layer registers with the factory (`get_ingestor("llamaindex")`): whether the collection is empty, which file names it holds, and the delete of one document's chunks and rows. It reaches Qdrant at `QDRANT_URL`, in every deployment and in local development alike.

---

## Dependency graph

```
apps/agent-host routes/oib.py  ·  routes/jobs.py (housekeeping/base-corpus)  ·  routes/public_source_capture.py
       │
       ▼
packages/agent/src/agent/oib_sync.py ──────────► packages/agent/src/agent/corpus_store.py
       │                                  └ tables: oib_corpus_files, oib_corpus_marks (SUMMARY_DB)
       ├── agent.common.file_service        (store the file, declare the document, read its state, forget both)
       │        └─► the file service (FILES_URL), which reads the file and writes the passages
       ├── knowledge_layer.learned          (writes what the service learned into document_metadata)
       ├── the collection catalogue         (is the collection empty, which names it holds, delete)
       ├── agent.knowledge.leader_lock
       └── Qdrant (base_corpus scope)
```

The OIB collection is included as the default `base_collection` in every query's scope (see [Collection Scoping](collection-scoping.md)).
