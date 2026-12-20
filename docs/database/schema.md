# Database Schema — `app`

> **Every table below sits inside a row-level-security boundary** (ADR-0041).
> The application connects as `app_rw`, which sees only rows belonging to
> the active organization, so a query that loses its `organization_id` filter
> returns nothing rather than another tenant's data. Adding a table means
> adding one `secure_table()` line to its migration — see
> [row-level-security.md](row-level-security.md).


The `app` database stores application state managed by the Next.js BFF. It uses **Drizzle ORM** (PostgreSQL dialect) with schema definitions in `apps/workspace/bff/db/schema/`.

## Which database holds a table

One Postgres server holds three databases. A table you cannot find in `app` is
probably in `jobs`: the Python backend's tables live there, and `\dt` in `app`
does not list them. `tests/test_database_placement.py` checks this table
against `deploy/compose/init-db.sql`, the backend's table names and the
backfill manifests.

| Database | Tables | Created by |
|---|---|---|
| `app` | every table in `apps/workspace/bff/db/schema/` | `apps/workspace/migrations/` |
| `jobs` | `job_info`, `job_access`, `job_events`, `document_metadata`, `document_revision_retained`, `document_learned_revisions`, `research_orchestrator_runs` | `init-db.sql`, then the Python stores at first use (`SUMMARY_DB`, `NAT_JOB_STORE_DB_URL`) |
| `checkpoints` | `checkpoints`, `checkpoint_blobs`, `checkpoint_writes`, `checkpoint_migrations` | `init-db.sql`, then LangGraph |

A registered backfill names its database in `backfill.json` (`"database": "jobs"`;
the default is `app`, [backfills.md](../deployment/backfills.md)).

---

## Schema Files

All schemas are in `apps/workspace/bff/db/schema/` and barrel-exported from `index.ts`:

| File | Table |
|------|-------|
| `projects.ts` | `projects` |
| `conversations.ts` | `conversations` |
| `messages.ts` | `messages` |
| `documents.ts` | `documents` |
| `project-folders.ts` | `project_folders` |
| `folder-cards.ts` | `folder_cards` (the tier-1 abstract and key facts of a folder, migration 0180, ADR-0127) |
| `user-preferences.ts` | `user_preferences` |
| `answer-feedback.ts` | `answer_feedback` |
| `platform-lessons.ts` | `platform_lessons`, `platform_lesson_reports`, `platform_lesson_events` |
| `agent-profiler.ts` | `agent_profiler_spans` |
| `citation-events.ts` | `citation_events` |
| `resource-shares.ts` | `resource_shares` |
| `inbox.ts` | `inbox_items` |
| `push-subscriptions.ts` | `push_subscriptions` |
| `mention-requests.ts` | `mention_requests` |
| `conversation-reads.ts` | `conversation_reads` |
| `conversation-restricted-folders.ts` | `conversation_restricted_folders` |
| `conversation-source-projects.ts` | `conversation_source_projects` |
| `answer-contexts.ts` | `answer_contexts` (the per-answer record, ADR-0194) |
| `document-access-log.ts` | `document_access_log` (the download log) |
| `document-quarantine-decisions.ts` | `document_quarantine_decisions` (the content gate's decisions owed to the audit trail) |
| `document-revision-announcements.ts` | `document_revision_announcements` (which new Fassungen `document.new_revision` has announced, once each) |
| `project-memory.ts` | `project_memory` (documented in [`project-memory-design.md`](../architecture/project-memory-design.md); the restricted-memory column below; `evidence` (0127, `jsonb`, CHECK array or NULL): the file names and pages a source-grounded decision was read from, set by the closing extraction) |
| `jobs.ts` | `skills`, and the `JOB_OUTPUTS` vocabulary. Named for the `jobs` and `job_runs` tables it declared until migration 0226 dropped them |
| `task-model.ts` | `task_definitions`, `task_runs` — the collapsed model (migration 0086), and the `TaskPlan` both carry |
| `bff-job-queue.ts` | `bff_job_queue` — the record of each BFF job (migration 0104, ADR-0079, ADR-0150). `bff_job_lane_turns`, the claim queue's lane order, has no reader on this tree since ADR-0150 and stays for now: production's running release is from before the move and claims through it ([below](#bff_job_queue-migration-0104-adr-0079-each-bff-jobs-record-adr-0150)) |
| `inbound-mail.ts` | `inbound_mail_addresses`, `inbound_mails`, `inbound_mail_parts`, `inbound_mail_decisions` — project mail held until a person files it (migration 0196, ADR-0137) |
| `mail-thread.ts` | `mail_threads`, `mail_thread_entries`, `mail_thread_entry_attachments`, `mail_thread_message_ids`, `mail_thread_follows` — the E-Mail-Verläufe (migration 0196, ADR-0137) |
| `project-parties.ts` | `party_roles`, `project_parties`, `project_party_addresses` — who the office mails with on a project, in which role, and which sender is whose ([below](#project-parties-migration-0350)) |
| `mail-imports.ts` | `mail_imports` — the Outlook archive import ([`mail-import.md`](../architecture/mail-import.md); its Verlauf counts below) |

Two things drizzle's schema builder cannot declare live only in the migration
and are kept in step by hand: a foreign key with a column list on its action
(`ON DELETE SET NULL ("conversation_id")`, needed when the key is composite with
`organization_id`, as in `0043_jobs.sql`) and an expression index
(`COALESCE(…)`). A partial index, unique or not, can be declared with
`.where(sql`…`)`, as `mail_imports_one_open_per_person_uidx` is; some older ones
were written only in their migration.

---

## projects

```typescript
// apps/workspace/bff/db/schema/projects.ts
import { pgTable, text, timestamp, uuid } from 'drizzle-orm/pg-core'

export const projects = pgTable('projects', {
  id: uuid('id').primaryKey().defaultRandom(),
  organizationId: text('organization_id').notNull(),
  name: text('name').notNull(),
  createdBy: text('created_by').notNull(),
  collectionName: text('collection_name').notNull(),
  workosResourceId: text('workos_resource_id').unique(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
})
```

| Column | Type | Constraints | Notes |
|--------|------|-------------|-------|
| `id` | `uuid` | PK, `defaultRandom()` | Auto-generated |
| `organization_id` | `text` | NOT NULL | WorkOS organization ID |
| `name` | `text` | NOT NULL | Project display name |
| `created_by` | `text` | NOT NULL | WorkOS user ID of creator |
| `collection_name` | `text` | NOT NULL | Milvus collection name for this project's knowledge base |
| `workos_resource_id` | `text` | UNIQUE | Optional WorkOS FGA resource ID |
| `status` | `text` | NOT NULL, default `active`, CHECK `IN ('active','paused','closed')` | The lifecycle (ADR-0098, migrations 0116 and 0129). Paused: writable, members-only, schedules skipped. Closed (ADR-0090): read-only for files, folders, versions, the profile and project memory, and every organization member may read it. The moves are `PROJECT_TRANSITIONS` (`lib/projects/project-status.ts`) |
| `paused_at` | `timestamptz` | set exactly when `status = 'paused'` | When it was paused (0129) |
| `closed_at` | `timestamptz` | set exactly when `status = 'closed'` | When it was closed; cleared on reopen |
| `closed_by` | `text` | set exactly when `status = 'closed'` | WorkOS user id of whoever closed it |
| `closed_outcome` | `text` | NOT NULL when closed, `completed` or `cancelled` | How it ended: handed over, or not realized (0129). Kept across a reopen as the next close's suggestion, read only while closed |
| `started_on` | `date` | first of a month, CHECK | Steckbrief Beginn (ADR-0091, migration 0117) |
| `ended_on` | `date` | first of a month, not before `started_on`; NOT NULL when closed | Abschluss, named by closing (ADR-0098). Kept across a reopen as the next close's suggestion and read only while closed (`closingOf`) |
| `deleted_at` | `timestamptz` | | Soft delete (ADR-0011) |
| `created_at` | `timestamptz` | NOT NULL, `defaultNow()` | |

**Indexes:** `projects_org_deleted_created_idx` on `(organization_id, deleted_at, created_at)` — tenant list queries (migration `0014`). `projects_org_status_idx` on `(organization_id, status) WHERE deleted_at IS NULL` (migration 0116).

**Constraints (0116, 0129):** `projects_status_check`; `projects_closed_state_check`: closed exactly when `closed_at` and `closed_by` are both set; `projects_paused_state_check`: paused exactly when `paused_at` is set; `projects_closed_outcome_check`: a closed project has a known `closed_outcome` and an `ended_on` (both kept across a reopen).

**The closed-project guard (0116).** `refuse_insert_into_closed_project()` runs `BEFORE INSERT` on `documents`, `project_folders`, `document_versions` and `project_memory`, and raises SQLSTATE `GPC01` when the row names a closed project. It reads the project row `FOR SHARE`, so a close and an insert serialize. Updates are not refused. The down migration refuses while any project is closed.

---

## project_people (migration 0117, ADR-0091)

What the Steckbrief stores about the people on a project. The project's current members are
not rows: they are read from WorkOS (ADR-0100), and a row with their `user_id` only adds their
function, company and months. A member removed from the project gets a row then, as a former
member; everyone without an account is a row added by hand. Personal data of people who mostly
never gave it, so: name, function, company, months, a member's account, and nothing else. Never
read into the agent's prompt (`people-stay-out-of-the-prompt.spec.ts`).

| Column | Type | Constraints | Notes |
|--------|------|-------------|-------|
| `id` | `uuid` | PK | |
| `organization_id` | `text` | NOT NULL | RLS `organization_id = current_org()` |
| `project_id` | `uuid` | NOT NULL, FK `(project_id, organization_id)` → `projects(id, organization_id)` ON DELETE CASCADE | |
| `name` | `text` | NOT NULL, 1–200 characters after trimming | |
| `function` | `text` | ≤ 200 | Funktion: Projektleitung, Statik, Bauherr … |
| `company` | `text` | ≤ 200 | Firma |
| `started_on`, `ended_on` | `date` | first of a month; end not before start | von–bis |
| `user_id` | `text` | | WorkOS user id of a member or former member; checked to be an organization member on write. One row per member: the service updates it rather than adding a second |
| `created_by` | `text` | NOT NULL | |
| `created_at`, `updated_at` | `timestamptz` | NOT NULL | |

Deleted outright, never soft-deleted: the delete is the erasure. The 0115 trigger
(`project_people_closed_project_guard`) refuses a new row in a closed project; a delete is
always possible. Index `project_people_project_idx` on `(organization_id, project_id, name)`.
The down migration drops the table and its rows.

---

## Project parties (migration 0350)

Who the office mails with on a project (Parteien), each in one role, and the
rules that say which sender belongs to which party (KAN-34;
[`inbound-mail.md`](../user-guides/inbound-mail.md#wer-ist-das)). A party is an
organisation or a person acting in one role („IB Keller“ as Tragwerksplanung),
not a person of the Steckbrief: several people of one firm write as one party.
Which party a mail or a mail thread belongs to is derived from the rules on every
read and never stored, so a corrected rule corrects the past too
(`bff/project-parties/resolve.ts`). Never read into the agent's prompt.

### party_roles

The roles an office added to the default list in code
(`bff/project-parties/party-vocabulary.ts`: Bauherr, Tragwerksplanung,
Prüfingenieur, TGA, Bauphysik/Brandschutz, Vermessung, Behörde, Ausführende
Firma, Intern).

| Column | Type | Constraints | Notes |
|---|---|---|---|
| `id` | `uuid` | PK; unique `(id, organization_id)` | |
| `organization_id` | `text` | NOT NULL | RLS `organization_id = current_org()` |
| `label` | `text` | NOT NULL, 1–60 after trimming; unique per organization ignoring case | |
| `created_by`, `created_at` | | NOT NULL | |

Never deleted from the app.

### project_parties

| Column | Type | Constraints | Notes |
|---|---|---|---|
| `id` | `uuid` | PK; unique `(id, organization_id)` and `(id, project_id, organization_id)` | |
| `organization_id` | `text` | NOT NULL | RLS `organization_id = current_org()` |
| `project_id` | `uuid` | NOT NULL, FK `(project_id, organization_id)` → `projects` ON DELETE CASCADE | |
| `name` | `text` | NOT NULL, 1–120 after trimming; unique per project ignoring case | |
| `role_key` | `text` | one of the default keys | |
| `role_id` | `uuid` | FK `(role_id, organization_id)` → `party_roles` | exactly one of `role_key` and `role_id` (`project_parties_one_role`) |
| `created_by`, `created_at`, `updated_at` | | NOT NULL | |

### project_party_addresses

| Column | Type | Constraints | Notes |
|---|---|---|---|
| `id`, `organization_id`, `project_id` | | | RLS `organization_id = current_org()` |
| `party_id` | `uuid` | NOT NULL, FK `(party_id, project_id, organization_id)` → `project_parties` ON DELETE CASCADE | |
| `kind` | `text` | `address` or `domain` | |
| `value` | `text` | lowered and trimmed, 3–320 characters | An exact address, or a domain. The service refuses a public mail domain (`bff/mail-thread/public-mail-domains.ts`) |
| `created_by`, `created_at` | | NOT NULL | |

Unique `(organization_id, project_id, kind, value)`: one sender, one party.
Index on `party_id`. The down migration drops the three tables and their rows.

---

## conversations

```typescript
// apps/workspace/bff/db/schema/conversations.ts
import { pgTable, text, timestamp, uuid } from 'drizzle-orm/pg-core'
import { projects } from './projects'

export const conversations = pgTable('conversations', {
  id: text('id').primaryKey(),
  organizationId: text('organization_id').notNull(),
  createdBy: text('created_by').notNull(),
  title: text('title'),
  projectId: uuid('project_id').references(() => projects.id, { onDelete: 'set null' }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
})
```

| Column | Type | Constraints | Notes |
|--------|------|-------------|-------|
| `id` | `text` | PK | Client-generated (format: `s_` prefix) |
| `organization_id` | `text` | NOT NULL | WorkOS organization ID |
| `created_by` | `text` | NOT NULL | WorkOS user ID |
| `title` | `text` | | Auto-generated or user-set title |
| `project_id` | `uuid` | FK → `projects.id` ON DELETE SET NULL | Scopes knowledge collection |
| `job_id` | `uuid` | FK → `task_definitions.id` ON DELETE SET NULL (repointed by migration `0086`; was `jobs.id`, and the definition ids for job-backed rows are the same uuids) | **Provenance, not ownership**: the definition whose `output='chat'` run was materialised into this thread, or NULL when a person started it (every row before 0044, and the great majority after). `created_by` on a job conversation is still the JOB'S OWNER — a real user id, because the sharing roster, the last-owner invariant, `attributeLegacyAuthor` and audit all read that column as a person — so this column is the only thing that says "nobody typed this". Two behaviours hang off it: rendering the thread with the job's name and a job glyph instead of the owner's face, and filtering it out of the owner's personal sessions list (a weekly job is 52 threads a year) while it stays openable by URL and from the job's run history. `SET NULL`, because deleting a definition must never delete its output. **From PR 1 (ADR-0062) a standing definition owns exactly ONE thread**, and each fire appends its run message to it rather than minting a conversation per fire. The invariant is held by the thread's ID, which is derived from the definition's (`lib/tasks/task-thread.ts`, uuid5) so the primary key plus `ON CONFLICT DO NOTHING` makes „ensure the thread“ idempotent: **this column is NOT unique and cannot become unique**, because every fire before that change stamped its own conversation with the same value, and clearing the duplicates would delete the provenance the column exists for (migration `0091`'s header carries the record). That derived id is also how a reader tells the two apart: the standing thread is shown in the sessions list, the per-fire conversations stay hidden. |
| `audience_version` | `integer` | NOT NULL, default `0` (migration 0261, ADR-0194) | Counts the changes of who may read the chat. Bumped by the database, never the app: trigger `conversations_audience_version` on a change of `visibility`, `created_by` or `project_id` (a hand-set value other than the next number is ignored), and `resource_shares_conversation_audience` on an insert, update or delete of a conversation grant. A bump that would be lost (a grant naming another organization's chat, or none) raises; only the delete of an orphaned grant passes. The BFF decides a turn under the version it read and compares it under the audience lock (`decidedUnder`, `bff/conversation-context/audience.ts`); a chat with no row yet is `null` there, never `0` |
| `personal_shelf_used_at` | `timestamptz` | NULL (migration 0265, ADR-0193) | When a turn of this solo chat without a project first read from its owner's own shelf („Meine Ablage“). Written under the audience lock by the admission (`admitPersonalShelf`, `bff/conversations/personal-shelf-use.ts`); sharing a chat that has it asks its owner first |
| `visibility` | `text` | NOT NULL, default `'private'` | `private` \| `project` \| `organization` (ADR-0032). Read on the hot path with the row, so access resolution costs no join. **Migration 0027 backfilled pre-existing rows with a `project_id` to `'project'`** — conversations used to be resolved org-scoped only, so any org member with an id could read any thread; `'project'` keeps access for everyone inside the project and withdraws the accidental org-wide read. Rows with a NULL `project_id` stayed `'private'` (no project membership could describe their audience). A chat without a project is read only by its creator, its grantees and a named system reader whatever this says (migration 0269), and so is a `private` chat in a project (migration 0322, [row-level security](row-level-security.md#rows-one-person-reads)). |
| `created_at` | `timestamptz` | NOT NULL, `defaultNow()` | |
| `updated_at` | `timestamptz` | NOT NULL, `defaultNow()` | Updated on message activity |

**Indexes:** `conversations_org_updated_idx` on `(organization_id, updated_at)` — tenant list ordered by activity; `conversations_project_idx` on `(project_id)` — FK lookups/cascades (migration `0014`); `conversations_job_id_idx` on `(job_id)` **partial**, `WHERE job_id IS NOT NULL` (migration `0044`) — it exists for the foreign key, since an unindexed referencing column makes every `DELETE FROM task_definitions` seq-scan this table; partial because job-produced conversations are a small minority and It is declared only in the migration, not in the schema file.

---

## messages

```typescript
// apps/workspace/bff/db/schema/messages.ts
import { jsonb, pgTable, text, timestamp, uuid } from 'drizzle-orm/pg-core'
import { conversations } from './conversations'

export const messages = pgTable('messages', {
  id: uuid('id').primaryKey().defaultRandom(),
  conversationId: text('conversation_id').notNull()
    .references(() => conversations.id, { onDelete: 'cascade' }),
  role: text('role').notNull(),
  content: text('content').notNull(),
  metadata: jsonb('metadata'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
})
```

| Column | Type | Constraints | Notes |
|--------|------|-------------|-------|
| `id` | `uuid` | PK, `defaultRandom()` | Auto-generated |
| `conversation_id` | `text` | NOT NULL, FK → `conversations.id` ON DELETE CASCADE | |
| `role` | `text` | NOT NULL | `user`, `assistant`, `system`, or agent name |
| `author_user_id` | `text` | | WorkOS user id of the human author; NULL for assistant/system/tool rows and for messages written before authorship existed. `role` only recorded the KIND of author, which was free with one human per thread and a defect with two. Legacy NULL-author `user` rows are attributed to the conversation's `created_by` **at read time**, never backfilled, so the column never claims a precision the data lacks (spec MG-3). |
| `content` | `text` | NOT NULL | Message body |
| `run_id` | `text` | | The `task_runs` row this message is the account of (migration `0091`, ADR-0062). A run — a scheduled task, and in old chats a deep-research run — is ONE assistant message in the conversation it was commissioned in, and that message carries the run ledger in `metadata.run_ledger`; this column is what finds it. NULL on every message a person or an ordinary turn wrote. `text` and no foreign key, for the reason `document_versions.origin_conversation_id` has none: the honest constraint would be composite with the tenant column, worth its cost on a row that decides access and not on one that decides rendering. Rendering and lookup only — never authorization, which comes from the conversation. |
| `metadata` | `jsonb` | | Flexible: see the key list below |
| `created_at` | `timestamptz` | NOT NULL, `defaultNow()` | The client's time when it sends one (`message-insert.ts`), so it can run behind; it orders the display |
| `received_seq` | `bigint` | NOT NULL, default `nextval('messages_received_seq')` (migration 0266, ADR-0194) | The order in which the server received the message. No insert sets it, so the client cannot move it, and the rows of one batched insert keep their order. The cut for a reader who joined later is taken in this order (`listMessagePage` `until`, `readerCut`). Rows from before 0266 are numbered in `created_at` order |

**`metadata` keys** written by the chat store (`_appendMessage`) and read back by
`server-message-mapper.ts` when a history rehydrates from the server:
`messageType`, `errorData`, `fileData`, `cards`, `cardInteractions`,
`enabledDataSources`, `messageFiles`.

`citations` is the answer's sources in wire spelling, `{v, sources[]}`
(`ui/features/chat/lib/citations/persistence.ts`; the BFF writes the same shape
for an answer no browser stored, `bff/conversations/agent-answer-metadata.ts`).
Since the citations design's slice 1 a source also keeps what its line states
as it was resolved on the day of the answer: `role`, `work_id`, `edition_id`,
`designation`, `edition_label`, `route`, `role_since`, `as_of`,
`last_checked_at`, `freshness`, `language`, `text_status`, `public_url`,
`retrieved_at`, `revision`, `version` (`shared/citation-line.ts`). Every field is
optional and the column has no constraint on its shape, so no migration: a row
stored before carries none and reads as a citation with no status line.

`cardInteractions` is the user's answer to each interactive card of that answer
— `{ "<cardType>-<index>": { decision, decidedAt } }`, `decision` from a closed
union and `decidedAt` a UTC ISO instant (ADR-0030). It is why a settled
`project_profile_patch` / `memory_proposal` cannot re-offer a button that would
apply the same write twice, for a card without a `proposal_id`. A card that has
one (ADR-0105) is decided on the `proposed_changes` row and writes nothing here;
the row is also what the agent reads back in `PROPOSAL_DECISIONS`. Unlike the other keys it is usually written *after*
the insert, via `PATCH /api/conversations/{id}/messages/{messageId}` (merged per
card key); it also rides the INSERT when a decision was already recorded
locally, which is how a decision made before the row existed still reaches the
server.

`run_ledger` is the run's own account of itself — phases, steps described by the
INTENT the runner stated (never a tool name), the documents each step reached,
and the terminal result or error. It is written by the fold in the Python tier
through `POST /api/internal/runs/{runId}/ledger` and sanitized on write and again
on read (`lib/runs/run-ledger.ts`, `server-message-mapper.ts`) — the same
contract `retrieval_ledger` keeps, and for a stronger reason: the payload is
produced by a different deployable. The shape is defined once in zod
(`lib/runs/run-ledger-types.ts`) and exported to
`apps/workspace/tests/fixtures/run-ledger.schema.json`, which the Python models
(`packages/agent/src/agent/common/run_ledger.py`) validate against (ADR-0055, ADR-0062).

**English names in the metadata (migrations `0163`, `0164`).** The closed
vocabularies inside `metadata` were German identifiers and are English now.
Migration `0163` rewrote, in one pass over the rows that hold an old name:
`findings` status (`met` \| `not_met` \| `open` \| `not_applicable`) and
grounding (`sourced` \| `derived` \| `open`); a callout's `kind` (`note` \|
`warning` \| `deadline` \| `tip`); the run ledger's `status` (`created`,
`running`, `waiting`, `done`, `failed`, `cancelled`, `interrupted`), its phases
(`planning`, `researching`, `checking`, `writing`, `filed`) and the `grundlage`
key, now `basis`; a citation's `kind` (`building_law`, `office`, `project`,
`web`, `measurement`), `lane` (`building_law_oib`, `office_piloti`, `project_mail`, …),
`binding_status` (`binding`, `declared_binding`, `interpretive`, `unknown`),
`rank` (`federal_law`, `state_law`, `ordinance`, `authority_info`,
`external_standard`) and the key `punkt`, now `clause` (also on quote stamps);
the Herleitung's trace lanes, its locator event `status.retrieval.clause` and
the degraded reason `basis_unread`; and the card fields `staging_area`,
`building_class`, the railing `context`, a section marker's `escape_level`, the
`/drafts/` root of a draft's path and a document's `source` (`project` \|
`office`), inside a `surface` card too. Migration `0164` did the same for the
plan: the `plan_json` fence of a plan preview and the `approve {…}` reply
(`basis`, `excluded`, `documents`; genre `inspection_report` \| `file_note` \|
`comparison` \| `checklist` \| `report`; depth `quick_check` \| `expert_report`),
`plan.documents` on `task_definitions` and `task_runs` (and on `tasks`, dropped
since by 0226), and
`proposed_changes.payload.operations[].source`, with the CHECK that reads it.
Both have a `.down.sql`. The readers keep one table per vocabulary for the old
spellings (`LEGACY_*`, listed in each migration's header) for one release.

**Indexes:** `messages_conversation_created_idx` on `(conversation_id, created_at)` — conversation history reads (migration `0014`; Postgres does not auto-index FK columns); `idx_messages_run_id` on `(run_id)` **partial**, `WHERE run_id IS NOT NULL` (migration `0091`) — a run message is a small minority of all messages, and an index entry per chat message would be paid for on every insert. It is declared only in the migration, not in the schema file.

---

## documents

```typescript
// apps/workspace/bff/db/schema/documents.ts
import { pgTable, uuid, text, timestamp, jsonb, integer, index } from 'drizzle-orm/pg-core'
import { projects } from './projects'

export const documents = pgTable('documents', {
  id: uuid('id').primaryKey().defaultRandom(),
  organizationId: text('organization_id').notNull(),
  projectId: uuid('project_id').notNull()
    .references(() => projects.id, { onDelete: 'cascade' }),
  createdBy: text('created_by').notNull(),
  // The stored name, a label: the document's identity is `id` (ADR-0200), and
  // a name is unique within its folder. A rename writes `display_name`
  // (migration 0048); only a move that keeps both documents rewrites it.
  filename: text('filename').notNull(),
  displayName: text('display_name'),
  // The file the file service holds for this document (migration 0308);
  // NULL on a row of before the switch whose object the copy job found gone.
  fileId: uuid('file_id'),
  // The revision of the last state the file service told about this row.
  filesRevision: bigint('files_revision', { mode: 'number' }).notNull().default(0),
  collectionName: text('collection_name').notNull(),
  fileSize: integer('file_size'),
  contentType: text('content_type'),
  // Where the file sat before it was uploaded, for a folder upload — e.g.
  // `Wohnbau Nord/03_Einreichung/EG.pdf`. NULL for a picked file, which
  // genuinely has none. Written once and never rewritten: this is a fact about
  // the ORIGINAL, deliberately not `folder_id` / the materialised folder path
  // (ADR-0049), which are the agent's own filing and are meant to be rearranged.
  // Migration 0072.
  originPath: text('origin_path'),
  // A digest of the stored bytes, `sha256:<hex>`, or NULL when unknown. What
  // makes a folder RE-upload cheap: the browser hashes only the files whose
  // name and size already match a document here and sends the ones whose
  // digest differs, so a 500-file re-sync of an Einreichung uploads the eight
  // that changed. NULL means "unknown" — a file matching such a row is treated
  // as CHANGED, never as unchanged; `uploadDocument` then compares the digest
  // it computes from the bytes against this column and, when they agree and the
  // row has landed in the right folder, returns without writing the object or
  // re-ingesting, which is what stops a corpus older than this column paying
  // for the same re-sync twice. Not an identity (a document is still identified
  // by its filename within a collection, 0074) and not a trust boundary.
  // Migration 0078.
  contentHash: text('content_hash'),
  status: text('status').notNull().default('pending'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  errorMessage: text('error_message'),
  metadata: jsonb('metadata'),
}, (table) => ({
  projectIdx: index('documents_project_idx').on(table.projectId),
  collectionIdx: index('documents_collection_idx').on(table.collectionName),
  statusIdx: index('documents_status_idx').on(table.status),
}))
```

| Column | Type | Constraints | Notes |
|--------|------|-------------|-------|
| `id` | `uuid` | PK, `defaultRandom()` | |
| `organization_id` | `text` | NOT NULL | |
| `project_id` | `uuid` | FK → `projects.id` ON DELETE CASCADE | **Nullable since ADR-0024**: `NULL` for org-wide `office_shelf` documents; set for `project` documents. |
| `scope` | `text` | NOT NULL, DEFAULT `'project'` | ADR-0024 discriminator: `'project'` (hangs off `project_id`) or `'office_shelf'` (org-wide, `project_id` NULL, `collection_name = archiv_<orgId>`). |
| `created_by` | `text` | NOT NULL | Uploading user ID — for an agent-authored document, the **commissioning** user, until a person supplies its current bytes: a replace upload, or text written into the draft that is the item's bytes, makes that person the uploader, who alone opens them while they are held. Provenance of the row, never responsibility for the content (ADR-0047); who is on the hook lives in `resource_assignments`. |
| `authored_by` | `text` | NOT NULL, DEFAULT `'user'` | **Migration `0063`**: whose hand wrote the bytes. `user` (somebody uploaded a file) and `agent` (a commissioned run produced it) are the members that exist today, declared as the `DOCUMENT_AUTHORS` tuple the way `DOCUMENT_SCOPES` is. No CHECK on the value, so a later producer (`system` for a scheduled sync, `import` for a partner feed) is a TypeScript change — anticipated, not promised, and nothing writes either today. Every row predating the column is `user` by definition, so there is no backfill (the `storage_bucket` reasoning again). |
| `authored_by_producer` | `text` | | **Migration `0063`**: WHAT wrote a non-`user` document, as a producer identifier (`deep_research`, `diagram_svg`, `diagram_pdf`), never a display label. A producer is a KIND OF DELIVERABLE, not a piece of software — which is why one run can carry two of them, and why migration `0065` makes it half of the idempotency key. `NULL` for everything a person uploaded. Separate from `authored_by_ref` because a reference identifies the producer only while there is exactly one of them; recovering it later from pruned job history is archaeology. Since migration `0066` it is also what the reference KIND is derived from. |
| `authored_by_ref` | `text` | | **Migration `0063`, renamed by `0066`**: the identifier of the thing that produced a non-`user` document. `NULL` for everything a person uploaded. `text`, not `uuid` — every kind of reference is carried from somewhere else, never generated here. It was called `authored_by_run_id` and documented as "the backend async job id of the run", which was true while `deep_research` was the only producer and false for the two diagram producers, whose reference is the chat answer the drawing came from plus a hash of its source. Read it WITH `authored_by_ref_kind`. |
| `authored_by_ref_kind` | `text` | | **Migration `0066`**: what kind of identifier `authored_by_ref` holds — `agent_run` (a backend async job id in the `agent_host` job store) or `answer_artifact` (one artifact inside one chat answer). `NULL` for everything a person uploaded. Derived from `authored_by_producer` by the one filing path (`GENERATED_DOCUMENT_PRODUCER_REF_KINDS`), never chosen at a call site, so a producer and the kind of identity it files under cannot disagree. No CHECK on the value, so a further kind is a TypeScript change — the `authored_by`/`scope` arrangement. It is ALSO the WorkOS audit target type on `document.generated`, so a kind added to `AUTHORED_REF_KINDS` owes an entry in `lib/audit/schemas.mjs` — without it WorkOS rejects the event, and because that emit throws, the rejection unfiles the document rather than losing a log line. Backfilled from the producer by `0066`, which refuses to run rather than guess a kind for a producer it does not know. |
| `filename` | `text` | NOT NULL | Original filename — the document's IDENTITY, not its label. It addresses the SeaweedFS object and, as `(collection_name, filename)`, every chunk the retrieval index holds for the document, so it is written at upload and never updated. A document the agent wrote whose versions may be **published** carries the namespace `piloti/<document id>/<name>` from creation (ADR-0054, `lib/documents/agent-namespace.ts`), so a model-chosen title cannot collide with a person's upload; the OBJECT key is built from the bare name and stays flat, and the ingest dispatch states this column as `file_name` rather than letting the backend derive it from the key. |
| `display_name` | `text` | | **Migration `0048`**: what a reader sees, once somebody has renamed the document. `NULL` = never renamed → show `filename`, which is what every earlier row means (no backfill). Resolve the pair with `documentDisplayName` (`lib/documents/display-name`) rather than reading the column directly. Written by `PATCH /api/documents/{id}`, which also mirrors the value onto the backend metadata store's `display_title` so citation chips follow the rename without a re-ingestion. Renaming `filename` instead would orphan the document's chunks — the migration spells out why. |
| `file_id` | `uuid` | NULL only on a row of before the switch, until the copy job names its file, and for good when it finds its object gone (the row then fails `bytes_missing`) | **Migration `0308`**: the file the file service (`apps/files`) holds for this document. Every read, link and declaration names it, through `fileOf`, which answers `410 FILE_MISSING` for a NULL one; the web app holds no object key. |
| `files_revision` | `bigint` | NOT NULL, DEFAULT `0` | **Migration `0308`**: the `revision` of the last state the file service told about this row. A state is applied only when its revision is larger (`applyFilesState`, `lib/documents/repository/reconcile.ts`), so a late or repeated push changes nothing; the answer to a declaration also applies at an equal revision to a settled row whose status it moves ([document-ingestion.md](../technical-reference/document-ingestion.md)). |
| `storage_key` | `text` | nullable since `0308` | Where the bytes of a row of before the switch sat in the object store; no longer written or read by the web app. No longer read once the copy job has run. |
| `storage_bucket` | `text` | | **ADR-0043** (migration `0033`): the S3 bucket of a row of before the switch; `NULL` meant the deployment's shared bucket. No longer written or read by the web app; dropped with `storage_key`. |
| `collection_name` | `text` | NOT NULL | The retrieval collection holding the document's chunks. For a project document it is the project's `collection_name`, **or, under a restricted folder, that folder's own collection** `<project collection>_r<12 hex of the folder id>` (ADR-0087). Which one is a function of the folder tree: `lib/projects/collection-placement.ts` moves rows when the tree changes: it re-points the row and declares the document to the file service with the new scope, which moves what it already read. |
| `file_size` | `integer` | | Size in bytes |
| `content_type` | `text` | | MIME type |
| `status` | `text` | NOT NULL, DEFAULT `'uploaded'`, CHECK `documents_status_known` | **Migration `0135`** (ADR-0104): one of `uploaded` (bytes here, the file service has not answered yet), `pending` (the file service has it queued or waiting), `processing` (the file service is reading it, or the BFF works on it locally: the extraction of an IFC model), `completed` (read; citable), `failed`, `quarantined` (the content check holds it, ADR-0086), `stored` (bytes here and deliberately not read: an agent document nobody published, an archived document), `cancelled` (a person stopped the read before it finished; **migration `0153`** widened the CHECK to add it). TERMINAL: `completed`, `failed`, `quarantined`, `stored`, `uploaded`, `cancelled`; `stored` and `cancelled` must stay out of the in-flight set the sweep of unsettled documents asks about (`lib/documents/stale-pending.ts`). Open `text` until 0135, which rewrote the legacy spellings (`ready`, `ingested`, `success`, `processed` → `completed`; `error` → `failed`). Vocabulary: `lib/documents/document-status.ts` — `DOCUMENT_STATUSES` |
| `error_message` | `text` | | Error details if status is `failed`. A `quarantined` row still carries the job's legacy `quarantined:{json}` text for one release; nothing reads it but `quarantineVerdictOf`, and only where `quarantine` is NULL |
| `quarantine` | `jsonb` | CHECK `documents_quarantine_shape_check` (NULL, or an object with a `reasons` array), CHECK `documents_quarantine_held_check` (NULL unless `status = 'quarantined'`) | **Migration `0148`, ADR-0113**: why the content check held the row, as the ingest job's typed verdict (`{reasons:[{kind, term?, count, pages, pages_truncated?, sample?}], checked, omitted?, after_transcription?}`; kinds kept as the job wrote them). Written by `applyFilesState` with the `quarantined` status, from the verdict of the file service's `held` state (`storedVerdictOf`, `lib/files/state-mapping.ts`); cleared by `markScreeningReleased`. Read through `quarantineVerdictOf` (`lib/upload-screening/quarantine.ts`), and shown only to whoever may see the held row. The migration backfilled it row by row from `error_message`; a row whose message did not parse stays NULL and is read from the message. The down drops it (lossless for older builds, which read `error_message`) |
| `metadata` | `jsonb` | | Internal to the BFF, never sent to a browser. `filesFile`, `filesRound` and `ingestContentHash` (the file, the round and the digest the last declaration to the file service named, written by `stampDeclarations` before the declaration is sent; a state told about another file is ignored), `filesRead` (`{file, round}` of the last reading that made the row `completed`, so a move or rename of a read document keeps it `completed`), `filingChoice` (`{documentType?, revisionOfId?}`: what the person filing those bytes chose, the Fassung as the older document's id, kept so a reviewer's release of a held file declares it again after re-resolving the id; `lib/documents/filing-choice.ts`), `bffJobId` (a job at `processing`, below) |
| `screening_outcome` | `text` | CHECK `NULL` or `clean`/`partial`/`unchecked`/`quarantined`/`released` | **Migration `0109`, ADR-0086**: what the local content screening found before the first model call. `NULL` = not screened (a row older than the column, or one replaced since: a replacement resets it). `partial` = some pages had no text layer and were checked by name only; `unchecked` = no text could be read locally at all; `quarantined` = a term or detector matched and nothing went to a model. Written by `applyFilesState` from the file service's state: `quarantined` for a `held` state, the reported result for a `searchable` state of a screened reading. A reading declared with the screening off writes none, so a held document stays held. |
| `screened_hash` | `text` | | **Migration `0123`, ADR-0086**: the `content_hash` of the bytes `screening_outcome` judged (or, with screening off, the completed read covered). Recorded by the dispatch beside its job id (`metadata.ingestContentHash`), written by reconciliation with the verdict and by a release. Every row passes the hold only while it equals `content_hash`, so bytes swapped in after a verdict are held until their own screen. On a document the agent filed it is also written when the agent supplies the bytes (at filing, and when a version the agent wrote becomes current: `clearedItemBytes`), so the agent's bytes are cleared as written and a person's upload onto it, or a person's text in its draft, waits for its verdict (migration `0341` stamped the agent's rows written before). Backfilled to `content_hash` for every person's upload. |
| `screening_released_hash` / `screening_released_by` / `screening_released_at` | `text` / `text` / `timestamptz` | all three or none (CHECK) | **Migration `0109`**: a reviewer released a quarantined document. The release names the BYTES (`content_hash` at the time), so a replacement under the same id is screened again instead of riding the old release. |
| `upload_batch_id` | `uuid` | partial index | **Migration `0110`**: the upload gesture this row arrived in (`upload_batches.id`). Recorded only when the batch is the uploader's own, open one for this shelf; anything else is ignored rather than refused. No FK: a batch is history, and pruning it must not touch documents. |
| `created_at` | `timestamptz` | NOT NULL, `defaultNow()` | |
| `updated_at` | `timestamptz` | NOT NULL, `defaultNow()` | |

**Indexes:**
- `documents_project_idx` — on `project_id`
- `documents_collection_idx` — on `collection_name`
- `documents_status_idx` — on `status`
- `documents_quarantined_idx` — on (`organization_id`, `updated_at`), **PARTIAL** (`WHERE status = 'quarantined'`) — the quarantine queue (migration `0109`). `quarantined` is a terminal status like `stored`: never in `IN_FLIGHT_STATUSES`, never dispatched until a reviewer releases it.
- `documents_upload_batch_idx` — on `upload_batch_id`, **PARTIAL** (`WHERE upload_batch_id IS NOT NULL`) — a batch's documents, for its settlement and summary (migration `0110`)
- `documents_org_scope_idx` — on (`organization_id`, `scope`) — bounds the org-wide Archiv listing (ADR-0024)
- `documents_conversation_idx` — on `conversation_id`, **PARTIAL** (`WHERE conversation_id IS NOT NULL`) — the session-document listing and the composite FK's referencing side (migration `0049`)
- `documents_agent_authored_idx` — on (`project_id`, `created_at DESC`), **PARTIAL** (`WHERE authored_by = 'agent'`) — makes "everything the agent wrote in this project" a point query in the listing's own sort order, while carrying no entry for the human uploads that are the overwhelming majority (migration `0063`). The predicate names `agent` rather than `<> 'user'`, so a second producer needs it widened or an index of its own.

- `uniq_documents_authored_ref_producer_per_project` — **UNIQUE**, on (`organization_id`, `project_id`, `authored_by_ref`, `authored_by_producer`), **PARTIAL** (`WHERE authored_by <> 'user'`) — one machine-authored document per reference per producer. Its columns are exactly the WHERE clause of `findDocumentAuthoredByRef`: an index narrower than that probe rejects rows the probe would accept, a wider one admits the duplicates the probe was meant to prevent, so the two are changed together or not at all. Introduced without the producer as `uniq_documents_authored_run_per_project` (migration `0064`, one document per RUN) and widened by migration `0065`, because a run can owe more than one file — a diagram is a previewable SVG that carries its own source and an attachable PDF, and under the old key the second call answered "already filed". Restated under the renamed column by migration `0066` rather than renamed, so the live rule is readable in one file instead of split between a `CREATE` in `0065` and an `ALTER … RENAME` in `0066`. `authored_by_ref_kind` is deliberately NOT in the key: it is a function of `authored_by_producer`, which is already in it. Partial on `<> 'user'` because the CHECK below deliberately lets a HUMAN row carry a reference too, and two colleagues saving one run's artefact into one project must not collide. A NULL producer is not covered (NULL never equals NULL), which `documents_authorship_requires_provenance` makes unreachable for these rows.

- `uniq_documents_live_name_per_collection` — **UNIQUE**, on (`organization_id`, `collection_name`, `COALESCE(folder_id, nil uuid)`, `lower(normalize(btrim(filename), NFC))`), **PARTIAL** (`WHERE authored_by = 'user' OR authored_by_producer IN ('agent_document', 'agent_file')`) — one live document per name per FOLDER (ADR-0200, migration `0271`; before it, per collection: `0074`, widened by `0083`, `0243` and `0246`). A document's identity is `documents.id`; the name is its label, compared trimmed, NFC-normalised and case-folded. The project root keys as the nil UUID, because NULL never equals NULL in a unique index, so the root is a folder of its own, and a shelf without folders (a chat's attachments) keeps one document per name. `lower()` folds what the database's `LC_CTYPE` folds, which under C is ASCII only: `Plan.pdf` and `plan.pdf` collide here, `Änderung.pdf` and `änderung.pdf` do not. The BFF decides first, with `documentNameMatchKey` over the file name and the rename (`findLiveDocumentByFilename`, which narrows in SQL and matches in TypeScript), and answers a held name with `409 name_conflict` until the request chooses `replace`, `keep_both` or `skip`; this index closes the race the probe cannot. The predicate's arms: `authored_by = 'user'` is 0074's rule, and `authored_by_producer IN ('agent_document', 'agent_file')` (0246) are the machine producers whose documents may be published and so indexed (ADR-0054, ADR-0182); any other machine-authored row carries a model-chosen name, owns no chunks, and may share a person's name. Its refusal is an OUTCOME, not a bug: `insertDocumentWithinQuota` maps a 23505 on THIS index (by name, `lib/documents/unique-conflicts.ts`) to `LiveFilenameTakenError`, and the upload retries its decision once (`retryRacedUpload`): the refused insert charged nothing and `admitOrDiscard` already deleted the loser's object, so the retry meets the winner as a held name and does what the request chose. 0271's guard refuses to build the index while a folder holds two live names that differ only in case, form or whitespace, listing them, and deduplicates nothing ([the runbook](../deployment/documents-unique-per-folder-runbook.md)). Created with `AND deleted_at IS NULL` and restated without it by migration `0077`, which dropped `documents.deleted_at`: the column was added by `0009` for a soft delete that documents never got (every document delete is a hard DELETE), so the clause was inert, and a predicate over a column nothing writes hides rows the day something does. `projects` and `conversations` keep their `deleted_at`.

The three `authored_by` partial indexes above live **only in the migration** — they were never declared in the schema file, although `.where(sql`…`)` can express them — with a NOTE beside the relevant column in `schema/documents.ts`; the filename one is declared in the schema as well. `documents.spec.ts` pins each one to its migration so a regeneration cannot quietly drop it.

**Constraints:**
- `documents_folder_requires_project` — `folder_id IS NULL OR project_id IS NOT NULL OR scope = 'office_shelf'`: a filed document is a project document or an Archiv one. Introduced as "a document with a folder has a project" so the composite `(folder_id, project_id)` FK checks anything under MATCH SIMPLE (migrations `0030`, `0031`); widened by migration `0102`, whose next constraint now checks every folder reference whatever the project
- `documents_folder_id_organization_id_scope_fkey` — FK (`folder_id`, `organization_id`, `scope`) → `project_folders (id, organization_id, scope)`, `ON DELETE CASCADE` (migration `0102`, ADR-0078). A document's folder is on its own **shelf and tenant**: a project document cannot be filed in an Archiv folder (nor the reverse), neither in another tenant's folder, and a `session` attachment cannot be filed at all — no folder row can carry scope `session`, so the key has nothing to match. MATCH SIMPLE skips it when `folder_id` is NULL. The cascade is only a backstop and agrees with `documents_folder_id_project_id_fkey`: `deleteShelfFolder` re-files a folder's documents and children into its parent before it removes the row
- `documents_session_requires_conversation` — the scope partition: a `session` row has a conversation, nothing else does, and a `session` row has no project (migration `0049`)
- `documents_authorship_requires_provenance` — `authored_by = 'user' OR (authored_by_producer IS NOT NULL AND authored_by_ref IS NOT NULL AND authored_by_ref_kind IS NOT NULL)`. A document no person wrote can always say what wrote it, which one, and what kind of identifier that is; one that cannot is an audit trail in appearance only. The third conjunct is migration `0066`'s: the first two were satisfiable by a row whose reference nobody could resolve, because the column's name asserted a job id over a value that was not one. Written against `<> 'user'` rather than against `agent` so a member added to `DOCUMENT_AUTHORS` arrives already constrained instead of arriving as a hole nothing notices (migration `0063`). One-directional: a `user` row carrying all three is legal.

- `documents_screening_outcome_check` and `documents_screening_release_complete_check` — the vocabulary of `screening_outcome`, and a release that is all three columns or none (migration `0109`).
- `documents_lifecycle_known` — `lifecycle IN ('active', 'archived')` (migration `0082`). A CHECK where `scope` and `status` deliberately have none, because this column gates a LISTING: a third value nothing knows how to render would silently hide documents, and that looks like data loss to the person whose file vanished.

**Version pointer (migration `0082`, ADR-0054):** `published_version_id` names the `document_versions` row whose bytes the storage columns above mirror, through a composite foreign key on `(published_version_id, id)` → `document_versions (id, document_id)` — so a document can only ever point at a version OF ITSELF. `ON DELETE SET NULL`: discarding a version must not take the item with it. The constraint lives only in the migration, because declaring it in drizzle would make `documents.ts` and `document-versions.ts` import each other.

---

## document_versions (migration 0082, ADR-0054)

One row per set of bytes a document has ever had, plus the one fact the item
could not carry: **whether anybody has asserted the content**.

It is not an agent-only structure. Re-uploading a file under a name a collection
already holds has replaced the document in place since migration `0074` — the
same id, so citations, chat subjects and folder placements survive — and then
threw the previous bytes away. That was versioning without the history. Now:

| Who | What happens |
|---|---|
| a person uploads a file | version 1, `published`, `origin = 'upload'`, `published_by = created_by` and **no approver** (migration `0137`) — the person who uploaded it IS the assertion, and no review round is invented. Rows written before 0137 carried the uploader in `approved_by`; the migration cleared it |
| a person re-uploads the same name into the same folder (or chooses „Ersetzen“) | version N+1, `published`; version N becomes `superseded` and **keeps its object**, under the `v<n>/` storage prefix it was written to |
| a person files a file the agent made (its card, or `conversation_draft_file` at their request) | version 1, `published`, `origin = 'filing'`, `published_by` = the filer and **no approver** (migration `0249`, ADR-0054 update of 2026-11-18): the person who files it signs it off. Filing it again publishes the next Fassung the same way |
| a background run files its result (a task's report; a deep-research report in the past) | version 1, `draft`, `origin = 'draft'`, submitted for review: an open `document_version_reviews` round makes it `in_review` until a person approves (publishes), asks for changes or rejects it (`discarded`) (ADR-0222) |

`documents.published_version_id` points at the live version and the item's
`file_id` / `file_size` / `content_type` / `content_hash` mirror it, which is
what makes every reader of the item (preview, download, thumbnail, declaration)
work without asking for the version.

**Columns:** `id`, `organization_id`, `document_id` + `project_id` (composite FK
to `documents (id, project_id)`, the `documents_folder_id_project_id_fkey`
shape; `project_id` is NULL for the Archiv and session shelves, where MATCH
SIMPLE skips the check — and cascades nothing — which is why migration `0094`
adds the plain `document_versions_document_id_fkey`, `document_id → documents
(id) ON DELETE CASCADE`, holding on every shelf; a 23503 on either key is an
upload recording its version for a document deleted first,
`DocumentDeletedError`, a 409), `version_number`, `state`, `file_id`
(migration `0308`; `storage_key` and `storage_bucket` stay nullable for rows of
before the switch; `file_id` NULL for good on one whose object the copy job
found gone, whose reads answer `410 FILE_MISSING`), `content_type`, `file_size`, `content_hash`,
`submitted_by`/`_at`, `reviewed_by`/`_at`, `approved_by`/`_at`,
`published_by`/`_at`, `review_comment`, `created_by`,
`origin_conversation_id` (migration `0084`), `submitted_by_actor` (migration
`0085`), `screened_hash` (migration `0131`), `created_at`, `updated_at`.

**`screened_hash` (migration `0131`, ADR-0086):** the `content_hash` of this
version's bytes when a screening verdict passed them, the version's own verdict
that `documents.screened_hash` cannot keep once a re-upload replaces those
bytes and resets it. It counts only while it equals `content_hash`
(`versionBytesPassedScreening`), so a content write leaves it behind. One
writer, `recordVersionVerdict` in `lib/documents/repository.ts`, in the
transaction that records the item's verdict: the reconcile sets it on every
version of the document holding the bytes a completed, passing job judged and
clears it on a quarantine of those bytes; a reviewer's release sets it on the
released bytes. A forked draft carries its source's value with the bytes it
copies. On a document the agent filed, a version whose bytes the agent supplied
is written with it set (`screenedHashAtWrite`, migration `0341` for the rows
before); a person's upload or text write leaves it NULL. Backfilled where the rows prove a pass about exactly those bytes: the
item's passing verdict about them, or a standing release of them
(`screening_released_hash`) that no current quarantine of the same bytes
overrides. A version superseded before 0131 whose item verdict had already been
reset stays NULL, and stays closed to members.

**Constraints — the ratchet, not decoration:**

- `document_versions_state_known` — `draft | published | superseded | discarded`, plus `in_review | changes_requested | rejected`, which the expand step (migration `0336`, ADR-0222) still reads and no longer writes; generated from `DOCUMENT_VERSION_STATES` so the tuple and the CHECK cannot drift. Review is the round in `document_version_reviews`; the standing a reader shows comes from `versionStanding`.
- `document_versions_created_by_actor_known` — `human | agent` (migration `0336`). `created_by_actor` and `created_in_conversation_id` record who made the version and in which chat; the trigger `document_version_birth_is_fixed` refuses any update of either. `origin_conversation_id` keeps meaning the last chat that wrote it. Rows older than `0336` keep the default, a person's in no chat: the last writing chat is no record of who made a version.
- `base_version_id` and `restored_from_version_id` (migration `0336`), each a composite FK `(col, document_id)` → `document_versions (id, document_id)` `ON DELETE SET NULL (col)`. `base_version_id` is the version that was current when a draft began; a draft whose base is no longer current is stale and waits for a person's yes before it becomes current. `restored_from_version_id` is the older version a restored draft copies.
- `document_versions_review_complete` — `(reviewed_by IS NULL) = (reviewed_at IS NULL)`. Copied from `tasks_review_complete` (migration `0075`): a decision is by somebody, at some time, or it is not a decision.
- `document_versions_published_is_approved` — `state <> 'published' OR origin IN ('upload', 'filing') OR (approved_by IS NOT NULL AND approved_at IS NOT NULL)` (migration `0137`, widened by `0249`). **The publish door.** Only a published version is ever dispatched to the retrieval index, so this makes "indexed ⟹ a person uploaded it, filed it or approved it" a row invariant rather than a predicate in a fail-open retrieval path.
- `document_versions_origin_known` — `upload | filing | draft` (migration `0137`, `filing` from `0249`, ADR-0104). How the version began: a person's upload, a person's filing of a file the agent made, or a draft that is published only through an approval. Defaults to `draft`, the value that demands an approver, so a writer that names none is refused rather than publishing unreviewed bytes.
- `document_versions_title_block_code_bounded` — `title_block_code IS NULL OR char_length(btrim(title_block_code)) BETWEEN 1 AND 16` (migration `0302`). With `title_block_issued_on` (`date`), what the revision's title block printed, kept on the version once read so it survives the upload that replaces it; NULL where nobody read it ([revisions](../architecture/revisions.md#revisions-in-the-drawing-review)).
- `document_versions_refusal_has_comment` — `state NOT IN ('changes_requested', 'rejected') OR review_comment IS NOT NULL`. A refusal with nothing in it is a decision the next attempt cannot act on.
- `document_versions_submitted_by_actor_known` — `human | agent` (migration `0085`).

**One number per document (migration `0092`):** the constraint
`document_versions_document_id_version_number_key` is `UNIQUE (document_id,
version_number)`, and it replaced the plain `idx_document_versions_document` on
the same columns. The number used to be `max + 1`, read in one statement and
inserted in another (and on the upload paths read before the bytes even moved),
so two overlapping re-uploads of one filename both recorded „Version N" and
both wrote the same object key. Now:

- the number is allocated INSIDE the inserting transaction, under a
  per-document advisory lock (`allocateVersionNumber`,
  `lib/documents/version-repository/insert.ts`, key `document_versions:<document id>`).
  Neither insert accepts a number from its caller; the type does not have the
  field;
- the object key is unique per WRITE, not per number: `…/doc/<id>/v<n>/<write
  id>/<file>` (`versionWriteKey`, for every write but a first upload on every shelf). The `v<n>` in a key is
  the number the writer expected (`nextVersionNumber` is a hint) and can differ
  from the row's; nothing reads it back. Version 1 of a fresh upload keeps the
  flat `doc/<id>/<file>` key, which is unique because the id is new. A
  RE-upload always takes the write segment (`versionWriteKey`), even when the
  hint reads 1: the hint is 1 whenever the existing row has no version yet —
  the winner of a concurrent first upload, between its insert and its version —
  and the shortcut would aim the PUT at that row's own object;
- each upload records its version with the columns ITS request stored
  (`recordUploadedVersion`'s `stored`), never re-read off the item row an
  overlapping upload may have rewritten.

The migration first moves every row that shares its number with an EARLIER row
of the same document to the end of that document's history (`max + 1`, … in
creation order). The earliest row keeps its number, every unambiguous row keeps
its number, and no storage key or state changes. A 23505 on this constraint
means a path inserted a version without the lock.

**Indexes:** the unique constraint's own index on `(document_id,
version_number)`, `idx_document_versions_organization_id`, and two PARTIAL unique indexes that
live only in the migration (with `COMMENT ON INDEX`, because the next person to
meet one meets it as a constraint violation in a log line):
`uniq_document_versions_open_per_document` — at most one `draft`/`in_review`/
`changes_requested` version per document, so two chat turns cannot fork one file
into two live drafts — and `uniq_document_versions_published_per_document`.
`insertDocumentVersion` maps a 23505 on the FIRST one, by name, to
`OpenVersionExistsError` (a `409`); `forkDraftVersion` re-reads the winner and
answers the same `409 { versionId, state }` its probe gives, so two forks at
once are one draft and one 409, never a 500. A 23505 on any other constraint of
the table stays unmapped: on the number key it means a path skipped the lock, on
the published index it means a published row was inserted outside
`insertPublishedVersion`, and both are bugs.

The second one is why publishing is ONE transaction: "two published versions of
one document" is unrepresentable, so the previous version must already have been
superseded at the instant the new one becomes published, and a supersede that
then lost the compare-and-swap race would leave the document with no published
version at all.

There are two such transactions, and the second one was missing at first.
`promoteVersionToPublished` moves an EXISTING version to `published`. A version
that is BORN published — every human upload — cannot use it: the row has to be
INSERTED as `published`, and the index is a plain partial unique index, checked
per statement rather than deferred, so that insert is refused while the previous
version is still published. The insert therefore lives inside the same
transaction as the supersede (`insertPublishedVersion`), supersede first. Before
that, **every re-upload of a document failed** on the constraint.

**Bytes:** a superseded version keeps its object. They are purged when the
document is deleted — `deleteDocument`, `deleteOfficeShelfDocument` and
`deleteSessionDocument` each walk every version (`listDocumentVersionObjects`
pages through all of them; it used to stop at the 500-row list page and leak
the rest) — and not when one is replaced.
The consequence is stated rather than hidden: superseded versions stay charged
against the organization's storage quota, because they exist. A per-organization
retention policy is a later row on a later table.

**Replacing a draft's bytes (`PUT …/content`):** the swap is `UPDATE … WHERE
state = $read AND file_id = $read AND content_hash = $read` (`IS NULL` for a
row with no digest), not `state` alone. `update` goes draft → draft, so a state
guard let two writers holding the same `If-Match` both win. The new bytes are
stored FIRST, as a new file nobody else is aiming at; the loser's file is
forgotten, and the draft's previous file is forgotten once neither the item nor
any version names it (a fresh fork's file is the published version's, and
stays). The swap, the item mirror (when the version IS the
item's bytes) and that orphan check are one transaction
(`swapVersionContent`).

**And the ledger says so.** The bytes an organization is charged for are the
file service's count (`files.usage`, `lib/storage/repository.ts`), which counts
every file it holds: the live bytes, every superseded version and every draft.
A draft forked from the published version names that version's file until its
content is replaced, and two rows over one file are one charge. The number of
documents per shelf beside those bytes comes from
`organization_documents_by_scope()` (migration `0311`), a definer function that
returns totals and no rows, so a colleague's personal shelf is counted and never
read (ADR-0193).

**What each admission charges.** A re-upload (`replaceDocumentWithinQuota`)
charges the FULL new size against the whole organization's usage: the replaced
bytes stay as the superseded version, so nothing is freed. It used to exclude
the replaced row from the sum, which counted the old bytes nowhere during the
admission. When the row is gone — deleted after the upload probed the name —
the update matches nothing and the function throws `ReplacedDocumentGoneError`
instead of reporting success, so nothing is charged and the admission discards
the upload's object; the project and Archiv uploads then retry as a first
upload (ADR-0054 correction 16). A draft's content write (`swapVersionContent`) is admitted under the
same per-organization lock, by reading the usage before the swap and again
after it in the same transaction and rolling back when the after-state crosses
the quota — so a fresh fork's first write is charged in full (the published
object stays), a draft rewriting its own object is charged the difference, and
a shrinking write is always admitted. It used to be an unlocked
`incoming − fileSize`, which for a fork was ≈ 0.

**Whose hand submitted (migration `0085`):** `submitted_by_actor` (`human` |
`agent`, default `human`) is written from `TransitionInput.actingHuman` at the
submit transition. `submitted_by` stays whose AUTHORITY the submission carried —
permissions, the audit actor and the inbox all read it. The distinction has one
reader: the not-the-submitter guard on `approve`. „Der Einreichende darf nicht
freigeben" is about a person asserting their own work, and a report the agent filed
in the commissioning human's session is not their own work — reading
`submitted_by` alone refused the one person who had asked for the report the
right to release it.

**Where a version came from (migration `0084`):** `origin_conversation_id` is
the chat conversation a version was filed from, written at the internal filing
route out of the VERIFIED request-context envelope and never off a request body
(ADR-0054 §4), so it is a fact this tier asserted. NULL for a human upload, a
scheduled deep-research report, and every version forked from the Files pane.
`text` with no foreign key: the honest
constraint would be the composite `(conversation_id, organization_id)`, which is
worth its cost on a row that decides access and not on one that decides prose.

It is PROVENANCE, never authorization — nothing reads it to decide who may act —
and it decides exactly two things, both of them what happens after a reviewer
presses „Änderungen anfordern":

- with an origin, the next turn of THAT conversation is told, verbatim, as a
  `REVIEW_DECISIONS v1` block on the memory channel
  (`lib/documents/review-decisions.ts`);
- without one, there is nobody typing, so the lifecycle's `openRevisionTask`
  effect opens a `revision` task instead (ADR-0051).

`idx_document_versions_origin_conversation (origin_conversation_id, reviewed_at DESC)`
is partial on `origin_conversation_id IS NOT NULL` and lives only in the
migration, like the two unique indexes above.

**RLS:** tenant table, secured the way `task_runs` is, widened by a NULL arm for the
two shelves with no project. Listed in `rls-coverage.spec.ts`
`BOUNDARY_MIGRATIONS`. Migration `0084` adds a column and does NOT move the
boundary, so it is deliberately not in that list.

---

## document_version_reviews (migration 0136, ADR-0104)

One review round on one version. A submit opens a round (`outcome = 'requested'`);
an approval, a request for changes or a rejection decides it. Written in the
transaction that swaps the version's `state` (`compareAndSwapVersionState`,
`lib/documents/version-repository/state-swap.ts`), so a round and the state it describes
cannot disagree.

| Column | Type | Constraints | Notes |
|---|---|---|---|
| `id` | `uuid` | PK | |
| `organization_id` | `text` | NOT NULL | RLS: `organization_id = current_org()` |
| `document_id`, `version_id` | `uuid` | NOT NULL, FK `(version_id, document_id)` → `document_versions (id, document_id)` ON DELETE CASCADE | |
| `requested_by`, `requested_by_actor` | `text` | NOT NULL; actor `human` \| `agent` | Who sent it, and whose hand |
| `requested_at` | `timestamptz` | NOT NULL | |
| `reviewer_user_ids` | `text[]` | NOT NULL, DEFAULT `'{}'` | Whom the round was sent to; empty means the project's editors |
| `outcome` | `text` | `requested` \| `approved` \| `changes_requested` \| `rejected` \| `withdrawn` | At most one `requested` per version (partial unique index) |
| `decided_content_hash` | `text` | | The bytes a `changes_requested` decision was about (migration `0336`): the draft shows „Änderungen angefordert“ while its hash still equals it |
| `requested_in_conversation_id` | `text` | | The chat the agent opened the round in; the agent may withdraw only a round it opened there |
| `decided_by`, `decided_at` | | Both NULL exactly while `requested` | |
| `comment` | `text` | NOT NULL for `changes_requested` and `rejected` | |

**Every reader keys review on it** since ADR-0222: an open round is what makes a
draft `in_review`. Migration `0336` wrote the rounds the first backfill skipped. That backfill
recovered the latest round of every version that was ever submitted; a person's
upload, which was never submitted, has no round, because its approval was the
synthetic one ADR-0104 stops recording.


## jobs, job_runs, tasks (dropped by migration 0226)

The model before migration 0086: `jobs` and `job_runs` (0041, renamed by 0043)
were a prompt on a timer and its fires, `tasks` (0075, ADR-0051) the delegated
work. 0086 copied every row into `task_definitions` and `task_runs` (next
section) under the same ids and repointed `conversations.job_id`. Its header
said a migration 0087 would drop the three; 0087 became
`organization_instructions`, and the tables stayed, written and read by
nothing, until `0226_drop_dead_scheduler_schema` dropped them. Production's
running release has no query on any of the three either, so the drop is a
contract migration that breaks no rollback (the pull request carries the
`migration:contract` label, [rollback.md](../deployment/rollback.md)). Its down
recreates the three empty and secured; the rows are not restored, because they live on in the task model. What the columns
were is in migrations 0043 and 0075.

---

## task_definitions / task_runs (migration 0086, ADR-0051)

The collapsed model: the trigger is a property of the WORK, not a different kind
of work. `task_definitions` holds the standing intent (what was asked, by whom,
and what makes it run); `task_runs` holds one attempt — including the attempts
that never reached the agent. A chat handover is a definition with a degenerate
trigger (`once`, no due date), which is what lets chat say „jeden Montag".

- `task_definitions`: `id`, `organization_id`, `project_id`, `kind`, `title`,
  `plan` (jsonb: prompt, pinned skill snapshot, data sources, the requester's
  goal/subject), `requester_user_id` + `requester_email`, `trigger`
  (`manual | once | schedule`), `enabled`, `schedule_cron` +
  `schedule_timezone`, `next_run_at` — *when the due scan should next look at
  this row*, which is the cron's next occurrence on a `schedule`, the `due_at`
  on a pending `once`, and NULL on a `manual` one, on anything paused, and on a
  one-shot that has already fired (0090) — `scheduled_run_id` (0192: the
  Hatchet scheduled run that fires the row at `next_run_at`, NULL when none is
  known), `due_at` (live only on `once`), `budget_usd`, `last_run_at`,
  `created_at`, `updated_at`.
- `task_runs`: `id`, `organization_id`, `project_id`, `definition_id`
  (nullable, `ON DELETE SET NULL` via the composite FK below — history outlives
  the arrangement), the frozen `kind` /
  `title` / `plan` / `requester_*`, `trigger` (`manual | schedule | delegated`)
  + `triggered_by`, `status` (`queued | running | succeeded | failed |
  interrupted | skipped | error` — the merge of the worker lifecycle with the
  submission's), `error`, `skill_snapshot`, `backend_job_id` (the one id the
  worker holds), `conversation_id` — *the thread the work was commissioned in:
  the conversation a person was typing in, or the standing definition's own
  thread; no longer a conversation minted per fire* — `run_message_id`
  (migration `0091`, ADR-0062: the ONE assistant message this run writes its
  ledger and its report into, in that thread; `uuid`, nullable, no foreign key,
  minted deterministically from the run id so a retried submit is a no-op, and
  NULL for every run that predates the migration and for one whose message could
  not be created — a run without one still runs, and its report is written as a
  question-and-answer pair the old way), filing (`filed_document_id`, `filing_status`,
  `filing_detail`) and review (`review`, `review_reason`, `reviewed_by`,
  `reviewed_at`) columns, `created_at`, `started_at`, `finished_at`,
  `updated_at`.
- **CHECKs** keep the two trigger axes from disagreeing
  (`task_definitions_cron_only_when_scheduled`, `task_definitions_due_only_when_once`,
  `task_definitions_trigger_known`) and the run lifecycle honest
  (`task_runs_status_known`, `task_runs_trigger_known`, plus the review/filing
  constraints copied from 0075). **`kind` has NO check, deliberately**: the
  vocabulary lives in one place, `TASK_KINDS` in `lib/tasks/task-vocabulary.ts`,
  rather than in a column and a tuple that can disagree. Six members:
  `chat` is a job's output (`JOB_OUTPUTS`) and describes how a JOB delivers its
  result, and `deep-research` is the kind of the retired deep research, kept so
  its rows read (ADR-0202); `compliance_check`, `submission_check`, `document`
  and `revision` are what a person DELEGATES (`DELEGATABLE_TASK_KINDS`,
  generated from the agent's `TaskKind` in `cards/models.py` by
  `scripts/generate_vocabularies.py`).
- **`plan` is the frozen statement of what was asked** (`TaskPlan`,
  `bff/db/schema/task-model.ts`): `prompt` (as submitted, skill body included),
  `skill` (the snapshot, `{}` for a plain prompt), `dataSources`, and for a
  delegated task `goal`, the requester's own sentence, plus `subject` for a
  `revision`: the `{documentId, versionId, comment}` a reviewer sent back. On
  the plan rather than in three columns, because it is part of what was asked
  and it exists for exactly one kind.
- **Indexes:** `idx_task_definitions_project_created`,
  `idx_task_definitions_organization_id`, and the PARTIAL `idx_task_definitions_due`
  on `(next_run_at) WHERE enabled AND next_run_at IS NOT NULL` — the scan of the
  repair sweep (`schedule-repair`, ADR-0150), which gives an overdue row a
  Hatchet scheduled run; its WHERE clause must keep matching the predicate or
  the scan degrades to a sequential one over every definition. A fired
  one-shot has its `next_run_at` NULLED rather than advanced, which is what
  makes it at-most-once — and `enabled` is deliberately left alone, because it
  is the person's pause switch and a finished task is not a paused one. On runs:
  `idx_task_runs_definition_created`, `idx_task_runs_project_created`,
  `idx_task_runs_organization_id`, and the partial unique
  `uniq_task_runs_backend_job_id`.
- **Two composite FKs** follow the 0032 pattern:
  `task_runs_conversation_id_organization_id_fkey` keeps a run from naming
  another tenant's thread, and
  `task_runs_definition_id_organization_id_project_id_fkey`
  (`(definition_id, organization_id, project_id)` ->
  `task_definitions (id, organization_id, project_id)`, `ON DELETE SET NULL
  ("definition_id")`) additionally keeps it from naming another project's or
  tenant's definition. The latter references
  `task_definitions_id_organization_id_project_id_key` — a UNIQUE on that column
  set, redundant with the primary key and required by the FK, the
  `conversations_id_organization_id_key` arrangement.
- **RLS:** the organization AND the project's organization, so a row cannot
  be planted under another tenant's project. Listed in `rls-coverage.spec.ts`
  `BOUNDARY_MIGRATIONS`.
- **Ids are reused by the backfill:** a job's definition id is the job's id,
  a job-spawned run keeps the `job_runs` id, and a delegated task's definition
  and run both have the task's id, so conversations, filed documents and inbox
  anchors keep their uuids. `conversations.job_id` was repointed to
  `task_definitions` in the same migration.
- **The three old tables are gone** (migration 0226, section above). 0086's
  header promised the drop for 0087, which became something else.
- **`run_message_id` (uuid, nullable, migration `0091`, ADR-0062):** the ONE
  assistant message this run writes into, in the conversation the work was
  commissioned in — its ledger lives in that message's
  `metadata.run_ledger` and its report in its content. Minted deterministically
  from the run id (uuid5 over `NAMESPACE_URL`, `lib/runs/service.ts`
  `runMessageId`), so a retried submit lands on the same row instead of leaving
  two half-written runs in a thread. NULL for every run created before 0091 and
  for a run whose message could not be created; a run without one still runs and
  still files. No foreign key, deliberately: a deleted conversation must not
  cascade away a run's own history, and a dangling id reads as „keine
  Nachricht".
- **`reconcile_checked_at` (timestamptz, nullable, migration `0096`):** when the
  run reconciler (`lib/runs/reconcile.ts`) last asked the job store about this
  still-active run. The claim sets it in the same statement that selects the row
  (`FOR UPDATE SKIP LOCKED` in the subquery), which keeps two BFF replicas off
  one run and asks about a genuinely running run once per stale window rather
  than once per tick. NULL until the first check; the claim then judges the row
  by `started_at`, else `created_at`. Bookkeeping only, nothing renders it.
  Index `idx_task_runs_reconcile_due` on `COALESCE(reconcile_checked_at,
  started_at, created_at)` is **partial**, `WHERE status IN ('queued',
  'running')`, and lives only in the migration (an expression index Drizzle
  cannot express).
  The ledger heal reuses the column for CLOSED runs (migration `0099`): a closed
  run with a `run_message_id` whose `reconcile_checked_at` is NULL or before
  `COALESCE(finished_at, updated_at)` has not been looked at since it ended, and
  `claimClosedRunsToHeal` stamps it as it hands it to `settleRunLedger`, so each
  ending is looked at once. Partial index `idx_task_runs_ledger_heal_due` on
  `COALESCE(finished_at, updated_at)` repeats that predicate.

---

## project_folders

Folders of a **shelf**: a project's Dateien (`scope = 'project'`) or the org-wide Archiv (`scope = 'office_shelf'`) — migration `0102`, [ADR-0078](../adr/0078-folders-are-a-property-of-a-shelf-not-of-a-project.md).

> **The name is a deliberate deferral.** `project_folders` is a misnomer for the Archiv half of its rows. Renaming it touches the Python mirror (`document_metadata.folder_path`, ADR-0049) and ten earlier migrations and turns a column change into a table swap, so it waits for something that forces a table swap anyway. Read it as "shelf folders"; the same note sits beside the table in `schema/project-folders.ts`.

```typescript
// apps/workspace/bff/db/schema/project-folders.ts
export const projectFolders = pgTable('project_folders', {
  id: uuid('id').primaryKey().defaultRandom(),
  projectId: uuid('project_id').references(() => projects.id, { onDelete: 'cascade' }), // NULL for an Archiv folder
  organizationId: text('organization_id').notNull(),
  scope: text('scope').$type<'project' | 'office_shelf'>().notNull().default('project'),
  parentId: uuid('parent_id'),
  name: varchar('name', { length: 255 }).notNull(),
  path: varchar('path', { length: 1024 }).notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
})
```

| Column | Type | Constraints | Notes |
|--------|------|-------------|-------|
| `id` | `uuid` | PK, `defaultRandom()` | |
| `project_id` | `uuid` | nullable, FK → `projects.id` ON DELETE CASCADE | `NULL` exactly for an Archiv folder (`project_folders_scope_owner_check`) |
| `organization_id` | `text` | NOT NULL | The tenant, on the row (migration `0102`, backfilled from `projects.organization_id`). Pinned by the RLS policy and the composite keys below |
| `scope` | `text` | NOT NULL, default `'project'`, CHECK in (`project`, `office_shelf`) | The shelf, in `documents.scope`'s vocabulary minus `session`: a chat attachment is never filed |
| `parent_id` | `uuid` | | `NULL` for a folder at the root of its shelf |
| `name` | `varchar(255)` | NOT NULL | |
| `path` | `varchar(1024)` | NOT NULL | Materialised path, for breadcrumbs and the backend mirror |
| `access_mode` | `text` | NOT NULL, default `'inherit'`, CHECK `inherit`/`custom` | **Migration `0111`, ADR-0088**: `inherit` takes the parent's access (a root folder the project's); `custom` has its own list. **Since `0128` (ADR-0097)** the people on that list are not stored here: the folder is a WorkOS `folder` resource and each of them holds a folder role on it (`folder-reader`, `folder-editor`; `lib/authz/folder-roles.ts`). The rule over a path is one pure function, `effectiveFolderLevel` in `lib/authz/folder-access-rule.ts`: the minimum over the folder and every ancestor with its own list, admins write everywhere, `project:documents:write` caps write. |
| `everyone_reads` | `boolean` | NOT NULL, default `false` | **Migration `0128`, ADR-0097**: on a `custom` folder, every project member reads it and the folder roles decide only who may write (what the reserved `*` entry of `project_folder_grants` was). Ignored while `inherit`. A `custom` folder without it is one not every member may read, and only such a folder gets its own retrieval collection. `setFolderAccess` refuses a list that names nobody and does not have it. |
| `access_changed_by` / `access_changed_at` | `text` / `timestamptz` | set whenever `access_mode = 'custom'` (`project_folders_access_custom_check`) | Who set the list, and when. |
| `deleted_at` / `deleted_by` | `timestamptz` / `text` | project folders only (`project_folders_bin_state_check`, 0115) | **Migration `0111`**: a deleted PROJECT folder keeps its row (an Archiv folder's delete removes it). It keeps its `access_mode`, `everyone_reads` and its WorkOS folder resource so the access rule still answers for content recorded from it (a conversation's source folders, restricted memory); every listing, the tree, placement and every read path skip it, and since `0115` what is filed in it is hidden from everyone. |
| `bin_root_id` | `uuid` | CHECK only with `deleted_at` (`project_folders_bin_state_check`) | **Migration `0115`, the Papierkorb**: the folder a person deleted, on every folder that went to the bin with it (itself included); what a restore puts back together. `NULL` for a living folder and a tombstone older than 0115. |
| `purged_at` | `timestamptz` | CHECK only with `deleted_at` | **Migration `0115`**: the purge has run; the row is a permanent tombstone with its access list, and content derived from it follows the organization's „Inhalte aus gelöschten Ordnern" setting. `deleted_at` set and `purged_at` `NULL` is a folder in the bin. 0115 backfilled every older tombstone as purged (its contents had been moved out). |
| `created_at` / `updated_at` | `timestamptz` | NOT NULL, `defaultNow()` | |

**Indexes and constraints:**
- `idx_project_folders_project_id`, `idx_project_folders_parent_id`
- `project_folders_id_project_id_key` — UNIQUE on (`id`, `project_id`). Redundant on its own (`id` is the PK) and required anyway: a composite FK can only reference a uniquely-constrained column set (migration `0030`).
- `project_folders_bin_idx` — on `project_id`, **PARTIAL** (`WHERE deleted_at IS NOT NULL AND purged_at IS NULL`): the probe for a folder in the bin on document reads, and the Papierkorb listing (migration `0115`)
- `project_folders_deleted_parent_guard` and `documents_deleted_folder_guard` — `BEFORE INSERT OR UPDATE OF parent_id` / `folder_id` triggers (`refuse_write_into_deleted_folder`, migration `0115`): filing a document or a folder into a deleted folder raises SQLSTATE `GFD01` (the BFF answers 404). They take the project's bin lock (`folder_bin_lock_key`) shared; moving a folder to or from the bin takes it exclusive, so the check and the insert cannot be split by a deletion.
- `project_folders_custom_access_idx` — on `project_id`, **PARTIAL** (`WHERE access_mode = 'custom'`): "does this project have any own list" is one probe, the fast path for nearly every project (migration `0111`)
- `project_folders_access_list` — **dropped by `0128`**, with its functions. It was a DEFERRED constraint trigger holding a `custom` folder to 1–20 rows in `project_folder_grants`; the people on a list are in WorkOS now, so it would have refused every new list. "Nobody" is still not a setting: `setFolderAccess` refuses a list that names no person and that everyone does not read.
- `project_folders_id_organization_id_scope_key` — UNIQUE on (`id`, `organization_id`, `scope`), the target of the two shelf keys below (migration `0102`).
- `project_folders_parent_id_project_id_fkey` — a folder's parent lives in the same project. This replaced an RLS policy that referenced `project_folders` from its own predicate, which Postgres answers with "infinite recursion detected in policy" — and because `documents`' policy joined this table, both became unreadable for the runtime role. MATCH SIMPLE skips an Archiv folder (NULL project); the next key covers it.
- `project_folders_parent_id_organization_id_scope_fkey` — a folder's parent is on its own **shelf and tenant** (migration `0102`). Skipped for a root folder (NULL parent).
- `project_folders_scope_check` — `scope IN ('project', 'office_shelf')`; `project_folders_scope_owner_check` — `(scope = 'project') = (project_id IS NOT NULL)`, so the three columns tell one story.
- `uniq_project_folders_parent_name` — UNIQUE on (`organization_id`, `COALESCE(project_id, nil uuid)`, `COALESCE(parent_id, nil uuid)`, `name`) (migration `0063`, widened by `0102` from (`project_id`, `COALESCE(parent_id, …)`, `name`)). **PARTIAL** `WHERE deleted_at IS NULL` since `0111`, so a tombstone does not hold its name. One living folder per name per parent **on a shelf**. The `COALESCE`s are load-bearing: `parent_id` is `NULL` at a root and `project_id` is `NULL` for the whole Archiv, `NULL` never equals `NULL` in a unique index, so a plain index would police nested project folders and leave **root** folders — where a fixed, created-on-first-use destination like `Berichte` lands — and every Archiv folder uncontrolled. The nil UUID cannot collide with a real id (`gen_random_uuid()` is v4). Get-or-create is not a transaction, and before this index two runs finishing at once produced two `Berichte` folders with no way to say which was real. Case- and whitespace-sensitive on purpose: it stops a race between identical writes, it does not police folder naming. An EXPRESSION index, so it lives only in the migration; `documents.spec.ts` pins it. Within one tenant a project id determines the organization, so for every row that predates `0109` the widened index rejects exactly what the old one did.
- **RLS:** `tenant_isolation` on `organization_id = current_org()` (`0102`; `0031` joined `projects`). No table read, so no recursion, and cheaper per row.

**Why a row has to state its tenant (ADR-0078).** Before the Archiv had folders, "same project" implied "same organization". An Archiv folder has no project, so the tenant is a column and `documents` references the folder through it: see `documents_folder_id_organization_id_scope_fkey`.

### project_folder_grants (migration 0111, ADR-0088; dropped by `0273`)

One role's access to a folder with its own list, as ADR-0088 had it. Nothing
in the app read or wrote it after migration `0128`; the conversion script
`migrate-folder-grants-to-workos.ts` turned each role entry into folder roles of
the people who held that role
([the rollout](../deployment/workos-provisioning.md#rolling-out-folder-roles-adr-0097)),
and `0128` itself carried the `*` entries over: one that read became
`project_folders.everyone_reads`, one that wrote turned the folder back to
`inherit`. **Migration `0273` drops the table** (2026-12), with the script, once
every deploy's run had long found nothing (`docs/audit/deploy-resources-2026-12.md`).
Its down recreates the table empty. The columns below are as they stood.

| Column | Type | Constraints | Notes |
|--------|------|-------------|-------|
| `organization_id` | `text` | NOT NULL, FK (`project_id`, `organization_id`) → `projects` ON DELETE CASCADE | RLS: `organization_id = current_org()` |
| `project_id` | `uuid` | NOT NULL | |
| `folder_id` | `uuid` | NOT NULL, PK part, FK (`folder_id`, `project_id`) → `project_folders` ON DELETE CASCADE | A grant cannot point across projects |
| `role_slug` | `text` | NOT NULL, PK part, CHECK `'*'` or a WorkOS slug (`^[^*[:space:]][^[:space:]]{0,99}$`) | `*` was every project member; `0128` carried it into `project_folders.everyone_reads`, and the script skips it |
| `level` | `text` | NOT NULL, CHECK `read`/`write` | |
| `created_at` | `timestamptz` | NOT NULL, `defaultNow()` | |

Index `project_folder_grants_project_idx (project_id)`. Until `0128` it was
written only by `setFolderAccess`, which replaced the list in one transaction.
`0111`'s down drops every list, the tombstones and the columns: open every
folder in the product first. Its constraints are proven in
`scripts/rls-test-db.sh`.

`0128`'s down drops `everyone_reads` and is lossy on purpose: a folder `0128`
turned back to `inherit` stays so (it grants the same), the 1–20 trigger is not
restored, and an older build reads a list made since as one that matches
nobody, so only organization admins read it. The folder roles in WorkOS are
left alone.

> **Applying `0063` to an existing deployment:** nothing ever stopped two sibling folders sharing a name, so the migration first fails loudly with the full list of offenders rather than letting `CREATE UNIQUE INDEX` report one key. It deliberately does not deduplicate — deleting a folder row cascades to `documents.folder_id` and would silently unfile real evidence. Rename or merge through the application, then re-run.

> **Applying and reversing `0102`:** nothing to resolve before applying — every existing row is a project folder, `organization_id` is backfilled from its project, and the widened index rejects exactly what the old one did. The down migration **refuses while any Archiv folder exists** (the old schema has no place for one, and the backend still carries its path); delete them through the application first, which re-files their documents into the parent and mirrors the path rewrite.

---


## folder_cards

Migration `0180`, [ADR-0127](../adr/0127-search-finds-list-orients-read-reads.md). The tier-1 card of a folder: what `list_files` shows beside its name so an agent can tell what the folder holds without opening a document. Written only by the BFF (`PUT /api/internal/folder-cards`, `apps/workspace/app/api/internal/folder-cards/route.ts`; repository `src/lib/folder-cards/repository.ts`, wire contract `src/lib/folder-cards/types.ts`, JSON Schema `tests/fixtures/folder-cards.schema.json`); the Python builder computes the card and sends it. The Qdrant folder point derived from a card is rebuildable.

| Column | Type | Constraints | Notes |
|---|---|---|---|
| `id` | `uuid` | PK, default `gen_random_uuid()` | |
| `organization_id` | `text` | NOT NULL | The tenant; the RLS predicate. |
| `folder_id` | `uuid` | NOT NULL, UNIQUE (`folder_cards_folder_key`) | One card per folder. Keyed by id, so a rename keeps the card. |
| `scope` | `text` | NOT NULL, CHECK `project` or `office_shelf` | Equal to the folder's own, held by the composite key. |
| `collection` | `text` | NOT NULL | The retrieval collection the card was written under, checked on `PUT` against the folder's own (`computeFolderAccess(...).collectionFor`). A hint only: `GET` recomputes every card's collection from the folder tree at read time, so a folder restricted after its card was written is served under its own collection and no longer under the project's (ADR-0088). |
| `abstract` | `text` | CHECK length at most 600 | At most three sentences, in German. `NULL` before the first build. |
| `key_facts` | `jsonb` | NOT NULL default `[]`, CHECK array of at most 8 | `[{statement, documents: [file name], pages?}]`. |
| `input_hash` | `text` | NOT NULL | Hash of what the card was built from; unchanged means nothing is rebuilt. |
| `abstract_hash` | `text` | | Hash of the abstract, so an abstract that comes out the same does not rewrite the folder point. |
| `model` / `prompt_version` | `text` | | What built it. |
| `status` | `text` | NOT NULL default `stale`, CHECK `fresh`, `stale`, `failed` | |
| `generated_at` | `timestamptz` | | Set when a `fresh` card is written; a `stale` or `failed` mark keeps it. |
| `created_at` / `updated_at` | `timestamptz` | NOT NULL default `now()` | |

**Keys.** `folder_cards_folder_fkey`: FK (`folder_id`, `organization_id`, `scope`) → `project_folders (id, organization_id, scope)` `ON DELETE CASCADE`, so a card cannot name another tenant's folder or the wrong shelf and goes when its folder row does (an Archiv folder's delete, a project folder's purge keeps the tombstone and so the card, which `GET` skips). Index `idx_folder_cards_collection (organization_id, collection)` serves `list_files`.

**RLS.** `secure_table('folder_cards', 'organization_id = current_org()')`, as every tenant table. The internal route states the organization it works for and runs every query in that tenant scope.

## push_subscriptions (migration 0147, ADR-0112)

A browser a person turned inbox notifications on for. One row per browser
installation; `endpoint` is the push service's address for it and is **unique
across tenants**, so a device notifies exactly one person in one organization:
the one who registered it last. Registering first removes another person's or
organization's row for the endpoint (`claimEndpoint`, a platform-scope DELETE).

| Column | Type | Notes |
|---|---|---|
| `id` | `uuid` | primary key |
| `organization_id`, `user_id` | `text` | who the device notifies; the organization is the RLS predicate |
| `endpoint` | `text` | https URL, at most 2048, host of DNS labels only (`push_subscriptions_endpoint_host`, the shape WHATWG `URL` and `url.parse` read alike); unique |
| `p256dh`, `auth` | `text` | the subscription's encryption key and secret; with the endpoint, all a sender needs |
| `device_label` | `text` | "Safari auf iPhone", from the user agent |
| `created_at`, `last_success_at` | `timestamptz` | the last time the push service accepted a message |
| `failure_count` | `integer` | consecutive failures; the device is dropped at five. A 404 or 410 drops it at once |

Index `idx_push_subscriptions_person (organization_id, user_id)`. Secured by
`organization_id = current_org()`. A person keeps at most ten devices; the
oldest go first.

## upload_batches (migration 0110, ADR-0086)

One upload gesture, from the browser's first request to the moment everything
it brought in has been read. The browser opens it (`POST /api/upload-batches`),
stamps each upload with its id, and seals it after its last request.
Reconciliation and the scheduler's sweep settle it once no document of a sealed
batch is in flight, which emits `upload.completed` to the uploader. The Outlook
mail import files into batches too, opened and sealed by its job as the person
who started it ([`mail-import.md`](../architecture/mail-import.md#what-the-person-is-told)).

| Column | Type | Constraints | Notes |
|--------|------|-------------|-------|
| `id` | `uuid` | PK | Chosen by the browser, so every file can carry it before the batch is confirmed. A mail import's is derived from the import's id and a generation (`lib/mail-import/upload-batch.ts`) |
| `organization_id` | `text` | NOT NULL | RLS: `organization_id = current_org()` |
| `created_by` | `text` | NOT NULL | The uploader; the summary is theirs only |
| `scope` | `text` | NOT NULL, CHECK `project`/`office_shelf`/`session` | The shelf |
| `project_id` | `uuid` | FK → `projects.id` ON DELETE CASCADE; set exactly when `scope = 'project'` | |
| `conversation_id` | `text` | | The chat, for a session upload |
| `expected_count` | `integer` | NOT NULL, 0–10 000 | Files the browser announced; a job opens with 0 and its seal writes the documents that carry the batch |
| `excluded` | `jsonb` | NOT NULL, array | What the name screening kept on the uploader's machine, as `{term, count}` — **never file names**: those files never reached the server |
| `unchanged_count` / `failed_count` | `integer` | NOT NULL, ≥ 0 | Identical files not sent again; uploads that never arrived |
| `sealed_at` | `timestamptz` | | The uploader's last request is done; a batch no file has come into for 30 min (counted from its newest document, or its opening) is sealed by the sweep |
| `completed_at` | `timestamptz` | CHECK: only after `sealed_at` | Every document is terminal; set once, by a guarded UPDATE, which is what makes the inbox item exactly-once |
| `created_at` | `timestamptz(3)` | NOT NULL, `defaultNow()` | |
| `announces_completion` | `boolean` | NOT NULL, default `true` | **Migration `0195`**. Off: the settle sends no `upload.completed` |
| `reviews_filing` | `boolean` | NOT NULL, default `true` | **Migration `0195`**. Off: neither filing review is queued, the name review at the seal nor the content review at the settle (`lib/filing/trigger.ts`) |
| `starts_intake` | `boolean` | NOT NULL, default `true` | **Migration `0195`**. Off: the batch starts no intake reading (`lib/project-intake/trigger.ts`, ADR-0111) |
| `revision_notice` | `text` | NOT NULL, default `'all'`, CHECK `all`/`marks_only` | **Migration `0195`**. Who hears about a new Fassung a document of this batch makes: `marks_only` reaches only the people on an open mark it leaves behind ([`revisions.md`](../architecture/revisions.md#notifications)) |
| `runs_document_check` | `boolean` | NOT NULL, default `true` | **Migration `0195`**. Read and written by nothing since the document check was deleted (ADR-0218); a contract migration drops it. |

The four live effect columns (migration 0195) say what settling the batch
sets off. Their defaults are a person's upload, and only a server-side caller sets
them (`OpenUploadBatchInput.effects` in `lib/upload-batches/service.ts`): the
route's body has no field for them, so no browser or agent opens a quiet batch.
Each one off suppresses exactly its own effect. The quarantine reviewers' item
does not depend on them.

Indexes: `upload_batches_project_created_idx` (a project's history, newest
first) and the partial `upload_batches_open_idx` (`WHERE completed_at IS NULL`,
the sweep). Repository: `lib/upload-batches/repository.ts`; the completion guard
is proven against Postgres in `upload-batches.integration.spec.ts`.

A batch whose inbox item could not be written is reopened (`completed_at` back
to NULL, guarded on the completion time that call wrote), so the sweep
completes it and tells the uploader again (`reopenCompletedBatches`,
`lib/upload-batches/settle.ts`). `onDocumentsSettled`, the hook reconciliation
calls, never throws into its caller; `settleUploadBatches` itself rethrows
after the reopen. The intake reading (ADR-0111) and the filing-review queue
start after the uploader was told and cannot undo the completion. The
quarantine reviewers' inbox item is the exception: the read that moved the row
sends it once and a failed write is not retried.

---

## Project mail (migration 0196, ADR-0137)

`apps/workspace/migrations/0196_inbound_mail.sql` (schema files
`inbound-mail.ts`, `mail-thread.ts`): mail sent to a project waits until a
person files it, a conversation is one document, its originals are evidence,
and a person may follow it. The migration's header says why each rule exists;
`scripts/rls-test-db.sh` (section "Migration 0196") proves each refusal with a
violating statement. The flow: [`inbound-mail.md`](../architecture/inbound-mail.md).

Nine tables, one job each:

| Table | Holds |
|---|---|
| `inbound_mail_addresses` | a project's address, and every address it had (rotation history) |
| `inbound_mails` | one delivery: who sent it, how far it got, where it is staged |
| `inbound_mail_parts` | what a person can file: the mail's text or one attachment |
| `inbound_mail_decisions` | append-only: every act of a person on a part |
| `mail_threads` | one conversation = one document of the project (the E-Mail-Verlauf) |
| `mail_thread_entries` | one filed message: the renderer's only input, and its original |
| `mail_thread_entry_attachments` | what came with a filed message, and which Fassung of which document it became (D36) |
| `mail_thread_message_ids` | the Message-IDs a thread received or was referred to by |
| `mail_thread_follows` | a person's standing decision to append a thread's later replies |

**Rules every table keeps.**

- **Tenancy is structural.** Every table carries `organization_id`, is secured
  by `grid_secure_table(…, 'organization_id = grid_current_org()')`, and every
  reference carries the organization or the project inside its key (the
  `document_roles` pattern): a row cannot point at another tenant's project,
  mail, part, decision, thread, entry or follow. All cascade from `projects`.
  Listed in `rls-coverage.spec.ts` `BOUNDARY_MIGRATIONS`.
- **Ending is a state, never a tenant's DELETE.** `REVOKE DELETE … FROM
  app_rw` on eight tables (all but `mail_thread_message_ids`, which a
  detach rewrites), after `grid_secure_table` so a re-run revokes again. Only
  the retention sweeps and the project purge, as the platform role, delete.
  FK cascades run with the owner's rights, so a purge still cascades.
- **People are WorkOS user ids**: every person column has a CHECK
  `~ '^user_[0-9A-Z]{26}$'`, so no `system:*` actor ever decides, files,
  creates a thread or follows.
- **Every file is a row's own** (migration `0309`): the raw message, the
  read, each staged attachment and a filed message's original are files of
  the file service (`apps/files`) in the project's home (`project.<id>`),
  each under a new UUID named on its row (`raw_file_id`, `read_file_id`,
  `inbound_mail_parts.file_id`, `mail_thread_entries.original_file_id`).
  Erasure is by these ids. The key and bucket columns of before the switch
  (`staging_bucket`, `raw_storage_key`, `read_storage_key`, `storage_key`,
  `original_bucket`, `original_storage_key`) stay, nullable and no longer
  written, until the switch's copy job has stored their objects in the
  service.
- **The copy job.** The deploy's `after-switch` backfill
  `files-adopt-stored-objects` (`scripts/files_adopt_stored_objects.py`) asks
  `POST /api/internal/maintenance/adopt-stored-objects` (`bff/files/adopt-stored.ts`)
  until a round moves nothing. Each round takes up to 100 rows of every
  column pair that still holds a key and no file id (documents, versions,
  annotation photos and their small copies, views, feedback images, a mail's
  raw and read, staged attachments, filed originals, archive imports, a model's
  index), asks the file service to move the object at that bucket and key under
  the file id `uuidv5(org, bucket, key)` (`PUT /v1/files/{id}?adopt=&adopt_bucket=`:
  stored, then deleted at the old key), names it on the row and clears the key.
  Two rows on one object get one file. A row whose object is gone loses its key
  and the bytes' facts its CHECKs tie to them, and keeps `file_id` NULL; a
  document among them fails `bytes_missing` (`markDocumentWithoutFile`, which
  announces it) just before its key is cleared, unless it is quarantined (migration 0312 does the same for the rows an earlier run left); a row whose CHECKs refuse bytes
  (a mail or part that ended since migration 0309) has the moved file forgotten
  and loses its key. The documents it named are declared to the file service at
  once and read again in bulk, read ones too, since the service holds no pages
  of a reading from before it (`READ_BY_THE_SERVICE`). When the office's
  allowance is spent, a document that was read keeps its reading and only an
  unread one fails `allowance_spent`. The same run moves each base-corpus PDF (`base-corpus/<name>` in the
  shared bucket) under its `file_id_of`. `--check` fails while a key is left. Without `--apply` it changes nothing and logs, per store, how many rows hold a key and how many of their objects are gone (`GET …?store=&after=`, which asks the file service `GET /v1/adoptable` for each).
- **Legal hold.** `BEFORE DELETE` triggers on `inbound_mails`,
  `mail_thread_entries` and `mail_thread_entry_attachments`
  (`grid_refuse_held_project_row_delete`) refuse with SQLSTATE `GLH01` when
  `legal_hold_blocks('project', project_id, organization_id)`, which is
  true for a hold on the project **or on anything in it** (a document, a
  folder, a conversation, a user; migration 0115). The sweeps filter holds in
  their WHERE; the triggers are the backstop.

### inbound_mail_addresses

| Column | Type | Constraints | Notes |
|---|---|---|---|
| `id` | `uuid` | PK | |
| `organization_id`, `project_id` | | FK `(project_id, organization_id)` → `projects` CASCADE | |
| `token` | `text` | NOT NULL, `^[a-z2-7]{12}$`, unique across all rows, revoked included (`uniq_inbound_mail_addresses_token`) | 60 bits of lowercase base32; only the token resolves, and a token is never minted twice |
| `slug` | `text` | NOT NULL, default `''`, `^[a-z0-9-]{0,30}$` | Frozen at mint time; no dots (the parser takes what follows the last dot as the token) |
| `created_by`, `created_at` | | NOT NULL | |
| `revoked_at`, `revoked_by`, `revoked_reason` | | all three set together (`…_revocation_attributed`); reason `rotated`/`switched_off` | |
| `cap_notice` | `text` | `nearly_full`/`full` (`inbound_mail_addresses_cap_notice_known`) | What the managers were last told about the staged-bytes caps (sweep 14) |
| `cap_noticed_at` | `timestamptz` | set exactly with `cap_notice` (`inbound_mail_addresses_cap_noticed_at`) | |
| `forwarded_from` | `text[]` | NOT NULL, default `{}`; at most 10, lowercase, none empty (`inbound_mail_addresses_forwarded_from_shape`, migration 0250) | The office's existing project addresses that forward here by a rule: a signed To or Cc naming one counts as addressed to the project. A rotation carries it to the new address |

One active address per project (`uniq_inbound_mail_addresses_active_project`,
partial on `revoked_at IS NULL`); two lazy mints race into a 23505 the service
answers by reading the winner. Index `(project_id, created_at)`.

### inbound_mails

| Column | Type | Constraints | Notes |
|---|---|---|---|
| `id`, `organization_id`, `project_id` | | FK to `projects` CASCADE | |
| `address_id` | `uuid` | NOT NULL, FK `(address_id, project_id, organization_id)` → `inbound_mail_addresses`, **NO ACTION** | An address is revoked, never deleted, while a mail names it; the purge removes both in one statement |
| `status` | `text` | `receiving`/`received`/`waiting`/`settled`/`dropped` | |
| `delivery_key` | `text` | 64 hex; required from `received` on; unique per address (`uniq_inbound_mails_address_delivery`) | A hash of the authored headers, the DKIM signature values and the body (`deliveryKey`, `mime.ts`), so a relay's prepended lines do not make a redelivery new and a stripped signature never shadows the signed copy; an unreadable header block hashes its own mail id, never a duplicate |
| `envelope_from` | `text` | ≤ 320 | The SMTP MAIL FROM; `''` is a bounce's null sender |
| `raw_size_bytes` | `bigint` | 0..27262976; required from `received` on | |
| `raw_file_id`, `read_file_id` | `uuid` | the raw file required while `received` (`inbound_mails_raw_while_received`, which a key of before the switch also satisfies); both NULL once `settled` or `dropped` unless an erasure is deferred or the original's move is pending | The file of the file service holding the raw message, and the one holding its read. Recorded before the first byte is sent |
| `staging_bucket`, `raw_storage_key`, `read_storage_key` | `text` | nullable since `0309` | Where a mail of before the switch is staged; no longer written |
| `raw_scan_status` | `text` | `pending`/`clean`/`infected`/`failed`, default `pending` | The whole raw message, scanned before the mail is shown |
| `raw_scan_engine`, `raw_scan_signature`, `raw_scanned_at`, `raw_scan_attempts` | | the signature only when `infected`; `raw_scanned_at` set exactly when not `pending`; attempts 0..100 | |
| `message_id`, `in_reply_to text[]` (≤ 5), `reference_ids text[]` (≤ 50), `thread_index_guid`, `base_subject` (≤ 500) | | `inbound_mails_identifiers_bounded` | Thread identity, normalized; kept after the mail settles |
| `thread_match` | `jsonb` | array, ≤ 50 | `[{ threadId, strength, headers }]`, ids and strengths only. Candidates are computed for the viewer at read time, never stored |
| `sender_address`, `sender_name`, `subject` | `text` | lengths; `sender_address` required while `waiting` | Gone once the mail settles |
| `participants` | `jsonb` | array ≤ 200 | From, Reply-To, To, Cc, the project addresses taken out |
| `participant_domains` | `text[]` | ≤ 50 | |
| `recipient_count` | `integer` | 0..1000 | To and Cc recipients, the project addresses not counted; more than the To/Cc `participants` kept means the 200 cap cut some, and a follow refuses the mail (condition 5, `recipients_unchecked`) |
| `sender_trust` | `text` | `member_verified`/`member_unverified`/`external_verified`/`external_unverified`; required when `waiting` or `settled` | A label and a condition on defaults, never a gate |
| `sender_user_id` | `text` | set exactly when the trust is `member_*` (`inbound_mails_member_has_user`); person-shaped | Read only under the notice rules |
| `sender_class` | `text` | migration 0197: `verified_writer`/`unverified_writer`/`office_member`/`external`; set exactly with the trust (`inbound_mails_sender_class_with_trust`); `external` exactly for `external_*` (`…_sender_class_member`); `verified_writer` only with `member_verified`, `dkim_pass`, a member, no `stale_date`/`date_out_of_range`/`message_id_reused`/`already_filed` (`relaxed_alignment` too until 0250), never `not_addressed_to_project` (a Bcc copy included), not automatic (`inbound_mails_verified_writer_evidence`) | Who the sender is to the project, judged by the hold with the member's write right. Frozen: see below |
| `sender_reason` | `text` | 20 known codes; set exactly with the trust; `dkim_pass` exactly when `*_verified` (`inbound_mails_reason_with_trust`) | |
| `signer_domain` | `text` | ≤ 253 | |
| `signed_headers` | `text[]` | ≤ 64, lowercase header names | mailauth's `signingHeaders.keys` of the aligned passing signature |
| `sender_flags` | `text[]` | `<@` `not_addressed_to_project`, `bcc_own`, `stale_date`, `date_out_of_range`, `message_id_reused`, `already_filed`, `claims_member_name`, `relaxed_alignment` (0197), `sender_unchecked` (0199) | `bcc_own` only with `not_addressed_to_project` on `member_verified` (`inbound_mails_bcc_own_paired`); `claims_member_name` only on `external_*` (`inbound_mails_member_name_claim_external`); `relaxed_alignment` only on `*_verified` (`inbound_mails_relaxed_alignment_verified`); `sender_unchecked` (WorkOS did not answer for the receive job's whole fault budget, or the sender was never judged) never on a `verified_writer` (`inbound_mails_sender_unchecked_not_direct`) and never with less than 30 days (`inbound_mails_sender_unchecked_full_window`) |
| `authentication_results` | `text` | ≤ 4096, never containing `spf=` (`inbound_mails_authentication_results_shape`) | Our RFC 8601 line from DKIM and DMARC only |
| `automatic` | `boolean` | NOT NULL, default false | List, bulk or auto-generated mail: held, announced collapsed, no model spend |
| `dropped_reason` | `text` | `auto_reply`/`delivery_report`/`self_loop`; set exactly when `dropped` | A forward is never dropped for its original (0198, below) |
| `sent_at`, `sent_at_header` | `timestamptz` | | The clamped Date and the sender's claim |
| `received_at` | `timestamptz` | NOT NULL | |
| `expires_at` | `timestamptz` | NOT NULL, after `received_at` | 30 days at receipt; the hold sets 14 for an `external` mail (`INBOUND_MAIL_EXTERNAL_WAIT_DAYS`) unless it is `sender_unchecked`; a restore may move it later |
| `settled_at` | `timestamptz` | set exactly when `settled` | |
| `notified_at`, `expiring_notified_at` | `timestamptz` | | Told once |
| `not_staged` | `jsonb` | array ≤ 100 | `[{ filename, reason }]` while waiting |
| `ignored` | `jsonb` | object | Counts by reason after settling |
| `erasure_deferred_at` | `timestamptz` | | A hold stopped the erasure; sweep 10 retries after release |
| `original_move_pending_at` | `timestamptz` | | The raw message is moving to a filed entry's original; sweep 13 finishes a stopped move |
| `reader_fault_at` | `timestamptz` | only on `waiting` or `settled` (`inbound_mails_reader_fault_held`) | Migration 0199. The Python reader did not answer for the receive job's whole fault budget: the text waits `unreadable` and sweep 15 reads it again from this time on while the mail waits; NULL once read. A text the reader answered for (a refusal, a timeout inside it) never carries it |
| `receive_progress` | `jsonb` | only on `received` (`inbound_mails_receive_progress_received`) | Migration 0199. What a receive run learned before a dependency fault gave its claim back, for the next run of the same mail: the sender's authentication (unless transient) and each attachment's scan by SHA-256 (a `failed` one is scanned again). Cleared by the hold and the drop (`receive-progress.ts`) |
| `original_author_address` (≤ 320), `original_author_name` (≤ 300), `original_subject` (≤ 998) | `text` | `inbound_mails_original_lengths`; NULL once the mail ends (trigger `inbound_mails_scrub_original`, CHECK `inbound_mails_original_scrubbed`) | Migration 0198. Who wrote the original a forward carried (`original-message.ts`, read by `receive-original.ts`): attribution, never verified; the `sender_*` columns stay the forwarder's |
| `original_sent_at` | `timestamptz` | | When the original was written, as the forward said; never after the forward arrived |
| `original_message_id` | `text` | 1..998; only with source `attachment` (`inbound_mails_original_message_id_attached`); never unique | Kept after the mail ends. What the attached `.eml` says, the sender's word: it drops and merges no delivery, and filing reads it against `mail_thread_entries.author_message_id` (below) |
| `original_source` | `text` | `attachment`/`inline` (`inbound_mails_original_source_known`); required with any original column (`inbound_mails_original_with_source`) | An inline block has no Message-ID |
| `created_at`, `updated_at` | | | |

The scrub is a CHECK (`inbound_mails_ended_is_scrubbed`): a `settled` or
`dropped` mail holds no sender, name, subject, base subject, envelope sender,
participants or `not_staged`, and no staged key unless `erasure_deferred_at`
(or, for the raw key only, `original_move_pending_at`). A mail is never
`waiting` before its raw message was scanned (`inbound_mails_waiting_is_scanned`).
The original's author, name and subject (0198) are cleared by a `BEFORE INSERT
OR UPDATE` trigger as the row ends, since the ending paths predate them, and
`inbound_mails_original_scrubbed` holds it.

**Why an original's Message-ID is not unique.** It is read out of the `.eml`
a delivery carries, written by whoever sent the delivery, before anyone checked
who that is. Unique per project (as 0198 first had it), it let an outsider
suppress mail: a junk mail attaching a fake `.eml` with the Message-ID of a
mail they had sent the architect made the architect's real forward of it a
silent drop, and once the junk was filed, every later forward for the
Verlauf's life. It also dropped a colleague's mail that attached a known
original for context, with its own text and new attachments. So every forward
is held. The id counts once, at filing (`lib/mail-thread/append.ts`): when
another mail's entry in the project already holds the original
(`author_message_id`), the forward is filed as its forwarder's own message, not
as a second section under the original's author.

Trigger `inbound_mails_sender_verdict_guard` (0197): the verdict (`sender_class`,
`sender_trust`, `sender_user_id`, `sender_reason`, `sender_flags`,
`signer_domain`, `signed_headers`, `automatic`, `received_at`) changes only in
the `received → waiting` transition (`inbound_mails_sender_verdict_frozen`); a
mail never goes back to `receiving` or `received`, and no INSERT is a
`verified_writer`'s (`…_sender_verdict_held_once`). One place writes the
evidence of a direct filing: the hold's compare-and-set.

Indexes: `inbound_mails_waiting_idx` (org, project, received_at; waiting),
`_expiry_idx`, `_receiving_idx` (updated_at; receiving or received),
`_settled_idx`, `_dropped_idx`, `_message_id_idx` (project, message_id),
`_erasure_deferred_idx`, `_original_move_idx`, `_original_message_id_idx`
(project, original_message_id; set), `_reader_fault_idx` (reader_fault_at; set,
`waiting`; 0199).

### inbound_mail_parts

| Column | Type | Constraints | Notes |
|---|---|---|---|
| `id`, `organization_id`, `project_id` | | | |
| `mail_id` | `uuid` | FK `(mail_id, project_id, organization_id)` → `inbound_mails` CASCADE | |
| `position` | `integer` | ≥ 0, unique per mail | |
| `kind` | `text` | `message`/`attachment` | |
| `filename` | `text` | 1..500 or NULL; only while the bytes are there (`inbound_mail_parts_name_with_bytes`); never on the message | |
| `content_type`, `size_bytes` (0..27262976), `sha256` (64 hex) | | NOT NULL | The message's `sha256` is its own text's, for `already_filed` |
| `file_id` | `uuid` | none on the message; required on an attachment while `waiting`/`filing` (`…_bytes_while_open`, which a key of before the switch also satisfies); NULL once `filed` unless erasure is deferred | The staged attachment, a file of the file service |
| `storage_key` | `text` | nullable | Where an attachment of before the switch is staged; no longer written |
| `state` | `text` | `waiting`/`filing`/`filed`/`dismissed`/`expired` | |
| `scan_status` | `text` | `pending`/`clean`/`infected`/`failed`/`not_applicable`; `not_applicable` exactly for the message (`…_scan_applies`) | The text is covered by the raw message's scan |
| `scan_engine`, `scan_signature`, `scanned_at`, `scan_attempts` | | signature only when infected; `scanned_at` exactly when scanned; attempts 0..100 | |
| `risk_flags` | `text[]` | `<@` `macro`, `type_mismatch`, `encrypted`, `name_stop`, `duplicate_of`, `forwarded_inner`, `unreadable`, `unverified_thread`, `type_not_accepted` | |
| `name_stop_terms` | `text[]` | ≤ 20, only with `name_stop` | |
| `content_findings` | `text[]` | ≤ 32, only on the message | The kinds `findSpans` found after the signature was removed |
| `duplicate_of_document_id`, `revision_candidate_document_id` | `uuid` | no FK; the duplicate only with `duplicate_of` | Ids only: what a viewer may see of them is decided at read time |
| `decision_id` | `uuid` | set exactly when `filing`/`filed` (`inbound_mail_parts_decision_iff_filing`); FK `(decision_id, id)` → `inbound_mail_decisions (id, part_id)` CASCADE | The `file` decision of THIS part; a trigger requires `action = 'file'` |
| `claim_expires_at` | `timestamptz` | set exactly when `filing` | Sweep 5 |
| `last_failure` | `text` | 13 known codes, only on `waiting` | Why the last filing made no document |
| `document_id` | `uuid` | FK `(document_id, project_id)` → `documents`, `ON DELETE SET NULL (document_id)`; only when `filed` | |
| `document_version_id` | `uuid` | FK `(document_version_id, document_id)` → `document_versions`, `SET NULL (document_version_id)`; only when `filed` | The guard nulls it with the document (below) |
| `mail_thread_entry_id` | `uuid` | FK to `mail_thread_entries`, `SET NULL`; only on a filed message | |
| `filed_at` | `timestamptz` | exactly when `filed` | |
| `ended_at` | `timestamptz` | exactly when `dismissed`/`expired` | Restorable for seven days from here |
| `erasure_deferred_at` | `timestamptz` | | |
| `suggestion`, `suggestion_trace_id` | `jsonb`, `text` | an object, only while the bytes are there (the text's until filed) | The agent's suggestion; written without touching `updated_at`, which is part of `ifMatch` |
| `created_at`, `updated_at` | | | |

Nothing reaches a project unless its scan said clean
(`inbound_mail_parts_filed_is_clean`: `filing`/`filed` only with `clean` or
`not_applicable`).

Triggers:
- `inbound_mail_parts_decision_guard` (`BEFORE INSERT OR UPDATE OF decision_id`):
  the named decision must be a `file` (`inbound_mail_parts_decision_files`);
  a part flagged since a `sender` decision, or an attachment flagged since a
  `follow` decision (0252), is not claimed on it
  (`inbound_mail_parts_sender_files_clean`, `…_follow_files_clean`).
- `inbound_mail_parts_document_guard` (`BEFORE UPDATE OF document_id`): when
  the document goes, `document_version_id` goes too. Deleting the document
  nulls `document_id` first, after which the composite key to the Fassung is
  MATCH SIMPLE-unchecked and its own SET NULL never fires; without the guard
  the part kept a dangling version id.

Indexes: `inbound_mail_parts_document_idx`, `_claim_idx` (filing),
`_ended_bytes_idx` (dismissed/expired with bytes), `_scan_failed_idx`.

### inbound_mail_decisions

Append-only. The filing job reads what to do from here, the audit trail is
sent from here.

| Column | Type | Constraints | Notes |
|---|---|---|---|
| `id`, `organization_id`, `project_id`, `mail_id` | | | |
| `part_id` | `uuid` | FK `(part_id, mail_id, project_id, organization_id)` → `inbound_mail_parts` CASCADE; unique `(id, part_id)` | |
| `action` | `text` | `file`/`dismiss`/`restore` | |
| `decided_by` | `text` | NOT NULL, person-shaped (`inbound_mail_decisions_decider_is_person`) | Always a person |
| `via` | `text` | `app`/`agent`/`agent_proposal`/`follow`/`sender`, default `app` | `sender` (0197): a verified writer's own mail, filed as them without a click |
| `proposal_id` | `uuid` | exactly with `agent_proposal` | |
| `follow_id` | `uuid` | exactly with `follow`; FK `(follow_id, mail_thread_id, decided_by, organization_id)` → `mail_thread_follows (id, thread_id, user_id, organization_id)` CASCADE | The decider is the follower |
| `decided_at` | `timestamptz` | | |
| `folder_id`, `folder_path` (≤ 1000), `file_name` (1..255), `target_document_id` | | no FKs; `folder_path` required for every `file` except an append (`''` is the root) | The decision carries what was decided even if the folder or document goes |
| `document_type` | `text` | 1..64, no control characters | Membership in the Dokumentart vocabulary is the code's |
| `thread_action` | `text` | `append`/`create`; `append` exactly with `mail_thread_id`, `create` with `file_name` | Only for a filed message (trigger) |
| `mail_thread_id` | `uuid` | | |
| `message_text` | `text` | `masked`/`full`, exactly with `thread_action` | |
| `screening_release`, `acknowledged_sender`, `acknowledged_risk` | `boolean` | NOT NULL, default false; only on `file` | Read by the filing job from here and nowhere else |
| `audited_at` | `timestamptz` | | NULL while owed to the trail |

CHECKs: `inbound_mail_decisions_agent_cards_file_clean` (an agent's card carries
no release and no acknowledgement); `…_follow_files_clean` (0252, before it
`…_follow_appends_text_only`: a follow is a `file` with no release or
acknowledgement, never a new thread, and an attachment it files goes into a
folder by id, the root `''` or a Fassung of a document, never a folder to be
made); `…_destination_when_filing`,
`…_target_only_when_filing`, `…_thread_named`, `…_message_text`, `…_lengths`;
`…_sender_files_clean` (0197: a `sender` decision files, and acknowledges or
releases nothing).

Trigger `inbound_mail_decisions_guard`:
- INSERT: a thread is chosen for a filed text and only for it
  (`…_thread_for_text`). From 0252 (before it a follow filed a text, never an
  attachment, `…_follow_files_text`): a follow files an attachment only of a
  mail whose text the same follow appended in the same name, the raw message
  and the part scanned `clean`, the part without risk flags or content
  findings (`…_follow_attachment_clean`; the attachment's decision names no
  thread, so the follower key binds it only through its text's decision). From 0197: `via = 'sender'` only
  on a `verified_writer` mail, decided by its `sender_user_id`, its raw message
  `clean`, the part without risk flags or content findings
  (`…_sender_files_own_verified_mail`); a `file` on an `unverified_writer` mail
  only with `acknowledged_sender`, and a `file` or `restore` on one whose
  `sender_reason` is `dkim_fail`, `dkim_policy`, `dkim_weak_algorithm` or
  `dkim_short_key` (or NULL) only by its `sender_user_id`
  (`…_claimed_sender_releases`; from 0250, before it every one was its
  member's alone); 0197's refusal of a `restore` of an `expired` part of an
  `external` mail (`…_external_expiry_final`) is gone since 0255. The part and
  the mail are read by their full composite keys, under the caller's row-level
  security; SECURITY INVOKER.
- UPDATE: nothing changes but `audited_at`, once, NULL to a time (`…_immutable`).
- DELETE: refused while `audited_at IS NULL` and the project row exists
  (`…_audited_before_delete`, RT-S8): sweeps wait for the trail, a purge (which
  deletes the project first) goes through.

Indexes: `(part_id, decided_at)`, `(mail_id)`, `(follow_id, decided_at)` where a
follow, `inbound_mail_decisions_project_follow_idx` `(project_id, decided_at)
WHERE via = 'follow'` (the project's daily follow cap), and the due index
`(decided_at) WHERE audited_at IS NULL` (sweep 11).

### mail_threads

| Column | Type | Constraints | Notes |
|---|---|---|---|
| `id`, `organization_id`, `project_id` | | FK to `projects` CASCADE | |
| `document_id` | `uuid` | FK `(document_id, project_id)` → `documents`, `SET NULL (document_id)`; unique when set | The E-Mail-Verlauf. NULL while its first Fassung is written, and again once deleted (sweep 9 then deletes the thread) |
| `base_subject` | `text` | NOT NULL, ≤ 500 | RFC 5256 base subject, lowercased: never show it as a name |
| `thread_index_guid` | `uuid` | | Outlook's conversation GUID |
| `participant_domains` | `text[]` | ≤ 200 | Every domain that took part, ours excluded (follow condition 5) |
| `continues_thread_id` | `uuid` | self-FK, `SET NULL`, not itself | Reserved for „Als Fortsetzung ablegen“; not written yet |
| `entry_count` | `integer` | 0..200 | |
| `rendered_bytes` | `integer` | 0..2097152 | |
| `last_entry_at` | `timestamptz` | | |
| `render_pending_at` | `timestamptz` | | An archive slice wrote entries not rendered yet; `coalesce(render_pending_at, now())` per entry, NULL on its render or when given up |
| `render_lease_holder`, `render_lease_until` | `uuid`, `timestamptz` | together (`mail_threads_render_lease_together`) | Who writes the next Fassung now (the superset invariant needs one writer at a time) |
| `locale` | `text` | NOT NULL, `de`/`en` | The rendition's language for the thread's life |
| `created_by` | `text` | person-shaped | |
| `created_at` | | | |

Indexes: `uniq_mail_threads_document`, `mail_threads_thread_index_idx`,
`mail_threads_base_subject_idx` (project, base_subject),
`mail_threads_without_document_idx` (created_at where no document: sweep 9),
`mail_threads_render_pending_idx`.

### mail_thread_entries

| Column | Type | Constraints | Notes |
|---|---|---|---|
| `id`, `organization_id`, `project_id` | | | |
| `thread_id` | `uuid` | FK to `mail_threads` CASCADE; unique `(id, thread_id)` | |
| `source` | `text` | `inbound`/`archive` | |
| `inbound_mail_id` / `mail_import_id` | `uuid` | exactly one by source (`…_provenance`); no FK | Provenance only: the entry outlives both rows |
| `message_id` | `text` | 1..998 | Dedupe index, not unique (a forger can take a genuine id first) |
| `sent_at`, `received_at` | `timestamptz` | NOT NULL | `sent_at` clamped |
| `heading` | `text` | 1..500, unique per thread | Never changes, so citations hold |
| `in_reply_to_entry_id` | `uuid` | self-FK, `SET NULL` | |
| `sender_address`, `sender_name`, `sender_domain`, `signer_domain` | `text` | lengths | |
| `sender_trust` | `text` | the four inbound labels or `not_checked`; `not_checked` exactly for `archive` | |
| `authentication_results` | `text` | ≤ 4096, no `spf=` | |
| `author_address` (≤ 320), `author_name` (≤ 300), `author_sent_at`, `author_message_id` (1..998) | | `mail_thread_entries_author_lengths`; only on `inbound`, and only with a name or an address (`mail_thread_entries_author_named`) | Migration 0198. Who wrote a forwarded message, from the mail's `original_*`: the heading names the author at `author_sent_at` with „Domain nicht bestätigt“, the line „Weitergeleitet von“ names the sender. Another mail's forward of the same original is then filed as its forwarder's own message, never as the original's second section |
| `participants` (≤ 50), `quoted` (≤ 50), `calendar` (≤ 20), `masked_spans` (≤ 1000 or NULL) | `jsonb` | arrays | `masked_spans` set when the person chose „Unkenntlich ablegen“ |
| `own_text` | `text` | ≤ 524288 bytes | |
| `first_version_id` | `uuid` | FK `(first_version_id, project_id)` → `document_versions (id, project_id)`, SET NULL on the one column | The first Fassung that holds it, whoever wrote that Fassung; always a Fassung of this project's |
| `filed_by` | `text` | person-shaped | |
| `filed_via` | `text` | `app`/`agent`/`agent_proposal`/`follow`/`archive_import`; `archive_import` exactly for `archive` | |
| `filed_at`, `created_at` | | | |
| `original_file_id`, `original_sha256`, `original_bytes`, `original_scan_status` | | all four set or all NULL (`original_bucket` and `original_storage_key` of before the switch stand in for the file id until the copy job); none on `archive`; 64-hex sha; 0..27262976 bytes; scan `pending`/`clean`/`infected`/`failed` | The original `.eml`: evidence, never a document |
| `original_scanned_at` | `timestamptz` | only with a decided scan | |

Indexes: `mail_thread_entries_message_id_idx` (project, message_id),
`mail_thread_entries_author_message_id_idx` (project, author_message_id; set),
`(thread_id, sent_at)`, `(inbound_mail_id)`, `(mail_import_id)`,
`mail_thread_entries_sender_idx` (project, `lower(sender_address)`,
received_at DESC; `source = 'inbound'` only; 0253: the sender memory of the
single-mail view, since the held mail forgets its sender when it settles).
Legal-hold trigger `mail_thread_entries_legal_hold_guard`.

### mail_thread_entry_attachments (D36)

One row per attachment a filed message carried, whatever became of it.

| Column | Type | Constraints | Notes |
|---|---|---|---|
| `id`, `organization_id`, `project_id` | | | |
| `entry_id` | `uuid` | FK to `mail_thread_entries` CASCADE; unique `(entry_id, position)` | |
| `position` | `integer` | ≥ 0 | The part's position; a file never staged follows the staged ones |
| `filename` | `text` | 1..500 or NULL | Shown only to a reader who may see the document it became; a `not_filed` row's name to nobody (`mail-thread-get` returns null) |
| `disposition` | `text` | `filed`/`already_present`/`not_filed` | |
| `not_filed_reason` | `text` | exactly when `not_filed`; 15 codes (`pending`, `dismissed`, `expired`, `infected`, `scan_failed`, `type_not_accepted`, `encrypted`, `archive`, `size`, `limit`, `empty`, `screened`, `access`, `name_taken`, `unreadable`) | A not-filed file's bytes live only in the original |
| `document_id` | `uuid` | FK `(document_id, project_id)` → `documents`, `SET NULL (document_id)`; none when `not_filed` | |
| `document_version_id` | `uuid` | FK `(document_version_id, document_id)` → `document_versions`, `SET NULL (document_version_id)` | The Fassung this mail brought |
| `section_name`, `section_folder_path` | `text` | a name only when not `not_filed`; a folder only with a name | What the section prints, frozen at insert; NULL is counted, never named |
| `created_at` | | | |

Trigger `mail_thread_entry_attachments_guard` (`BEFORE UPDATE`): a row
learns only its document or Fassung going (and nulls the version with the
document, as the parts guard does), and, once, a `pending` attachment being
decided later (`…_decided_once`); anything else is
`mail_thread_entry_attachments_frozen`. Indexes on `document_id` and
`document_version_id` (the document routes' `mailOrigins`). Legal-hold trigger.

### mail_thread_message_ids

| Column | Type | Constraints | Notes |
|---|---|---|---|
| `id`, `organization_id`, `project_id`, `thread_id` | | FK to `mail_threads` CASCADE | |
| `message_id` | `text` | 1..998 | Normalized: no angle brackets, the domain lowercased |
| `state` | `text` | `received`/`referenced` | |
| `entry_id` | `uuid` | required for `received`; FK `(entry_id, thread_id)` → `mail_thread_entries` CASCADE, **ON UPDATE CASCADE** | An entry's ids move with it on a detach |

Unique `NULLS NOT DISTINCT (thread_id, message_id, state, entry_id)`: a
Message-ID received twice (a forger first) is two rows, and neither blocks the
other. Index `(project_id, message_id)`. DELETE is not revoked here.

### mail_thread_follows

| Column | Type | Constraints | Notes |
|---|---|---|---|
| `id`, `organization_id`, `project_id` | | | |
| `thread_id` | `uuid` | FK to `mail_threads` CASCADE | |
| `user_id` | `text` | person-shaped | The follower: every append is filed as them |
| `created_at`, `expires_at` | | `expires_at` after `created_at` (`mail_thread_follows_window`; 0254 dropped its 180-day bound) | 60 days by default; each mail filed into the Verlauf moves it to 60 days after that filing |
| `renewed_at` | `timestamptz` | not before `created_at` | |
| `daily_cap` | `smallint` | 1..50, default 20 | |
| `expiring_notified_at` | `timestamptz` | | Five days before `expires_at`, once per end; cleared when a filing or a renewal moves the end |
| `ended_at`, `ended_by`, `ended_reason` | | reason exactly with `ended_at`; `unfollowed`/`expired`/`access_lost`/`address_rotated`/`detached`/`document_gone`/`revoked_by_manager`/`project_closed` (`mail_thread_follows_ended_reason_known`, the vocabulary `MAIL_THREAD_FOLLOW_END_REASONS`); `unfollowed` only by the follower, `revoked_by_manager` only by someone else (`…_person_reason_attributed`) | `ended_by` NULL when the system noticed; for `project_closed` the person who closed the project, or NULL when sweep 12 ended it |

Unique `(id, thread_id, user_id, organization_id)` (what a follow decision's
key points at); one running follow per person and thread
(`uniq_mail_thread_follows_active`, where `ended_at IS NULL`); expiry index for
sweep 12.

### mail_imports: the archive's parts and its Verlauf counts

`part_file_ids uuid[]` (migration 0309, default `'{}'`) names the file of the
file service that holds each part of the archive, at the part's number; a part
not yet sent is NULL or past the end. `staging_bucket`, `staging_key` and
`upload_id` are of before the switch, nullable and no longer written. The
column stays NOT NULL: the switch's copy job writes the old object's file as
the one part, or, when the object was gone, clears `staging_key` and leaves the
array empty, which is what an import with no archive reads as. Such an import
ends `failed` with `error_code = 'archive_missing'` (migration 0314 adds the
code to `mail_imports_error_code` and fails the open rows the copy job had
settled).


The Outlook archive import ([`mail-import.md`](../architecture/mail-import.md))
renders into the same Verläufe. 0196 adds three counters to `mail_imports`,
`threads_created`, `threads_appended` and `already_in_project` (integer, NOT
NULL, default 0, CHECK `mail_imports_thread_counts_non_negative`), counted when
the cursor passes a mail, so a retried mail counts once.

### Reversing 0197

`0197_sender_class.down.sql` **refuses** (`object_in_use`) while any decision
says `via = 'sender'` or any entry `filed_via = 'sender'`: they are the record
of a filing and are not rewritten. Otherwise it drops the verdict guard and
0197's CHECKs, restores 0196's two guard functions and `via` lists, deletes the
`inbound_mail_sender_file` jobs and the four inbox types 0197's build writes,
and drops `sender_class`.

### Reversing 0196

`0196_inbound_mail.down.sql` **refuses** (`object_in_use`) while any row still
names a staged object or a kept original: the rows are the only record of
those keys. Its header lists the queries to find them; erase each object by its
key, set the column NULL (as the platform role, with the feature paused), and
run it again. It is lossy even then: addresses, waiting mail and decisions go;
filed Verläufe stay as documents without their entries. It deletes the
`inbound_mail.*` and `mail_thread.*` inbox rows and the `inbound_mail_*` job
rows, drops the triggers, functions and tables in FK order, and the three
`mail_imports` counters.

---

## conversation_restricted_folders (migration 0112, ADR-0087, ADR-0088)

A folder not every project member may read whose content this conversation
drew on: written when the BFF ADMITS that use
(`POST /api/internal/conversations/[id]/restricted-use`, asked by the agent
before a tool round's restricted results reach the model, by the memory digest
for restricted notes, and by the subject read), atomically with every widening
of the conversation's audience. Keyed by the SOURCE FOLDER, never by collection
or role: who may read the conversation is decided when it is read, against the
folders' access as it is then (`recordedRestrictedFolders`,
`readableByEveryMember`), so a folder opened to everyone stops confining the
conversation and a narrowed one confines it to fewer people.

| Column | Type | Constraints | Notes |
|--------|------|-------------|-------|
| `organization_id` | `text` | NOT NULL, PK | RLS: `organization_id = current_org()` |
| `conversation_id` | `text` | NOT NULL, PK | No FK: the first turn of a new chat runs before its row exists |
| `folder_id` | `uuid` | NOT NULL, PK | No FK: a deleted folder's tombstone (0110) keeps answering, and an unknown id is treated as unreadable |
| `first_at` / `last_at` | `timestamptz` | NOT NULL, `defaultNow()`, CHECK `last_at >= first_at` | |

`deleteConversationInOrg` deletes the rows with the conversation. The admission
that writes a row marks the answer its turn is writing, the first row marks
every message the conversation holds and every vote naming it, and from then on
every message written into the conversation is marked too, in
`message_restricted_use` (below); the marks stay when the chat goes.
`listRecordedSourceFolders` also returns the current folder of each document a
revision task written into the conversation revises (ADR-0093), so the thread is
judged like a chat that drew on that folder; nothing of that is stored here.
Repository: `lib/conversations/restricted-use-repository.ts`; proven against
Postgres in `restricted-use.integration.spec.ts`; its CHECK in
`scripts/rls-test-db.sh`. `listRecentMessagesWithCardDecisions` also reads it:
a conversation with a row here keeps its card decisions, and the
`proposed_changes` it made, out of the project-wide `PROPOSAL_DECISIONS` block.

A cross-project lookup (ADR-0094) may record a folder of ANOTHER project here;
it is judged in the tree of the project it belongs to (through
`projectsOfFolders`, in `lib/conversations/restricted-use.ts`), so the
conversation's creator keeps reading it.

---

## answer_contexts (migration 0262, ADR-0194)

What one answer was allowed to read and what it read, one row per answer,
keyed by `(organization_id, message_id)`, the id the agent mints for the turn's
answer before it reads anything. Written by the BFF only: `recordDecidedAnswer`
from the signed decision the agent sends to `POST /api/internal/turn-context`, and
`recordAnswerReads` in the transaction that records an admitted restricted
folder (`admitSourceFolders`) or a cross-project hand-out
(`recordCrossProjectHandOut`). The client's `retrievalLedger` stays a display
aid and is never read for permissions. `deleteConversationInOrg` deletes the
rows with the chat. Module: `bff/conversation-context/record.ts`.

| Column | Type | Constraints | Notes |
|--------|------|-------------|-------|
| `organization_id` | `text` | NOT NULL, PK | RLS: `organization_id = current_org()` |
| `message_id` | `text` | NOT NULL, PK | The answer's id |
| `conversation_id` | `text` | NOT NULL | No FK: a chat's first turn runs before its row exists. Index `answer_contexts_conversation_idx` |
| `user_id` | `text` | NOT NULL | The asker |
| `kind` | `text` | NOT NULL, CHECK `chat`/`run`/`headless`/`external` | |
| `audience_version` | `integer` | CHECK `>= 0` or NULL | The version the turn was decided under; NULL before the chat's row existed |
| `solo` | `boolean` | NOT NULL | Whether the asker alone read the chat then |
| `project_id` | `uuid` | | The turn's project, from the row |
| `shelves` | `text[]` | NOT NULL, default `{}` | The collections the turn was allowed to search |
| `other_projects` | `text` | NOT NULL, CHECK `none`/`every-reader`/`chat-projects` | How far beyond its own project a lookup could reach |
| `workspace_read` | `text` | NOT NULL, CHECK `none`/`document+projectFacts`/`all` | |
| `personal_memory`, `personal_shelf` | `boolean` | NOT NULL | Whether either was allowed |
| `read_folders`, `read_projects` | `text[]` | NOT NULL, default `{}` | What the turn actually drew on, as admitted |
| `read_personal_shelf` | `boolean` | NOT NULL, default `false` | Slice 4 (ADR-0193) writes it |
| `decided_at` / `updated_at` | `timestamptz` | NOT NULL, `defaultNow()` | |

Its CHECKs and the audience-version triggers are exercised in `scripts/rls-test-db.sh`.

---

## conversation_source_projects (migration 0125, ADR-0094)

Another project whose content a chat drew on through a cross-project lookup:
written by the BFF BEFORE a lookup answers (`recordCrossProjectHandOut`, called
by `POST /api/cross-project/*`), under the same per-conversation lock
as `conversation_restricted_folders` and every widening of the audience, with
the check that the audience is still at the `audience_version` the lookup
searched under (migration 0261). A restricted
folder of that project is recorded beside it, in
`conversation_restricted_folders`; this row covers what every member of the
project reads, the root included. Judged at read time through
`listRestrictingSourceProjects`, which leaves out a project that is CLOSED now
(every office member reads it, ADR-0090): for the rest, only a person who may
open every such project may read the conversation, it cannot be made visible to
the project, nothing leaves it into what a whole project reads, and nothing is
remembered from it. A reopened project restricts again.

| Column | Type | Constraints | Notes |
|--------|------|-------------|-------|
| `organization_id` | `text` | NOT NULL, PK | RLS: `organization_id = current_org()` |
| `conversation_id` | `text` | NOT NULL, PK | No FK: the first turn of a new chat runs before its row exists |
| `project_id` | `uuid` | NOT NULL, PK | No FK: a deleted project must not open what was drawn from it; a project nobody opens any more locks the chat |
| `first_at` / `last_at` | `timestamptz` | NOT NULL, `defaultNow()`, CHECK `last_at >= first_at` | |

`deleteConversationInOrg` deletes the rows with the conversation, and
`listRecentMessagesWithCardDecisions` leaves a conversation with a restricting
row out of `PROPOSAL_DECISIONS`. The down migration turns each
conversation's rows into one nil-folder row in `conversation_restricted_folders`,
which the older build reads as a folder nobody may read.
Repository: `lib/conversations/restricted-use-repository.ts`; proven in
`cross-project-use.integration.spec.ts` and `scripts/rls-test-db.sh`.

---

## permit_records / permit_requirements (migration 0126, ADR-0095)

Permitting memory (`docs/design/permitting-memory.md`): what a Bescheid or
Nachforderung demanded, read once at ingest by the platform summary model and
written only by `storePermitRecord` (since 2026-12-08 from the file service's push,
`storePermitRecordOf` in `apps/workspace/bff/files/learned-records.ts`, run by the `reading_settled` job), replaced per
document. Both tables are secured on `organization_id` and cascade with their
document and project. Columns are listed in the design doc; the ones that
carry access:

| Column | Type | Constraints | Notes |
|--------|------|-------------|-------|
| `permit_records.document_id` | `uuid` | NOT NULL, UNIQUE, FK → `documents` on delete cascade | one record per document |
| `permit_records.collection_name` | `text` | NOT NULL | the collection the document sat in when it was read |
| `restricted_folder_ids` (both tables) | `uuid[]` | NULL, canonical, 1..20 when set | the document's restricting folders when it was read |
| `permit_requirements.embedding` / `embedding_model` | `real[]` / `text` | NULL | ranked only against the current model's vectors |
| `permit_records.kind` | `text` | NOT NULL, CHECK `permit_records_kind_check` | **Migration `0166`**: `approval` \| `information_request` \| `refusal` \| `other` (were `bewilligung` \| `nachforderung` \| `ablehnung` \| `sonstiges`) |
| `permit_requirements.kind` | `text` | NOT NULL, CHECK `permit_requirements_kind_check` | **Migration `0166`**: `condition` \| `information_request` \| `note` (were `auflage` \| `nachforderung` \| `hinweis`) |

The stored restriction is a snapshot of where the document was read, and no
reader consults it for access. The search (`searchPermitRequirements`) joins
the document, judges its LIVE `folder_id` against the folder tree and the
reader's clearance (`lib/permits/live-access.ts`), records that live
restriction at hand-out, and serves nothing whose document is held by the
upload screen (`SCREENED_ONLY`, ADR-0086), archived or in the Papierkorb.
Proven in `src/lib/permits/repository.integration.spec.ts` under
`scripts/rls-test-db.sh`.

---

## document_access_log (migration 0114, ADR-0088)

The download log: one row per hand-over of a document's bytes to a person,
written in the request that hands them over (`recordDocumentAccess`,
`lib/download-log/service.ts`; the one writer). A `download` is recorded
wherever the document is filed; an open (`preview`, `pdf`, `text`, `version`,
`model`) only when the document's folder, or an ancestor, has its own access
list. **Personal data about staff**, kept for security and accountability only,
12 months at most, never aggregated by person. Purpose, retention and who may
read it: [`user-guides/download-log.md`](../user-guides/download-log.md).

| Column | Type | Constraints | Notes |
|--------|------|-------------|-------|
| `id` | `uuid` | PK, `gen_random_uuid()` | |
| `organization_id` | `text` | NOT NULL | RLS: `organization_id = current_org()` |
| `occurred_at` | `timestamptz` | NOT NULL, `now()` | The database's clock; the keyset cursor reads it as text to the microsecond |
| `user_id` | `text` | NOT NULL | The WorkOS user id. Names and emails are resolved from WorkOS when the admin page is read, never copied here |
| `kind` | `text` | NOT NULL, CHECK `download`/`preview`/`pdf`/`text`/`version`/`model` | |
| `scope` | `text` | NOT NULL, CHECK `project`/`office_shelf`/`session` | Same names as `documents.scope` |
| `project_id` | `uuid` | | CHECK `(scope = 'project') = (project_id IS NOT NULL)` |
| `document_id` | `uuid` | NOT NULL | No FK: the row outlives the document |
| `document_name` | `text` | NOT NULL, CHECK 1–500 characters | The name the document was shown under then |
| `version_id` | `uuid` | | The version the route named (`version`), else the document's published one |
| `folder_id` | `uuid` | | The folder at that time; CHECK it needs a project |
| `own_list` | `boolean` | NOT NULL, default false | Whether the folder or an ancestor had its own list; CHECK `kind = 'download' OR own_list`, so the database refuses an open that the product must not log |

No foreign keys, on purpose (the log must outlive what it names). Indexes, all
for bounded keyset pages `(occurred_at DESC, id DESC)` within one organization:
`document_access_log_org_time_idx`, `…_org_user_idx` (by person),
`…_org_document_idx` (by document), and `…_occurred_idx (occurred_at)` for the
purge's 12-month cap. A trigger (`document_access_log_guard`) refuses any
UPDATE and any DELETE except by the platform role, which is the retention sweep.

Retention: `organizations.settings.downloadLogRetentionDays` (30–365; absent,
malformed or out of range means 365), written only by
`PUT /api/organization/download-log/retention`. The daily
`download-log-retention` task (`workers/maintenance-sql.js`, `pruneDownloadLog`) deletes once a day, in batches of 1000
and at most 50 batches a run: first everything older than 365 days, then each
organization's own shorter cutoff. Proven against Postgres in
`lib/download-log/download-log.integration.spec.ts`, constraints and guard
included.

---

## document_quarantine_decisions (migration 0119, ADR-0086)

The content gate's quarantine decisions, kept until the audit trail has them
(AI Act), and no longer. One row per ingest job that quarantined a document, inserted by
`setDocumentReconciledStatus` (`lib/documents/repository.ts`) in the
transaction whose guarded status write records the quarantine, so a decision
cannot exist without its row. `lib/upload-screening/quarantine-audit.ts` sends
each to the trail as `document.quarantined` and sets `audited_at`: the read
that moved the row at once, the upload sweep (`POST
/api/internal/upload-batches/sweep`) whatever is still owed after a minute and
within a week. The WorkOS idempotency key is the row's id and the event is
built from the row alone, with `decided_at` as its time, so a repeated send is
one event. A deployment with the audit log off sends and marks nothing.

**Personal data** (the file's name, the uploader, the matched terms), kept for
one purpose. Retention: the same sweep, as the platform role, deletes a
decision once `audited_at` is set and any decision older than seven days, the
window after which nothing sends it (`pruneSpentQuarantines`, at most 500 a
tick), whether the audit log is on or off and whether the document still
exists. The audit trail holds the event under its own retention.

| Column | Type | Constraints | Notes |
|--------|------|-------------|-------|
| `id` | `uuid` | PK, `gen_random_uuid()` | The event's idempotency key, `document.quarantined:<id>` |
| `organization_id` | `text` | NOT NULL | RLS: `organization_id = current_org()` |
| `document_id` | `uuid` | NOT NULL | No FK: a reviewer may delete the file before the decision reaches the trail. The retention, not the document, ends the row |
| `job_id` | `text` | UNIQUE with `document_id` (`document_quarantine_decisions_dispatch_key`) | What decided: `files:<revision>` for a `held` state of the file service, the revision being the one the state was told with, so a state told twice records one decision (`applyFilesState`, `apps/workspace/bff/documents/repository/reconcile.ts`). Rows of before the switch carry the ingest job's id, or NULL where the row carried no job |
| `decided_at` | `timestamptz` | NOT NULL, `now()` | The event's `occurredAt` |
| `scope` | `text` | NOT NULL, CHECK `project`/`office_shelf`/`session` | |
| `project_id` | `uuid` | | CHECK `(scope = 'project') = (project_id IS NOT NULL)` |
| `folder_id` | `uuid` | | The folder the document was filed in when quarantined; NULL at a shelf's root. No FK. The event's `filedIn`: under a folder not every project member may read, the name is withheld (`nameWithheld`, ADR-0087) |
| `filename` | `text` | NOT NULL, CHECK 1–500 characters | The name at the time |
| `reasons` | `text` | NOT NULL, default `''` | Kinds and terms (`term:Lohnzettel,iban`) of the reasons the verdict lists, never a masked sample or text; a kind this build does not know is recorded by its name. Cut at 200 characters, ending `,…` when cut |
| `reasons_omitted` | `integer` | NOT NULL, default `0`, CHECK `>= 0` | **Migration `0148`**: how many reasons the job found and left out of its verdict (more than ten, or too long to store whole). Not zero: `reasons` is a partial list. Sent as `reasonsOmitted` |
| `checked` | `text` | NOT NULL, default `''` | `full` or `partial` |
| `uploaded_by` | `text` | NOT NULL | The document's `created_by` |
| `audited_at` | `timestamptz` | | NULL while owed |

Indexes: the dispatch key, and `document_quarantine_decisions_due_idx
(decided_at) WHERE audited_at IS NULL` for the sweep. A trigger
(`document_quarantine_decisions_guard`) refuses every UPDATE but
`audited_at` going from NULL to a time, once, and every DELETE except by the
platform role, which is the retention sweep. Proven against Postgres, the
retention included, in `lib/upload-batches/upload-batches.integration.spec.ts`; constraints and guard
in `scripts/rls-test-db.sh`. The down drops the decisions
not yet audited.

---

## document_revision_announcements (migration 0130, ADR-0099)

Which new Fassungen have been announced to the people who followed the older
document (`document.new_revision`, `lib/documents/revision-notify.ts`). One row
per Fassung: the newer document and the anchor its inbox item uses (the new
version for a same-name Fassung, the older document for a confirmed link).
`notifyNewRevision` inserts the row (`claimRevisionAnnouncement`, ON CONFLICT DO
NOTHING) after both documents read as screened and before any item is
written, and writes only when its insert took the row; a failed announcement
deletes it again (`releaseRevisionAnnouncement`). The settle hook runs on every
re-read, so without the row a person assigned since, or whose item had aged
out, was told about the same Fassung again.

| Column | Type | Constraints | Notes |
|--------|------|-------------|-------|
| `organization_id` | `text` | NOT NULL | RLS: `organization_id = current_org()` |
| `document_id` | `uuid` | PK with `anchor_id`, FK `documents(id)` ON DELETE CASCADE | The newer document |
| `anchor_id` | `uuid` | PK with `document_id` | The inbox item's anchor. No FK: a version or another document, either of which may go first |
| `announced_at` | `timestamptz` | NOT NULL, `now()` | |

The down drops the table; the older build then deduplicates by the inbox rows
recipients still hold, so a re-read can announce a Fassung once more.

---

## revision_comparisons, annotation_bulk_notes (migration 0301, ADR-0215)

A new revision's unasked differences become review items of kind `change`
([`revisions.md`](../architecture/revisions.md#a-new-revisions-unasked-changes-are-items)).

**`revision_comparisons`**: one row per page of a newer revision laid on the one
it replaces, unique over (`document_id`, `version_id`, `older_document_id`,
`older_version_id`, `page`), the versions compared with `COALESCE` so a null
counts as one value. The `revision_changes` job writes it under an advisory lock
on the pair and page; a retry or a second announcement finds the row and goes on from it.
Behind `secure_table` (`organization_id = current_org()`).

| Column | Type | Constraints | Notes |
|--------|------|-------------|-------|
| `id` | `uuid` | PK | |
| `organization_id` | `text` | NOT NULL | RLS |
| `document_id`, `version_id` | `uuid` | FK `documents` (with the org) and `document_versions`, ON DELETE CASCADE | The newer revision |
| `older_document_id`, `older_version_id` | `uuid` | same | The one it replaces: the version before on a same-name version, another document on a confirmed link |
| `revision_number` | `integer` | | The newer revision's number on its sheet |
| `page` | `integer` | NOT NULL, ≥ 1 | |
| `state` | `text` | `pending`, `aligned`, `failed` | Only an aligned page writes items |
| `reasons` | `jsonb` | array | Why a page failed: `[{ reason, side, count }]` |
| `aligned_by` | `text` | `texts`, `same_page`, `points`; set when aligned | |
| `points`, `points_by` | `jsonb`, `text` | both or neither | Two grid points a person picked on each revision, and who; set only while the page is failed |
| `matrix`, `anchors`, `grid`, `max_deviation_mm`, `detects_from_mm`, `scale`, `title_block_excluded`, `not_compared` | | | How the pages were laid on each other and how well |
| `differences`, `left_out` | `integer` | ≥ 0 | Differences found, and those counted but not listed |
| `answers` | `jsonb` | array | What the revision did at each open mark of the revision before: `[{ annotationId, state, placed }]` |
| `compared_at`, `created_at`, `updated_at` | `timestamptz` | | |

**`document_annotations.found_in`, `found_at`**: the comparison a change item
came from (FK, ON DELETE SET NULL) and its index in that page's list. Unique
together where `found_in` is set, so a difference is written once whatever
reruns; `found_at` only on `kind = 'change'`.

**`annotation_bulk_notes`**: "noted 10 in Unit 4 · 13 Jan", one row for a
person noting many changes at once. `grouped_by` is `all`, `area` or `kind`, with
a `label` (1 to 60 characters) exactly when not `all`; `noted` ≥ 1 and `skipped`
(the guarded changes left for a look). FK `documents` with the org, ON DELETE
CASCADE; behind `secure_table`. **`annotation_notes.bulk_note_id`** points each
note at its bulk note (ON DELETE SET NULL).

## revision_changes, and two columns of revision_comparisons (migration 0317, ADR-0218)

What a newer Fassung changed, found once by the one engine
([`revisions.md`](../architecture/revisions.md#a-new-revisions-unasked-changes-are-items)).
Expand only: the change items are still written beside these rows.

**`revision_comparisons.older_page`** (≥ 1, checked `NOT VALID`: the column is
new and null, so no row can break it) is the older page a newer page was
paired with, by drawing number, page order or shared text.
**`revision_comparisons.declared`** (`jsonb`) is what the title block declares on
that page: `{ box, index: { before, after }, lines }`.

**`revision_changes`**: one row per change of an aligned page pair, unique over
(`comparison_id`, `found_at`), rewritten by its place in reading order when the
job runs again. Behind `secure_table` (`organization_id = current_org()`).

| Column | Type | Constraints | Notes |
|--------|------|-------------|-------|
| `id` | `uuid` | PK | |
| `organization_id` | `text` | NOT NULL | RLS |
| `comparison_id` | `uuid` | FK `revision_comparisons` (with the org), ON DELETE CASCADE | The page pair |
| `found_at` | `integer` | NOT NULL, ≥ 0 | Its place in reading order on the newer page; the engine's are below 400, a change kept from an Anmerkung is at 400 plus its old place |
| `newer_box`, `older_box` | `jsonb` | `newer_box` NOT NULL | Shares of each page; no `older_box` for a PDF ink markup or a change copied from an Anmerkung, which never had one |
| `kind` | `text` | `added`, `removed`, `changed`, `moved`, `markup` | |
| `figures` | `jsonb` | array | `[{ kind, before, after }]`, the printed values that changed |
| `guard` | `text` | `fire_rating`, `level`, `dimension`, or null | |
| `area` | `text` | | The nearest room name |
| `words`, `words_by` | `text` | 1 to 400 characters; `rule` or `model` | The change in words |
| `move` | `jsonb` | | `{ before, after, shift_mm, shift_m, scale }` for a moved piece |
| `ink_before` | `jsonb` | array | The older strokes the change replaced, `[x0, y0, x1, y1]` in ten-thousandths of the newer page |
| `annotation_id` | `uuid` | FK `document_annotations`, ON DELETE SET NULL | The open Anmerkung it is evidence for |
| `declared_row` | `integer` | | The title-block row that declared it |
| `from_annotation_id` | `uuid` | unique where set | The change item a row was migrated from; such a row survives a rerun: on an engine row whose place a rerun no longer holds with the same change, the row moves to 400 plus its place |
| `created_at`, `updated_at` | `timestamptz` | | |

The down drops both tables and the three columns; the change items stay,
without their trace to a comparison.

---

## annotation_number_floors (migration 0318, ADR-0218)

The highest number a document's Anmerkungen ever reached, written by the
narrowing backfill before any row is removed, so old minutes that name „Nr. 12“
never meet a new Nr. 12
([`document-annotations.md`](../architecture/document-annotations.md#the-service-and-its-api)).
A new mark's number is one higher than the larger of this floor and the live
maximum. Behind `secure_table` (`organization_id = current_org()`).

| Column | Type | Constraints | Notes |
|--------|------|-------------|-------|
| `document_id` | `uuid` | PK, FK `documents` (with the org), ON DELETE CASCADE | |
| `organization_id` | `text` | NOT NULL | RLS |
| `floor` | `integer` | NOT NULL, ≥ 0 | |
| `updated_at` | `timestamptz` | | |

The down drops the table; numbering then reads the live maximum alone.

---

## document_annotations: the carry on arrival (migration 0319, ADR-0218)

Open Anmerkungen move to a newer Fassung by themselves when its comparison has
run, and a person can take the move back
([`document-annotations.md`](../architecture/document-annotations.md#on-arrival)).

| Column | Type | Constraints | Notes |
|--------|------|-------------|-------|
| `carry_place` | `text` | `placed`, `unchecked` or `sheet_gone` (`…_carry_place_known`) | where an arrival left the pin; null on a mark no arrival moved |
| `carry_before` | `jsonb` | an object (`…_carry_before_shape`) | `{versionId, page, x, y, w, h}` before an in-place move, what „Rückgängig“ restores |
| `carry_declined_to` | `uuid` | | the Fassung a person took the mark back from; the next arrival there leaves it |
| `carry_undone` | `boolean` | not null, default false | a copy a person took back: dismissed, kept with its thread and its `carried_from_id`; `uniq_document_annotations_carried_from` now skips it, so its original may be carried again |

The two checks are added `NOT VALID`: the columns are new and null on every
row, so no row can break them. The down is a hand-run rollback only: it unlinks the copies taken back
(`carried_from_id` null, losing their link to the source), restores the unique
index over every link, and drops the four columns and their checks; a carried
mark stays where it went.

## document_annotations: a passage of a text (migration 0328)

A mark on a Markdown, CSV or plain text file sits on its words
([`document-annotations.md`](../architecture/document-annotations.md#marks-on-a-passage-of-a-text)).
`anchor` now takes `passage` beside `page` and `view` (`document_annotations_anchor_known`).

| Column | Type | Constraints | Notes |
|--------|------|-------------|-------|
| `passage_exact` | `text` | 1 to 2000 characters; set exactly when `anchor` is `passage` (`document_annotations_passage_quoted`) | the words the mark is about, as they read on screen |
| `passage_prefix` | `text` | at most 64 characters; only beside `passage_exact` | what stands just before them, to tell apart words that occur twice |
| `passage_suffix` | `text` | at most 64 characters; only beside `passage_exact` | what stands just after them |

A passage mark is a point on page 1 and no finding
(`document_annotations_passage_is_a_pin`). The down deletes every passage mark
with its thread.

## document_annotations: the answer it was set from (migration 0321)

„Als Anmerkung“ under an answer sets it on the plan it was about, once
([`document-annotations.md`](../architecture/document-annotations.md)).

| Column | Type | Constraints | Notes |
|--------|------|-------------|-------|
| `answer_message_id` | `uuid` | FK `messages` (`document_annotations_answer_message_fkey`), ON DELETE SET NULL; unique with `document_id` where set (`uniq_document_annotations_answer_message`) | the answer the Anmerkung was set from; null on every other Anmerkung. The index refuses a second set of the same answer on the same document (409 `already_set` with the number); the same answer may be set on another document it names |

The migration runs in one transaction, and its locks last until the commit:
the new column holds `document_annotations` exclusively, so its reads wait as
well as its writes, while the key's check (it finds only nulls) and the unique
index's build run. Writes to `messages` wait for the key; its reads do not.
Deleting the conversation leaves the Anmerkung standing without its link.

---

## project_memory.restricted_folder_ids (migration 0113, ADR-0087, ADR-0088)

The table itself is described in
[`project-memory-design.md`](../architecture/project-memory-design.md) §2; this
is the column 0112 adds.

| Column | Type | Constraints | Notes |
|--------|------|-------------|-------|
| `restricted_folder_ids` | `uuid[]` | NULL, or CHECK 1–20 entries, none NULL, `scope = 'project'` (`project_memory_restricted_folders_check`) | The source folders the note depends on; `NULL` = open. Stored sorted and de-duplicated (`canonicalRestriction`). Served and shown only to a session that may read ALL of them now (`memoryVisibleTo` with `readableFolderIdsFor`, tombstones included); a folder since opened to every member opens the note |
| `restriction_judge` | `text` | NULL, or CHECK `drawn` / `none` / `failed` AND `restricted_folder_ids IS NOT NULL` (`project_memory_restriction_judge_check`, migration 0118) | The memory judge's verdict when a language model helped decide who may read this restricted note (AI Act); the Projektspeicher's lock says so. Set on insert only. Never on an open note, which readers see who may not know a restricted folder exists: the marker would tell them the chat could list one. Every verdict, open ones included, is in the audit trail as `project.memory.restriction_judged`. Rows before 0118 stay NULL |

Index: `uniq_project_memory_project_content_active` keys on
`(project_id, coalesce(restricted_folder_ids, '{}'), normalized content)`, so an
open and a restricted note with the same text can both be live; consolidation
never crosses a restriction. The 0112 down DELETES restricted notes rather than
opening them. Proven against Postgres in `memory-restricted.integration.spec.ts`;
the index and the CHECK in `scripts/rls-test-db.sh`.
The 0117 down drops `restriction_judge` and its CHECK; the verdicts stay in the
audit trail.

---

## user_preferences

```typescript
// apps/workspace/bff/db/schema/user-preferences.ts
import { boolean, jsonb, pgTable, text } from 'drizzle-orm/pg-core'

export const userPreferences = pgTable('user_preferences', {
  workosUserId: text('workos_user_id').primaryKey(),
  prefs: jsonb('prefs').notNull().default({}),
  lastSeenReleaseWeek: text('last_seen_release_week'),
  releaseSummaryNotice: boolean('release_summary_notice').notNull().default(true),
})
```

| Column | Type | Constraints | Notes |
|--------|------|-------------|-------|
| `workos_user_id` | `text` | PK | Maps 1:1 to a WorkOS user |
| `prefs` | `jsonb` | NOT NULL, DEFAULT `{}` | Arbitrary user preferences |
| `last_seen_release_week` | `text` | NULL, CHECK ISO week id (`2026-W44`) | The newest weekly release-notes summary the person has seen; the app's "Neu diese Woche" notice shows a newer one once (0194, ADR-0156 amendment) |
| `release_summary_notice` | `boolean` | NOT NULL, DEFAULT `true` | Whether the person wants that notice; "Nicht mehr anzeigen" turns it off, the profile page back on (0194) |

---

## Database Relationships

```
projects ──1:N──→ conversations
projects ──1:N──→ documents
conversations ──1:N──→ messages (CASCADE delete)
```

---

## Relationship Diagram

```
┌──────────────┐       ┌──────────────────┐
│   projects   │       │ user_preferences │
├──────────────┤       ├──────────────────┤
│ id (uuid) PK │       │ workos_user_id   │
│ organization │       │ (text) PK        │
│ name         │       │ prefs (jsonb)    │
│ created_by   │       └──────────────────┘
│ collection   │
│ workosres_id │       ┌──────────────────┐
│ created_at   │       │    messages      │
└──────┬───────┘       ├──────────────────┤
       │               │ id (uuid) PK     │
       │ 1:N           │ conversation_id  │──FK──→ conversations.id CASCADE
       ▼               │ role (text)      │
┌──────────────┐       │ content (text)   │
│conversations │       │ metadata (jsonb) │
├──────────────┤       │ created_at       │
│ id (text) PK │       └──────────────────┘
│ organization │
│ created_by   │       ┌──────────────────┐
│ title        │       │   documents      │
│ project_id───┼─FK──→│ projects.id      │
│ created_at   │       ├──────────────────┤
│ updated_at   │       │ id (uuid) PK     │
└──────────────┘       │ project_id ──FK──│ projects.id CASCADE
                       │ filename         │
                       │ storage_key      │
                       │ status           │
                       │ ...              │
                       └──────────────────┘
```

---

## init-db.sql Tables

**File:** `deploy/compose/init-db.sql`

This PostgreSQL entrypoint script runs on first container startup and creates two additional databases alongside `app`:

### jobs database

| Table | Purpose | Key Columns |
|-------|---------|-------------|
| `job_info` | Agent-runtime job-store metadata | `job_id` (PK), `status`, `config_file`, `error`, `output_path`, `created_at`, `updated_at`, `expiry_seconds`, `is_expired` |
| `job_access` | Who may reach a job: its owner, and callers whose signed scope matches its organization and project or conversation (ADR-0084) | `job_id` (PK), `owner_auth_type`, `owner_subject`, `owner_email`, `conversation_id`, `project_collection`, `organization_id`, `created_at` |
| `job_events` | SSE streaming event persistence | `id` (serial PK), `job_id`, `event_type`, `event_data`, `created_at` |
| `document_metadata` | Per-document metadata (was `summaries`) | `collection` + `document_id` (`TEXT`, the `documents.id`; one row per id in a collection), `filename` (the stored name, a label; it keys only a row without `document_id`, the base corpus and a row the `document-metadata-document-id` backfill has not reached, one per name in a collection), `summary`, `tags` (`TEXT`, JSON list; nullable), `doc_class` (`TEXT`; nullable), `display_title` (`TEXT`; nullable), `folder_path` (`TEXT`; nullable — the BFF's materialised `project_folders.path`, ADR-0049), `provenance` (`TEXT`, JSON object; nullable — who wrote a published the agent document and who released it, ADR-0054; deleted with the chunks by `unregister_summary`), `tags_set_by` (`TEXT`; nullable — `person` when a person chose the tags through the tag edit, or chose the document type when the file was filed; a later read and the backfill then leave `tags` alone), `topics` (`TEXT`, JSON list; nullable — open Themen the summary model recognised, or a person's; kept with the tags on the same `tags_set_by` marker), `capture` (`TEXT`, JSON object; nullable — what a camera wrote into a photo: `captured_at`, `latitude`, `longitude`, `camera`; the position is for the BFF and never rendered to a model), `superseded_by` (`TEXT`; nullable — on the OLDER document's row: the `filename` of the newer document in the same collection that a PERSON confirmed replaces it, with its id in `superseded_by_id` when it has one, which is what a reader follows; written only by a person's confirmation (`PUT /v1/collections/{collection}/revision` or `revision_of` at upload, both through `link_revision`), kept across a re-ingest; a purge that can be undone leaves it and it reads as nothing until the newer row is back, a permanent delete of the newer document clears it; search leaves the file out of the ranking unless a call names it), `revision_suggestion` (`TEXT`, JSON object; nullable — on the NEWER document's row: The agent's suggestion that it is a newer Fassung of another, `{of, confidence, reason, basis: title_block\|name\|content, dismissed, dismissed_of}`, with `of_id` and `dismissed_of_ids` when the documents have ids; advice only, links and hides nothing; `dismissed_of` lists every file a person refused, kept across every write so none is suggested again), `change_summary` (`TEXT`; nullable — German bullet lines on what changed against the Fassung `change_basis` names) `change_basis` (`TEXT`; nullable — the `filename` compared against: the document's own name for its previous upload, another name for a confirmed Fassung) and `revision_facts` (`TEXT`, JSON object; nullable — what the title block (Plankopf) of the document's first drawing page that has one says, read by the vision model during ingestion in the same call as the drawing analysis: `document_number` (Plannummer, as printed), `revision` (the Index as printed, letter or number), `revision_date` (ISO `YYYY-MM-DD`), `scale`, `title` (Planinhalt) and `page` (1-based, where it was read); present keys only, never guessed; replaced by a re-upload, so a re-upload without a title block clears it; decoded through `agent.knowledge.title_block.normalise_revision_facts`), `page_count` (`INTEGER`; nullable), `mail_thread` (`TEXT`, JSON object; nullable — on a filed E-Mail-Verlauf (ADR-0137): `latest_sent_at` (RFC 3339 UTC, the newest message's clamped send time, which is the document's `document_date`), `message_count`, `locale`) and `mail_origin` (`TEXT`, JSON object; nullable — on a file a person filed from a mail: the message it came with, `sent_at`, `received_at`, `from_name`, `from_domain`, `signer_domain`, `sender_trust`, `thread_document_id`, `locale`; a display name and domains, never an address; both decoded through `agent.knowledge.mail_facts`, rewritten by every ingest of the name). `supersedes` (the files a document replaces) is derived on read, never stored |
| `document_revision_retained` | The Fassung facts a person made, kept while a purge that can be undone has taken the `document_metadata` row away (archive, folder bin, a publish that re-reads) | `collection` + `document_id` (or `filename` for a row without one, as in `document_metadata`), `superseded_by` + `superseded_by_id`, `revision_suggestion` (refusals only), `change_summary` + `change_basis` (only when the basis is another file). Written by `DocumentMetadataStore.unregister` without `permanent`; taken back and deleted by the next `register` of the document (its id, else its name); a permanent delete removes it and clears `superseded_by` pointing at the file. Created by the store at init, like `document_metadata` |
| `document_learned_revisions` | The newest state of each document the file service pushed (`POST /v1/documents/learned`): the guard that drops a push older than what is already written, and what a turn reads to say which files are still being read | `document_id` (PK), `collection`, `file_name`, `revision`, `changed_microseconds`, `state` |

Indexes: `job_info(status)`, `job_info(created_at)`, `job_access(owner_auth_type, owner_subject)`, `job_events(job_id)`, `job_events(job_id, id)`, `document_metadata(collection)`, and on both metadata tables the unique `(collection, document_id) WHERE document_id IS NOT NULL` and `(collection, filename) WHERE document_id IS NULL`.

> **`document_metadata`** (renamed from `summaries`) is the per-document metadata store: the one-sentence `summary`, controlled ingestion `tags` (JSON list, e.g. `["Grundriss","Brandschutz"]`), the explicit `doc_class` ("Dokumentart"), and the user-facing `display_title` (the citation-chip name; the OIB corpus never shows a raw filename). **`init-db.sql` pre-creates only `summary`**; `tags`, `doc_class`, and `display_title` are added at runtime by `DocumentMetadataStore` on first access, and an existing `summaries` table is **renamed in place** to `document_metadata` (rows preserved) — so both the rename and the ALTER-TABLE column-adds are always exercised on a live deployment. See `docs/database/migrations.md` (init-db.sql section).

### checkpoints database

LangGraph conversation checkpoint tables:

| Table | Purpose | Key Columns |
|-------|---------|-------------|
| `checkpoints` | Conversation state checkpoints | `thread_id`, `checkpoint_ns`, `checkpoint_id` (composite PK), `parent_checkpoint_id`, `type`, `checkpoint` (JSONB), `metadata` (JSONB) |
| `checkpoint_blobs` | Binary state data | `thread_id`, `checkpoint_ns`, `channel`, `version` (composite PK), `type`, `blob` (BYTEA) |
| `checkpoint_writes` | Pending writes | `thread_id`, `checkpoint_ns`, `checkpoint_id`, `task_id`, `idx` (composite PK), `channel`, `type`, `blob` (BYTEA) |
| `checkpoint_migrations` | Schema version tracking | `v` (PK) |

## platform_model_defaults (migration 0026)

The platform-controlled default model per agent group — the layer *under* every
tenant's own configuration (ADR-0014, extended). Global: no `organization_id`,
one row per `agent_group` (PK), carrying the catalog-validated `model`, a
`model_snapshot` jsonb (catalog metadata at save time; older rows also carry an
unread `_zdr.safe`), an optional `note`, and
`updated_by`/`updated_by_email`. **No row = that group falls through to the
workflow YAML for organizations without an org override of their own** (an org
override still wins). A save replaces the whole set — groups omitted from the
payload are deleted, which is how a group is handed back to the YAML for those
organizations. Resolution at
runtime is per group: org override → platform default → YAML. Schema:
`apps/workspace/bff/db/schema/platform-model-defaults.ts`.

**Rows are provisioned on first boot, not by a migration.**
`lib/model-config/bootstrap-defaults.ts` fills the table when it is entirely
empty — without it the fleet ran on an undeclared YAML literal until an admin
visited Platform → Models. It is application code rather than SQL because it must
first ask the backend which provider the deployment actually runs
(`GET /v1/config/llm-defaults` → `baseUrls`) and skip any group not on the
platform catalog's provider: a platform default replaces the model id but not the
`base_url`, so an OpenRouter id written blindly into a Kimi or NVIDIA deployment
would fail every request. It also validates against the live catalog and the
zero-data-retention list (skipping the bootstrap when that list cannot be read),
records `model_snapshot`, invalidates the cache and emits
`platform.model_defaults.bootstrapped` — none of which SQL can do. Rows it writes
carry `updated_by = 'system:bootstrap'`.

## platform_reasoning_efforts (migration 0030)

The platform-controlled reasoning effort ("thinking level") per agent group —
how hard each part of the agent thinks before answering, for every organization
at once. Global: no `organization_id`, one row per `agent_group` (PK), carrying
an `effort` from OpenRouter's unified vocabulary (`none` | `minimal` | `low` |
`medium` | `high` | `xhigh`), an optional `note`, and
`updated_by`/`updated_by_email`. **No row = that group uses the workflow YAML
`reasoning_effort` for its role**, so deleting a row hands the group back to the
config file. Unlike the model, there is deliberately NO org layer — a tenant
choosing its own model is a product feature, a tenant dialling its own reasoning
spend is not. Read by the backend through `GET /api/internal/reasoning-efforts`
(TTL-cached, fail-open). A separate table rather than a column on
`platform_model_defaults` because `model` there is `NOT NULL`: a shared row would
force an owner to pin a model in order to change the thinking level. Schema:
`apps/workspace/bff/db/schema/platform-reasoning-efforts.ts`.

## platform_retrieval_settings (migration 0029)

The platform-controlled retrieval counts — how many chunks and results each
retrieval tool fetches per query, for every organization at once (see
`docs/architecture/backend-deep-dive.md` §Retrieval settings). Global: no
`organization_id`, one row per `key` (PK: `knowledge.top_k`,
`knowledge.max_chunks_per_document`, `surface.chunk_top_k`,
`surface.max_files`, `web.max_results`, `web.advanced_max_results`,
`ris.max_results`, `ris.page_size`, `ris_catalog.max_matches`), carrying the
catalog-validated integer `value`, an optional `note`, and
`updated_by`/`updated_by_email`. **No row = that count falls through to the
build-time config/YAML default.** A save replaces the whole set — keys omitted
from the payload are deleted, which is how a count is handed back to the
default. The BFF serves the pinned set to the backend over
`GET /api/internal/retrieval-settings` (TTL-cached, fail-open); the catalog of
keys, bounds and boot defaults is the single source of truth at
`apps/workspace/bff/retrieval-settings/catalog.ts` (mirrored in the backend
resolver `packages/agent/src/agent/common/retrieval_settings.py`, parity-tested). Schema:
`apps/workspace/bff/db/schema/platform-retrieval-settings.ts`.

## org_model_configs / org_model_config_versions (migration 0012)

Org-level runtime model configuration (ADR-0014). `org_model_configs` holds
one row per WorkOS org with the pointer to the currently active version
(`active_version_id`, NULL = the inherited default — the platform default,
or the workflow YAML where none is pinned) plus `updated_by`.
`org_model_config_versions` is immutable append-only history: `version`
(monotonic per org, unique `(organization_id, version)`), `overrides` jsonb
(`{agentGroup: {model}}`), `model_snapshot` jsonb (OpenRouter catalog
metadata at validation time), `comment`, `created_by`. Save = insert + repoint;
rollback = repoint. Schema: `apps/workspace/bff/db/schema/org-model-config.ts`.

## budget_policies / llm_usage_events (migration 0013)

LLM budgets and the usage ledger (ADR-0015).

- `budget_policies`: append-only limit configuration with the supersede idiom
  (`status` active/superseded + `supersedes_id`); `scope`
  (`organization`/`member`/`project`), `subject_id` (NULL / WorkOS user id /
  project uuid), `daily_limit`/`monthly_limit` numeric(12,4) in `currency`
  (EUR), `created_by`, `note`. A hand-written partial-unique index
  (`uniq_budget_policies_active`, COALESCE on subject) enforces one active
  policy per (org, scope, subject).
- `llm_usage_events`: one row per LLM generation — org/user/project/
  conversation/job attribution, `agent_group` (the call's role, NULL for an
  agent turn), `activity` (0101: `'ingest'`; 0107: `'dictation'`; else NULL),
  `audio_seconds` (0107: seconds a transcription call processed), `requested_model`
  vs served `model`, the provider's `generation_id` (booked once per organization:
  `uniq_llm_usage_events_generation`, migration 0310, a partial unique index the
  insert's `ON CONFLICT DO NOTHING` relies on), token counts (incl. cached +
  reasoning), `cost_usd numeric(14,8)` exactly as OpenRouter reported,
  `cost_source`, `is_byok`, and `message_id` (migration 0098): the chat
  answer the generation belongs to, including its post-answer stages; NULL
  for jobs and rows before 0098. Append-only; written only via
  `POST /api/internal/usage`. Indexes on (org,time), (org,user,time),
  (org,project,time), (org,model,time), (org,message). An answer's cost line
  (`GET /api/conversations/:id/messages/:messageId/usage`) sums its frozen
  `credits`. Schema:
  `apps/workspace/bff/db/schema/budgets.ts`.
- `llm_usage_rollups` (migration 0015, ADR-0019): write-through daily spend
  aggregate — one row per (org, UTC day, user, project; empty string = none),
  `cost_usd`, `events`, and since 0247 `ingest_credits`, `ingest_tokens`,
  `ingest_events` (the share of the totals from `activity = 'ingest'`, which
  the limits leave out). Incremented in the same transaction as every ledger
  insert; budget enforcement reads these rows instead of aggregating the
  ledger per WebSocket upgrade. Backfilled from the ledger by the migration.
  Rows of an unbilled activity (`dictation`) are never added to it, and
  migration 0107's `llm_usage_events_dictation_unbilled_check` refuses a
  dictation row with a non-zero `price_usd` or `credits`.

## skills (migration 0041)

Agent Skills (ADR-0046, `docs/architecture/agent-skills.md`), the successor to
the removed Workflows tables. Schema: `apps/workspace/bff/db/schema/jobs.ts`.
0041 created `skills` beside `skill_schedules`/`skill_runs`, which 0043 renamed
to `jobs`/`job_runs` and 0226 dropped (see "jobs, job_runs, tasks" above). A
job is a `task_definitions` row with a schedule; a skill may be attached to it,
exactly as typing `/name` before a message would attach it, and its snapshot
is kept in the definition's `plan.skill`.

- `skills`: the skills a person, the office or a project holds (ADR-0203) —
  denormalized `organization_id`, `scope` (`organization` | `project` |
  `user`) with its holder `project_id` (composite FK to `projects (id,
  organization_id)`) or `owner_user_id` (CHECK `skills_scope_holder`, migration
  0274), the SKILL.md contract (`name`, `description`, `body`, `metadata` jsonb
  with the reserved `grid-agents` / `grid-cards` keys), `origin`
  (`org` | `platform-clone`) + `cloned_from`, `enabled`,
  `created_by`/`created_by_email`. A name is unique within its holder
  (`idx_skills_org_name`, `idx_skills_project_name`, `idx_skills_user_name`).
  RLS reads a personal row for its owner or a system reader only. Platform-authored skills are
  `platform_skills` rows below; no skill ships as a file in the repository (ADR-0206).

**Migration 0044** adds `conversations.job_id` (see the `conversations` section
above) — the other direction of the link, answering "who is this thread" rather
than "where did this run land". Deliberately makes no `secure_table` call
and is deliberately absent from `rls-coverage.spec.ts`'s `BOUNDARY_MIGRATIONS`:
`conversations` was secured by 0031, and adding a column does not move a table
in or out of the boundary.

---

## platform_skills / platform_skill_files / platform_skill_audit / curated_skill_activations (migrations 0046, 0047, 0050, 0277, 0278)

The other two tiers of the skills substrate (`docs/architecture/agent-skills.md`).
`skills` above is what an ORGANIZATION writes; these are what the PLATFORM writes
and what each organization decided about it. Schema:
`apps/workspace/bff/db/schema/platform-skills.ts`,
`.../curated-skill-activations.ts`.

- `platform_skills` (0047): the fleet-wide catalogue written in
  **Platform → Skills** — `name` (UNIQUE, `idx_platform_skills_name`),
  `description`, `body`, `metadata`, author columns. **No `organization_id`**:
  one row reaches every tenant at once, so it joins the boundary as a PLATFORM
  table via `secure_platform_table` — every tenant reads it, only the
  platform role writes it.
  Two orthogonal state columns, both defaulting closed but closing different
  doors:
  - `published` boolean NOT NULL default **false** — whether the skill is live
    at all. A draft is invisible fleet-wide, which is what makes the dashboard a
    writing surface rather than a publish-on-save wire.
  - `delivery` text NOT NULL default **`'offer'`** (0050),
    `platform_skills_delivery_check` admits `offer` and, since 0277, `always`
    (ADR-0206). An offer goes on every org's Skills tab behind a switch, and the
    model chooses it from there. An `always` skill is served to every agent of
    every office, listed in its catalog and read on demand, never switchable.
    The retired value, `standard`, was fleet
    standard equipment: resolved for every organization with no activation
    row, never listed, not switchable. It was retired by 0088 because forcing
    a skill is a system-prompt edit in disguise (ADR-0060); what the platform
    wants in every turn is the platform prompt, and what an office wants in
    every turn is its `organization_instructions` row. 0088 rewrote the
    surviving `standard` rows to `offer` and dropped the partial index
    `idx_platform_skills_standard` that served the resolver's
    `delivery = 'standard'` lookup.

  - `revision` text NOT NULL default `''` (0277): SHA-256 hex over the
    folder's `path:sha256` lines sorted by UTF-8 bytes and joined with a newline.
    `name`, `description`, `metadata` and `body` are derived from the folder's
    `SKILL.md` on every write.

  The CHECK stays in the database and not only in the BFF's zod schema so
  that the retired value cannot come back through a tenant-side write: the
  RLS grant is SELECT and nothing else, and an unrecognised value errors
  rather than being read as an offer.

- `platform_skill_files` (0277): every file of a platform skill — PK
  `(skill_id, path)`, `skill_id` FK ON DELETE CASCADE, `content` bytea, `size`,
  `sha256`, `is_text`. 0277 wrote each existing row's `SKILL.md` from its
  columns. `secure_platform_table`.

- **Migration 0278** seeds the skills every environment starts with, as
  published `always` folders: `execute`, `office-design`, `office-word`,
  `office-excel`, `office-powerpoint`, `office-pdf`, `ifc-spatial-reasoning`,
  `excalidraw-sketch` (`created_by = 'migration'`, one `import` audit row
  each). Its SQL was generated through `bff/skills/folder.ts`, so each row's
  columns and `revision` are what a console write of the same folder stores;
  applying it again rewrites the same rows. It ends in a `DO` block that raises
  unless every expected name is published, `always`, at its revision, with its
  `SKILL.md` and its file count. It also deletes the `curated_skill_activations`
  rows naming the eleven builtins that were not carried over or their old
  names, and detaches those skills from `task_definitions.plan.skill` (the
  definition runs as its prompt; `office-pdf-charts` and `office-html-pdf` get
  `office-pdf`). Its down deletes the seeded rows; the dropped decisions and
  detached skills do not come back.

- **Migration 0326** renames `office-pdf`, `office-word`, `office-excel`,
  `office-powerpoint` and `office-design` in place (the same id, so the audit
  history stays) to `pdf`, `docx`, `xlsx`, `pptx` and `document-design`, and
  writes them and `execute` as the folders that read the design system at
  `/workspace/design/`, generated through `bff/skills/folder.ts` as 0278 was.
  An office's decision, a clone that kept the old name, every clone's
  `cloned_from`, a task definition's attached platform skill and a `/old`
  token in its prompt move to the new name. Where a row of the new name
  already exists the old one is dropped, so it applies twice. Its `DO` block
  raises unless the six folders are at their revision and no retired name is
  left. Its down gives the 0278 folders back under their old names.

- `platform_skill_audit` (0277): one row per write to a platform skill —
  `skill_id` (no FK, so a deleted skill keeps its history), `skill_name`,
  `action` (CHECK: `create`, `update`, `files`, `import`, `publish`,
  `unpublish`, `delete`), `revision`, `delivery`, `published`, `actor`,
  `actor_email`, `created_at`; index `(skill_id, created_at)`.
  `secure_platform_table`.

- `curated_skill_activations` (0046): one organization's decision about one
  OFFER — PK `(organization_id, skill_name)`, `enabled` boolean NOT NULL default
  false, updater columns. No row = no decision = **off**, because an offer is an
  offer and not an installation. `skill_name` is plain text and not an FK, so
  a decision naming a skill that is withdrawn is inert and survives if the
  skill returns. A `standard`
  skill consults none of this — a leftover row from when it was an offer is kept
  but not read, so promoting and then demoting returns the fleet to where it
  started rather than to a blank slate.

**Migration 0050** is `ADD COLUMN ... DEFAULT`, catalog-only in Postgres 11+, so
NOT NULL with a default needs no rewrite and no scan. It makes no
`grid_secure_*` call and is deliberately absent from `rls-coverage.spec.ts`'s
`BOUNDARY_MIGRATIONS`: 0047 secured the table, and adding a column does not move
one in or out of the boundary. Its `.down.sql` is safe but LOSSY in a way worth
reading before a rollback — published standard rows become ordinary offers, which
means they run for nobody until each organization switches them on, and nothing
records which rows were standard.

## design_systems / design_system_files (migration 0327, ADR-0219)

An office's own design system, for the whole office or for one project
([file-design-system.md](../design/file-design-system.md)). The brand default is
no row: it ships with the image as `platform-default`.

- `design_systems`: `id`, `organization_id`, `scope` (`organization` with no
  `project_id`, or `project` with one; CHECK), `project_id` (FK to
  `(projects.id, organization_id)`, ON DELETE CASCADE), `name` (1 to 120
  characters), `revision` (the compiled revision, 64 hex), `design` (the
  `design.json` object), `readme`, `created_by`, `updated_by`, `created_at`,
  `updated_at`. One office system per organization and one own system per
  project (partial unique indexes). `secure_table`.
- `design_system_files`: `(design_system_id, path)` primary key,
  `organization_id`, `content` bytea, `size` (equal to the content's length, at
  most 32 MiB), `sha256`. FK to `(design_systems.id, organization_id)`, ON
  DELETE CASCADE. Holds the office's own files (fonts, logos, templates) and the
  compiled `manifest.json` and `build/`, replaced on every save, so a run never
  compiles. The BFF holds a file to 16 MiB and a system's own files to 24 MiB.
  `secure_table`.

## skill_categories (migration 0089)

The skill categories — one table for both curators. `organization_id`
NULL is a platform skill category (read by every tenant, written through
**Platform → Skills**); set, it is that org's own category for the skills it
authors. `skills.category_id` and `platform_skills.category_id` reference it
`ON DELETE SET NULL`: removing a category never removes the skills on it, they
fall back to unsorted. Names are unique per owner (two partial unique indexes,
because Postgres treats NULLs as distinct); the `slug` marks the five seeded
platform categories (`oib`, `research`, `presentation`, `bim`, `synthesis`)
that builtin file offers resolve to at read time, so renaming a display name
never detaches them. Tenant predicate with a NULL arm —
`organization_id IS NULL OR organization_id = current_org()` — in
`rls-coverage.spec.ts`'s `BOUNDARY_MIGRATIONS`, plus three RESTRICTIVE
write-guard policies: the tenant role reads platform rows but writes only its
own org's (the helper installs one policy per table for every command, so the
split is stated explicitly).

---

## bff_job_queue (migration 0104, ADR-0079; each BFF job's record, ADR-0150)

The BFF's background work runs on Hatchet (ADR-0150): one `bff-job` run per
job, the kind in its input, fair across offices by a `GROUP_ROUND_ROBIN`
concurrency key on `input.organization_id` and ordered inside an office by run
priority ([`docs/deployment/hatchet.md`](../deployment/hatchet.md)). Hatchet
decides when a job runs and where; the row is what the run reads and leaves
behind (payload, attempts, holder, the wait before a retry), and every query on
it is in `apps/workspace/bff/jobs-queue/repository.ts`. Why the row and Hatchet
both hold a retry's wait and count attempts: ADR-0150, "The row and the run
after a failed attempt".

**`bff_job_lane_turns` (0104) is still there, and nothing on this tree reads
it.** It was the claim queue's lane order (`lane`, `last_claimed_at`), and it
has had no reader or writer here since ADR-0150 removed the claim SQL; only
`eraseLane` still deletes an organization's row. It stays because production's
running release is from before the move to Hatchet and claims through it: its
`workers/job-queue.js` joins the table and upserts into it on every claim. A
migration is applied before the new pods are ready and stays applied through a
rollback, so a drop now would break production's old pods during the rollout of
its first Hatchet release, and a rollback to the release before it. Drop it in
the release after production has cut over to Hatchet, together with the retired
claim queues ([the audit, "After production's cutover"](../audit/hatchet-use-2026-11.md#after-productions-cutover)).

Under the claim queue, one row was one job a `bff-jobs` replica
claimed and ran (project reindex, failed-ingestion rescan, the sort of a shelf's root
`root_sort`, ADR-0121; and, one step each,
IFC extraction `bim_extract`; the
retired research report filing `file_research_report` has no handler any more). The claim is SQL in
`apps/workspace/workers/job-queue.js` until ADR-0150 removed it, in the order
ADR-0076 proved for ingestion: the lane with the fewest live claims, then the
lane served longest ago (`bff_job_lane_turns`), then inside a
lane `priority` (0 interactive, 1 bulk), then oldest, with
`FOR UPDATE SKIP LOCKED`.

| Column | Type | Notes |
|--------|------|-------|
| `job_id` | uuid PK | Returned to the caller as the job's id. |
| `kind` | text | Shape-checked (`^[a-z][a-z0-9_]{0,63}$`); the kinds a worker knows live in `lib/jobs-queue/types.ts`, so a new kind is a code change. |
| `lane` | text | The organization id: the unit of fairness AND of tenancy. |
| `priority` | smallint | `0` interactive, `1` bulk (CHECK). |
| `payload` | jsonb | The job's whole state: what was asked and how far it got (a keyset cursor, the counts). Saved after every slice and read back by whichever worker claims it next. Holds the requester's identity, permissions and feature flags, never an access token. A `file_research_report` job carries the finished report itself (the backend forgets a run after a day), so it is the one payload that can be large. |
| `status` | text | `queued`, `claimed` or `dead` (CHECK). A finished job is **deleted**; a job that failed every attempt is `dead` and stays, with its reason, until `BFF_JOBS_DEAD_RETENTION_DAYS` after `dead_at`. When a row goes dead its `payload` is reduced to `runId`, `projectId`, `documentId` and `taskRunId` (`KEPT_PAYLOAD_KEYS`): the sweeps match a dead job by them, and nothing else of the report, requester or storage keys outlives the attempt. |
| `attempts` | integer | Claims spent. A drain or a cap gives a claim back without spending one. |
| `claimed_by`, `claimed_at`, `heartbeat_at` | text, timestamptz | A `claimed` row always has a holder and a heartbeat (CHECK). The holder is one attempt of a Hatchet run (`run/retry@worker`); a claim silent for `BFF_JOBS_STALE_SECONDS`, by the newer of `heartbeat_at` and `claimed_at`, is claimed again. |
| `not_before` | timestamptz | Migration 0104. A failed job is not claimed again before this: `BFF_JOBS_RETRY_BACKOFF_SECONDS` doubled per attempt, at most 15 minutes. NULL is no wait; a claim, a drain's release and a cap's release clear it. A slice that is not done saves its progress without spending an attempt (`attempts` back to 0) and, when it waits, sets `not_before` to the time it asked; its next run is triggered for then (`saveJobProgress`, `bff/jobs-queue/task-run.ts`). |
| `dead_at` | timestamptz | Migration 0104. Set when the row goes dead (CHECK `bff_job_queue_dead_stamped`: a dead row always has one), and what the retention counts from. |
| `created_at`, `last_error` | timestamptz, text | |

A document at `processing` remembers its job as `documents.metadata.bffJobId`,
which the sweep joins on. Migration 0103 lets `task_runs.filing_status` be
`queued` (a `file_research_report` job holds the report) and adds the partial
index `ix_task_runs_filing_queued`, which the retired filing sweep read.

Indexes: `(lane, priority, created_at)` over the rows that are not dead (the
claim's second step), `(heartbeat_at)` over claimed rows (the stale test and
the reaper) and `(dead_at)` over dead rows (the retention purge).

RLS: a tenant table whose predicate compares `lane` (not an
`organization_id` column) to `current_org()`, so a request enqueues and
reads only its own organization's jobs. The runner is cross-tenant by nature
and steps up to `app_platform` per transaction
(`workers/platform-scope.js`), as the purger and the scheduler do. KEDA no
longer counts this table: the `bff-jobs` tier scales on its Hatchet backlog in
`background-work-pg` (`hatchetBacklogQuery`, `deploy/pulumi/src/app/keda-scaling.ts`),
read by that cluster's own `keda_scaler` login. A database that ran the claim
queue may still carry the scaler's `grid_keda_scaler_count` policy
(`FOR SELECT TO keda_scaler USING (true)`, a policy a Pulumi Job created, never a
migration); it goes with the tables. `tenant_isolation` is untouched.

---

## root_sort_runs (migrations 0173, 0174, ADR-0121)

A person's run of sorting a shelf's root into its folders. The run is the
state: the BFF job `root_sort` advances the row a bounded slice at a time, and
the dialog only reads it and asks for the next step (apply, undo, cancel).
`status` walks `judging`, `grouping`, `ready`, `applying`, `applied`, then
`undoing` and `undone`; `cancelled` and `failed` end it. The lists the run keeps
(`document_ids`, `placements`, `kept_moves`, `moved_documents`, and the rest)
are JSONB and bounded by CHECK, at 5000 documents each. Ids and folder paths
only, never document content.

Unique partial index `root_sort_runs_one_in_work_per_shelf` on
`(organization_id, scope, project)` `WHERE status IN ('judging', 'grouping',
'applying', 'undoing')`: one run in work per shelf. A project run's
organization is the project's (composite foreign key); an Archiv run has no
project (CHECK). Tenant-secured by `secure_table` on `organization_id`.

`progress_done` (migration 0174) counts the items of the current step done so
far, written while a slice runs; `cursor` is what a slice commits when it ends.
Display only: it rises within a step (the write takes the GREATEST, conditioned
on the status and cursor the slice read), resets to 0 when an apply or undo
starts, and is never negative (CHECK).

## message_restricted_use (migration 0124)

A message id whose conversation drew on a folder with restricted access
(ADR-0093). Written by the SERVER, from one rule,
`conversation_restricted_use(organization, conversation)`: the
conversation has a `conversation_restricted_folders` row, or it is the thread
of a revision task whose document sits in another project than the task, or in
a folder of a project that has any custom-access or binned folder (a superset
of `folder-access.ts`'s restricted folders, for views that hold no clearance),
or a mark names it (marks are sticky: once a conversation answered yes and was
marked, it keeps answering yes).

- At admission, the BFF marks the id of the answer the turn writes
  (`answerMessageId`, `answer_message_id(conversation, turn)` on the agent's
  side) in the transaction that records the folder, and at turn start when the
  conversation already answers yes (`markAnswerRestrictedUse`,
  `lib/conversations/restricted-use-repository.ts`). Before the model reads
  anything, and whether or not the answer is ever persisted.

- `messages_mark_restricted_use` (`AFTER INSERT OR UPDATE OF content` on
  `messages`): a message written while its conversation answers yes. The
  record is written when the BFF admits restricted content into a turn, before
  the answer is persisted; a run's report, written into its message after the
  run, is marked by the update.
- `conversation_restricted_folders_mark_messages` (`AFTER INSERT` on
  `conversation_restricted_folders`): every message the conversation already
  holds, and the `message_id` of every vote naming it.
- `answer_feedback_mark_restricted_use` (`AFTER INSERT OR UPDATE` on
  `answer_feedback`): the vote's `message_id`, when the voted message's
  conversation or the one the vote names answers yes: a reason added by the
  client's ids, never the only one for an answer the server admitted content
  into.
- `task_runs_mark_revision_thread` (`AFTER INSERT OR UPDATE OF conversation_id,
  plan, kind, project_id` on `task_runs`), `documents_mark_revision_threads`
  (`AFTER UPDATE OF folder_id, project_id` on `documents`) and
  `project_folders_mark_revision_threads` (`AFTER INSERT OR UPDATE OF
  access_mode, deleted_at, project_id` on `project_folders`): a revision thread
  the change makes answer yes has every message it holds and every vote naming
  it marked (`mark_conversation_messages`), so it stays hidden after the
  document moves back, the folder opens or the thread is deleted.

`feedback_restricted_use(organization, message_id, conversation_id)` asks
the same of a vote at read time: marked, or either conversation answers yes.
`uuid_or_null(text)` casts a text id for an index lookup.

| Column | Type | Constraints | Notes |
|--------|------|-------------|-------|
| `organization_id` | `text` | NOT NULL, PK | RLS: `organization_id = current_org()` |
| `message_id` | `text` | NOT NULL, PK | `messages.id` as text, the form `answer_feedback.message_id` holds it in. No FK: the mark outlives the chat |
| `conversation_id` | `text` | NOT NULL | The conversation that answered yes when the mark was written, never a client's claim alone; `''` when unknown (marks read back from 0120's column). The rule asks it, which is what makes marks sticky. Index `message_restricted_use_conversation_idx` (`organization_id`, `conversation_id`) |
| `marked_at` | `timestamptz` | NOT NULL, `defaultNow()` | |

The runtime role `app_rw` may insert and select, and may neither update nor
delete: no tenant-path bug can lift a mark. Every cross-tenant reader of answer
feedback asks `feedback_restricted_use` of the vote
(`OUTSIDE_RESTRICTED_USE`), and the staff profiler withholds the title of a
conversation the rule answers yes for. 0123 backfilled every message of such a
conversation, the message id of every vote the rule answers yes for and of
every vote 0120 had marked, dropped 0120's column and trigger, and withdrew the
reports and lessons derived from marked messages, with the vectors of the
withdrawn lessons (below). Proven in
`lib/feedback/restricted-feedback.integration.spec.ts`.

0123 also adds `idx_task_runs_revision_conversation` on `task_runs`
(`organization_id`, `conversation_id`) `WHERE kind = 'revision'`, the lookup
behind judging a revision task's thread by its document's current folder, and
`idx_task_runs_revision_subject` (`organization_id`,
`uuid_or_null(plan->'subject'->>'documentId')`) `WHERE kind = 'revision'`,
the lookup by document the revision-thread triggers make.

---

## answer_feedback (migrations 0020, 0121, 0124)

Per-answer thumbs feedback (WS-7, click-dummy overhaul spec §1/§6). One row per
(user, assistant answer).

- Columns: `organization_id` (denormalized, scopes every query in SQL),
  `project_id` (nullable, **cascade FK** to `projects` so a purged project
  takes its feedback along), `conversation_id` (nullable plain text — no FK,
  the vote must not race the async conversation insert), `message_id` (the
  answer's id, `answer_message_id(conversation, turn)`, which the agent mints
  and persists the answer under; the persist is fail-soft and a turn that hands
  off, is refused or loses its conversation writes no `messages` row, so no
  FK), `user_id`, `verdict`
  (`up`/`down`), `reason` (nullable, fixed keys
  `inaccurate`/`too_slow`/`wrong_source`/`other`; down-votes only),
  `comment` (nullable free-text on a down-vote; migration 0052),
  `expected_answer` (nullable free-text on a down-vote: what a good answer
  would have contained; migration 0103, exported as the `expected_answer`
  column so a down-vote can become an answer-suite test case; the export's
  columns: [`answer-feedback-export.md`](../technical-reference/answer-feedback-export.md)),
  `lessons_holdout` (nullable boolean, migration 0069 — which arm of the
  platform-lessons experiment this turn was in; NULL when the holdout is off,
  which is the default, so those votes are excluded from the comparison rather
  than counted as treated),
  `created_at`/`updated_at`.
- Whether the answer drew on a folder with restricted access is not a column:
  every cross-tenant reader (`OUTSIDE_RESTRICTED_USE`) asks
  `feedback_restricted_use` of the vote, and the trigger
  `answer_feedback_mark_restricted_use` marks the vote's `message_id` in
  `message_restricted_use` when the answer is yes. The `message_id` and
  `conversation_id` are the client's: they can only add to that answer, and
  the question, the title and the topics a staff view shows are read through
  the voted message's own conversation. Migration 0121's `restricted_source`
  column and its trigger were folded into marks and dropped by 0123.
- Voting model (the simplest honest one): **re-vote = upsert** on the unique
  `(user_id, message_id)` index (`answer_feedback_user_message_uidx`);
  **toggle-off = delete** — no "retracted" tombstone state.
- `message_id` and `conversation_id` are what the client sent. Readers join the
  answer only within the vote's organization (`m.organization_id =
  f.organization_id`, `lib/feedback/turn-join.ts`) and take the conversation
  from the persisted answer when one exists. The vote path stores the answer
  row's conversation when it can see one.
- Part of conversation erasure, though no FK says so: `deleteConversationInOrg`
  deletes the votes whose `conversation_id` is the chat's, or whose `message_id`
  is one of its messages, in the same transaction as the conversation row
  (`comment` and `expected_answer` quote the chat). Votes on a purged project
  go through `project_id`'s cascade. `platform_lesson_reports.feedback_id` is
  left pointing at nothing, as after a retracted vote: the report keeps only
  the anonymised `canonical_summary`.
- Indexes: `answer_feedback_org_conversation_idx`
  (`organization_id`,`conversation_id`) serves the per-conversation hydration
  list; `answer_feedback_org_project_idx` (`organization_id`,`project_id`);
  `idx_answer_feedback_down_created` (partial, `verdict='down'`) serves the
  lesson pipeline's unprocessed-report anti-join;
  `idx_answer_feedback_holdout_created` (partial, arm assigned) serves the
  effectiveness read; and `idx_answer_feedback_created` (plain) serves the
  windowed platform-quality aggregates and the lesson vote-counter refresh,
  which were sequential scans before 0069.
  Schema: `apps/workspace/bff/db/schema/answer-feedback.ts`.

---

## citation_events

Citation-quality ledger written **only** by `POST /api/internal/citation-events`
(the backend emitter `packages/agent/src/agent/common/citation_events.py`) — the quality
sibling of the cost ledger (`llm_usage_events`) and the timing ledger
(`agent_profiler_spans`). Schema: `apps/workspace/bff/db/schema/citation-events.ts`;
migration `migrations/0025_citation_events.sql`.

**One row per `(turn_id, kind)`.** Every observed research turn writes exactly
one `turn_verified` baseline row — the denominator behind the platform
dashboard's clean rate — plus one row per defect detected on that turn. That
shape makes "turns observed" and "turns with defect X" both a plain `COUNT`
instead of a jsonb scan. A unique index on `(turn_id, kind)` makes a retried
flush idempotent.

| Column | Type | Notes |
|--------|------|-------|
| `id` | `uuid` | PK, `gen_random_uuid()` |
| `organization_id` | `text` | Nullable; no FK (ops data outlives tenants) |
| `conversation_id` | `text` | Client-side chat id; no FK, survives conversation deletion |
| `turn_id` | `text` | Shared with `agent_profiler_spans.turn_id` — links a defect to its execution timeline |
| `job_id` | `text` | Async deep-research job id, when the turn ran in a research worker |
| `agent` | `text` | `shallow` \| `deep` |
| `kind` | `text` | `turn_verified` \| `citations_removed` \| `quote_unverified` \| `answer_ungrounded` \| `registry_empty` \| `citation_fallback` \| `confidence_capped` |
| `severity` | `text` | `ok` \| `info` \| `warn` \| `error` — derived from `kind` on the backend, never caller-supplied |
| `count` | `integer` | Items the row covers (citations dropped, quotes unverified, …) |
| `reasons` | `jsonb` | Machine reason key → occurrences, e.g. `{"url_not_in_registry": 2}` |
| `detail` | `jsonb` | Coarse context: source/cited counts, origin+lane+tool mixes, and the failed citation `targets` (`{target, reason}`) |
| `created_at` | `timestamptz` | Default `now()` |

**No user content.** The ledger carries machine reason keys, counts, coarse
source labels (origin/lane/tool), and source *identities* (a URL or a
`file.pdf, p.12` document key) — never answer prose, never a quoted span, never
a retrieved passage. That is what makes it safe to browse cross-organization
from the platform tier.

Read by the platform-owner-only citation-health surface
(`apps/workspace/bff/citations/*`, `GET /api/platform/citation-health` and its
`/export` sibling).

**Two counting rules the readers must respect**, because both were violated and
produced a dashboard that contradicted itself:

- `*_not_in_registry` (`url_not_in_registry`, `citation_key_not_in_registry`)
  means the cited source was **not among the sources retrieval returned on that
  turn** — NOT that the platform does not hold it. A document sitting indexed in
  the base corpus produces exactly this reason when retrieval fails to surface
  it, so the reason alone never proves the model invented the citation. The
  service resolves the ambiguity by cross-checking the corpus
  (`missing-sources.ts`): held → an indexing fault (`sources_unretrievable`);
  held nowhere → invention (`citations_invented`). The two are mutually
  exclusive by construction.
- **Per-kind and per-target turn counts are not additive.** One turn commonly
  carries several kinds and several rejected targets, so summing them reports
  more turns than the window contains. Rollups take `count(distinct turn_id)`
  (`countTurnsForTargets` for a set of targets); the trend chart's stack counts
  *findings*, not turns, and is labelled as such.

---

## Collaboration tables (ADR-0032 · ADR-0034 · ADR-0035)

Added by migration `0027_collaboration.sql`. Requirements:
`docs/design/collaboration-sharing-and-inbox-spec.md`.

### resource_shares

The **one generic** table of resource-level access grants. Sharing is modelled as
*visibility + additive grants*: visibility is a blanket rule living on the shared
resource's own row (`conversations.visibility`), while individual `(person, role)`
records live here — because grants are the part that must be queried in **both**
directions: "who can reach R" (the authorization check) and "what has been shared
with P" (the inbox, the history list, the badge, on every render).

Grants are stored here rather than in WorkOS FGA — where *project* roles live —
precisely because that reverse lookup is FGA's expensive direction and it sits on
a render path. WorkOS stays authoritative for the **container**; this table is
authoritative for **resources inside** it (ADR-0032).

| Column | Type | Constraints | Notes |
|--------|------|-------------|-------|
| `id` | `uuid` | PK, `defaultRandom()` | |
| `organization_id` | `text` | NOT NULL | Tenant scope; never a cross-org grant |
| `resource_type` | `text` | NOT NULL | `conversation` today; exhaustive over the sharing registry |
| `resource_id` | `text` | NOT NULL | `text`, not `uuid`: shareable ids are heterogeneous (a conversation id is a client-generated string). No FK for the same reason — cascade cleanup is explicit |
| `subject_user_id` | `text` | NOT NULL | WorkOS user the grant is FOR |
| `role` | `text` | NOT NULL | `viewer` \| `collaborator` \| `owner`, weakest first |
| `granted_by` | `text` | NOT NULL | Actor, for the roster's "why" column |
| `created_at` / `updated_at` | `timestamptz` | NOT NULL, `defaultNow()` | |

Indexes: `uniq_resource_shares_resource_subject` (one grant per person per
resource — re-sharing upserts the role); `idx_resource_shares_org_subject`
(the reverse lookup this table exists for); `idx_resource_shares_resource`
(roster + purge).

### inbox_items

One **fixed frame plus a typed `payload`**, so a new notification kind costs a
registry entry and two translations — never a schema change and never a new
component (ADR-0035).

Three properties come from **one constraint**: the unique index on
`(recipient_user_id, group_key)` combined with an incrementing upsert gives
**grouping** (twenty new messages → one row, count 20), **deduplication**, and
**idempotency** (a retried emission is a no-op). Callers choose the behaviour via
the group key — `inboxGroupKey()` includes an anchor for per-occurrence rows and
omits it to collapse.

| Column | Type | Constraints | Notes |
|--------|------|-------------|-------|
| `id` | `uuid` | PK, `defaultRandom()` | |
| `organization_id` | `text` | NOT NULL | A user in two orgs has two inboxes; counts never mix |
| `recipient_user_id` | `text` | NOT NULL | WorkOS user this is FOR |
| `type` | `text` | NOT NULL | The item kind. **The list lives in `INBOX_ITEM_TYPES` (`apps/workspace/bff/db/schema/inbox.ts`) and is exhaustive over two registries by construction**, so it is not restated here — this row said four types long after there were eight. Today: the four collaboration ones, `storage.quota_warning`, `document.assigned_to_you`, `resource.ownership_taken` (a project admin took ownership of a resource the recipient owns, ADR-0032 amendment 2026-11-11; `actor_user_id` is the admin, `payload.subject` the resource's title), `task_run.completed` / `task_run.failed` / `task_run.waiting` (a task run ended, failed or stopped to ask; `job.*` until migration 0177, still read through `LEGACY_INBOX_TYPES` for one release), `document.review_requested` (ADR-0054, actionable), and `upload.completed` / `document.quarantined` / `document.release_requested` (ADR-0086; the last is the uploader asking for a release, one row per file and reviewer). `document.new_revision` (ADR-0054, ADR-0099) tells the followers of a document that a newer Fassung exists: `resource_type`/`resource_id` is the NEWER document, `anchor_id` the older document (a confirmed link) or the new version (a same-name upload), `payload.subject` the followed document, `payload.related` the newer one's name, `payload.excerpt` the first line of the change summary. A row about a mark (`annotation.*`) writes `payload.mentions` beside every `payload.excerpt`: whom the quoted text mentions, `[{targetId, display}]` as the mark kept them, `[]` for none, read back through the bounded mention schema. |
| `resource_type` / `resource_id` | `text` | NOT NULL | What it points AT — resolved through the sharing registry |
| `anchor_id` | `text` | | Exact spot inside the resource (a message id), for a deep link |
| `actor_user_id` | `text` | | Who caused it; NULL for system items |
| `group_key` | `text` | NOT NULL | Grouping / dedup / idempotency key (see above) |
| `actionable` | `boolean` | NOT NULL | Denormalized from the registry so the badge count is a plain indexed query. A type changing kind would need a backfill (accepted) |
| `count` | `integer` | NOT NULL, default `1` | Occurrences absorbed by grouping |
| `payload` | `jsonb` | NOT NULL, default `{}` | Display data only — never authoritative, never a source of access. **Wiped when an item goes inert** |
| `created_at` / `updated_at` | `timestamptz` | NOT NULL, `defaultNow()` | List orders by `updated_at`; grouping touches it |
| `read_at` / `resolved_at` / `archived_at` / `inert_at` | `timestamptz` | | Lifecycle. `inert_at` = target became unreachable: render redacted, never linked |

Indexes: `uniq_inbox_items_recipient_group`;
`idx_inbox_items_recipient_org_updated` (the list);
`idx_inbox_items_target` (inert-marking + cascade); `idx_inbox_items_created_at`
(retention prune); and the **partial** `idx_inbox_items_pending` — hand-written in
the migration and not declared in the schema file — matching the badge
predicate exactly (`archived_at IS NULL AND inert_at IS NULL AND (read_at IS NULL
OR (actionable AND resolved_at IS NULL))`). Keep the predicate and
`pendingPredicate()` in `lib/inbox/inbox-item-queries.ts` in step, or the badge silently
stops using its index.

### mention_requests

An outstanding request for a **named person's** input — the durable home of the
product's headline behaviour: someone tags a colleague and the agent deliberately
stays silent until they answer (ADR-0034).

Not the agent's in-process HITL future: that is loop-bound to whichever replica
runs the turn, built for seconds, and explicitly not durable across restarts
(ADR-0028). A mention waits days, for a specific person, across deploys and
devices.

**The thread-level "awaiting" state is DERIVED from these rows** — a conversation
awaits input iff an `open` row exists for it. One source of truth, so the thread
banner and the recipient's inbox cannot drift apart.

| Column | Type | Constraints | Notes |
|--------|------|-------------|-------|
| `id` | `uuid` | PK, `defaultRandom()` | |
| `organization_id` | `text` | NOT NULL | |
| `resource_type` / `resource_id` | `text` | NOT NULL | Generic from day one, so a second mention surface reuses this table |
| `anchor_id` | `text` | | The message id carrying the mention. Deliberately not an FK: an addressable anchor, not a relation |
| `requested_by` / `requested_of` | `text` | NOT NULL | Who asked / whose input is wanted |
| `note` | `text` | | The asker's question, carried into the recipient's inbox body |
| `status` | `text` | NOT NULL, default `'open'` | `open` \| `answered` \| `released` \| `void` |
| `resolution` | `text` | | `answered` \| `released` \| `void` |
| `resolved_by` / `resolved_at` | `text` / `timestamptz` | | Who closed it, when |
| `created_at` | `timestamptz` | NOT NULL, `defaultNow()` | |

Indexes: `idx_mention_requests_resource_status` (the derived banner state);
`idx_mention_requests_requested_of_status` (resolution on reply, reminders);
`idx_mention_requests_org_requested_by` ("what have I asked of others").

Writes only ever transition `open` rows, so the first close wins and a late one
is a no-op rather than rewriting history.

### conversation_reads

How far each participant has read a conversation — per **person**, server-side,
because with two people in a thread "unread" is no longer a property of one
browser. Backs the unread divider and the grouped activity item (which is cleared
by reading the thread, not by dismissing the notification).

Deliberately a single high-water mark per `(conversation, person)`, not
per-message receipts: it answers every question the product asks at a fraction of
the write volume.

| Column | Type | Constraints | Notes |
|--------|------|-------------|-------|
| `conversation_id` | `text` | NOT NULL, FK → `conversations.id` ON DELETE CASCADE | |
| `user_id` | `text` | NOT NULL | WorkOS user |
| `last_read_at` | `timestamptz` | NOT NULL, `defaultNow()` | Everything at/before this is read |
| `last_read_message_id` | `text` | | For a stable "new since here" divider |
| `updated_at` | `timestamptz` | NOT NULL, `defaultNow()` | |

Primary key: `conversation_reads_pk (conversation_id, user_id)`.

## `bim_models` / `bim_elements` (migrations 0034, 0036–0038, ADR-0045)

What an uploaded `.ifc` document turned out to contain.

### `bim_models`

One row per IFC document, unique on `document_id` — a model is not a separate
upload, it is what the document *is*, so deleting the document deletes the
model. Carries `organization_id` and the nullable `project_id` (org-wide Archiv
models have none), the extraction `status`
(`pending | extracting | ready | failed`, held by the CHECK
`bim_models_status_known` since migration 0222; the moves are
`BIM_MODEL_LIFECYCLE` in `bff/bim/types.ts`), the `run_id` of the extraction the
row waits for or last heard from (migration 0222: `start` writes a fresh one and
`complete` and `fail` match on it, so a run a newer one superseded changes
nothing), the declared `schema_version`, an
`index_file_id`, `digest_file_id` and `source_file_id` (migration 0309): the
full JSON index, the Markdown digest the model's document is read from and the
gzipped source, each a file of the file service, NULL while a run has not
landed, and a
`summary` jsonb holding the spatial tree, storeys, type counts, totals and the
validation findings.

Two columns exist purely so a large model can be answered quickly:

| column | migration | notes |
|---|---|---|
| `rule_inputs` | 0037 | The slice of the element set the OIB rule catalogue reads — six fields and thirteen property keys, pruned (`lib/bim/rule-inputs.ts`) and written in the same transaction as the elements. A compliance run reads one column of one row instead of 50 000 wide rows: measured 1 409 → 219 bytes per element, and ~580 ms → ~55 ms of driver JSON parsing on the event loop. Versioned; a projection written before a key was added is a miss, not a wrong verdict. |
| `search_keys_indexed` | 0038 | Whether every element of this model has `bim_elements.search_keys` written, and the GIN pre-filter may therefore be used against it. `DEFAULT false` so a model extracted by an older image during a rolling deploy is answered by the unnest alone — slow, and right. |
| `bounds_read` | 0307 | Whether this model's element boxes (`bim_elements.bounds`) have been read. `DEFAULT false`: a model read before 0307, or by an older image, gets them from its stored source the first time a view on it is framed (`lib/bim/model-bounds.ts`). |

### `bim_elements`

One row per element (wall, door, room). Identifying attributes are columns so
they can be indexed and grouped; property sets, quantities, materials and
classifications are `jsonb`, because their keys are chosen by whichever
application exported the model and cannot be columns. Indexed on
`(model_id, express_id)` (unique), `(model_id, ifc_type, express_id)`,
`(model_id, storey_name)`, `(model_id, global_id)`, and
`gin (search_keys jsonb_ops)`.

`bounds` (0307) is the element's box in IFC world metres, `[min x, min y, min z,
max x, max y, max z]`, read from the geometry kernel the viewer draws with
(`lib/bim/element-bounds.ts`). `NULL` for an element without a shape, and for
every element while the model's `bounds_read` is false. The server frames a
view that names elements without a camera on these boxes
([`document-annotations.md`](../architecture/document-annotations.md)).

`express_id` is the third column of the type index (0039) so that it satisfies
the element list's `ORDER BY ifc_type, express_id` outright — with only
`(model_id, ifc_type)` a page could be produced only by reading a whole type
group and sorting it, which with a `jsonb_each` predicate in the WHERE means
unnesting tens of thousands of elements to return twenty-five (1 277 ms → 3 ms
measured on a 200 000-element model). It is the fast plan for a filter matching
MANY elements, where the GIN index below is the fast plan for one matching few;
`listBimElements` chooses between them.

`search_keys` (0038) is a flat, lowercased shadow of `properties` and
`quantities` — `{"p:firerating": ["rei 90"], "p:pset_wallcommon.firerating":
["rei 90"], "q:width": ["0.9"]}` — where `p:`/`q:` separate properties from
quantities, the bare key answers "any set" and the dotted key answers a
set-qualified filter. It exists because the real predicate is a correlated
`EXISTS (jsonb_each(properties) … lower(…) = lower(…))` that nothing can index,
so a filtered query used to unnest every row of the model. It is a **necessary
pre-filter, never the answer**: the exact unnest still decides, so an extra key
costs speed rather than correctness, and a missing one is prevented by
`search_keys_indexed` rather than tolerated.

`jsonb_ops`, not `jsonb_path_ops`: the pre-filter needs key-existence (`?`) as
well as containment (`@>`), and `jsonb_path_ops` supports only the latter. The
original `gin (properties jsonb_path_ops)` index from 0034 was never usable by
any query the layer emits and was dropped in 0036.

Deliberately **no** `organization_id`: the parent model's column is the truth
and the RLS policy joins it, per the child-table rule in ADR-0041. The join is
asserted against a live Postgres in `src/lib/bim/query.integration.spec.ts`,
which runs under `task db:test:rls`. The write path is asserted against the
TypeScript `buildSearchKeys` in `query.search-keys.integration.spec.ts`. No spec
asserts that 0038's SQL backfill agrees with it: a spec may not read the
migration's SQL, so that agreement is unverified.

### `bim_check_confirmations`

A human verdict on a rule the OIB catalogue (`lib/bim/rules.ts`) could not
settle — an architect reading a plan, or knowing that `F 90` is load-bearing 90
minutes even though the checker refused to score it.

| column | notes |
|---|---|
| `rule_id` | Catalogue rule id. **Not** a foreign key: the catalogue is code, and a renamed or retired rule must not take a signed confirmation down with it. |
| `model_id` | The revision the person actually looked at. This is the point of the table: a later revision leaves the confirmation in place but visibly **stale**, so a signature cannot outlive the drawing it was made about. |
| `confirmed_by` | Taken from the session, never from the request body. |
| `note` | Why they are confident; shown verbatim beside the verdict. |

Unique on `(organization_id, project_id, rule_id)` — a rule has exactly one
current human verdict, and re-confirming replaces it rather than growing a
history nobody reads. RLS: `organization_id = current_org()` plus a
project-ownership `EXISTS`.

---

## platform_lessons / platform_lesson_reports / platform_lesson_events (migrations 0068, 0069, 0070, 0120)

The fleet-wide lesson register distilled from answer feedback
(`docs/architecture/platform-failure-learning.md`). **Global — no
`organization_id` on any of the three**, which is both the point (one lesson
reaches every tenant) and the anonymization boundary.

- Secured with `secure_platform_table`, then **tightened past the
  platform-table norm**: 0068 REVOKES even the tenant role's SELECT. Nothing
  tenant-facing queries them (the injected digest is built under the platform
  role behind an internal route) and a `candidate` lesson is exactly the text
  the auditor model flagged as possibly identifying. Pinned by
  `tenant-isolation.integration.spec.ts`.
- `platform_lessons`: the injectable `content`, `category`, lifecycle
  `status` (`candidate`/`active`/`retired`), `report_count`/`org_count`,
  `root_cause_status` (the bandage marker), `helpful_votes`/`harmful_votes`
  (0069 — a temporal correlation, not attribution), and the semantic vector
  (`embedding real[]` + `embedding_model` fingerprint + `embedded_at`, 0069).
  CHECK constraints pin every vocabulary; a partial UNIQUE index on
  German-normalized content over non-retired rows is the duplicate backstop.
- `platform_lesson_reports`: provenance, one row per processed down-vote.
  `feedback_id` is UNIQUE (the pipeline's idempotency key) and deliberately
  carries **no FK** — a user retracting their vote must not erase the
  provenance of a lesson already distilled from it. `org_hash` is sha256 of
  the WorkOS org id: enough to count distinct organizations, nothing more.
- Migration 0120 changes rows only. It withdraws what a sweep took from a vote
  on a conversation with a `conversation_restricted_folders` row before the
  sweep stopped reading those (`OUTSIDE_RESTRICTED_USE`): such a report keeps
  its row without its `canonical_summary`, and a lesson CREATED from one gets
  a withdrawal note as its `content` and, if it was live, is retired
  (`retired_reason = 'restricted_source'`, one `retired` event). Its down
  migration cannot bring the text back. Migration 0124 does the same for every
  report whose vote's message is marked (`message_restricted_use`), whatever
  conversation the vote named, clears `embedding`, `embedding_model` and
  `embedded_at` of every withdrawn lesson, 0119's included, and removes
  `previousContent` from their events (`previousContentWithdrawn: true`).
- `platform_lesson_events`: append-only trail of every transition, whether the
  actor was the pipeline (`system:distiller`) or a platform owner. 0070 adds
  the action `flagged_ineffective`: the sweep's per-lesson effectiveness
  verdict, recorded once per activation when reports keep LINKING to an
  already-active lesson (the shared-clock vote counters cannot indict one
  lesson; recurrence under treatment can). The mirror rule auto-retires an
  active lesson whose `root_cause_status` has been `addressed` for a quiet
  period with zero recurrences — the ordinary `retired` action with
  `detail.automatic = true`.
- Migration 0069 also adds `cosine_similarity(real[], real[])` — a
  set-based IMMUTABLE SQL function — plus the same vector columns and
  `recall_count` on `project_memory`. See
  `docs/architecture/semantic-notes.md` for why the vector is a column rather
  than a second store, and where that stops being the right call.
  Schema: `apps/workspace/bff/db/schema/platform-lessons.ts`.

## knowledge_records / knowledge_revisions / knowledge_*_revisions / knowledge_checks (migration 0202, ADR-0163)

Base knowledge: one set of tables for the platform (`organization_id` NULL) and
every office. `owner_key` (`coalesce(organization_id, '')`, generated) is the
owner every composite foreign key carries, so a row never points at another
owner's.

| Table | What a row is | Rules the database holds |
|---|---|---|
| `knowledge_records` | A work, an edition or a copy (`type`), with `head_revision_id` (the confirmed revision; NULL while proposed) and, for an office copy, its office shelf `document_id` | One entry per document (`knowledge_records_document_type_key` on `(document_id, type)`); a platform row names no office document (`knowledge_records_document_is_office`); only `head_revision_id` changes (`knowledge_records_head_only`); the document's delete cascades |
| `knowledge_revisions` | One version of a record's values: who, when, `provenance` (`reading`, `person`, `agent`) | Append-only (`knowledge_append_only`); goes only with its record |
| `knowledge_work_revisions` | `kind` (`statute`, `technical_standard`, `guideline`, `commentary`, `authority_directive`), title, `identifiers` (`designation`, indexed; and the work's ids at its source by scheme, any scheme a source record declares (`^[a-z][a-z0-9_]{0,39}$`, at most eight; `eli` a URL ending with `/`), read into the turn's `sourceRefs`), `territory_ids`, issuer, `addressees` | Append-only |
| `knowledge_edition_revisions` | The edition's `label`, `issued_on`, `in_force_from`/`to`, `outline`, `transition` (0206), `applies_when` (0221, ADR-0178): its scope, a boolean `decision_table.v1` over the building facts, null for every building, and `scope_terms` (0348): the words people use for the buildings of that scope, such as "Hochhaus", which a question names it by | Append-only; dates ordered; `applies_when` is an object or null |
| `knowledge_manifestation_revisions` | The copy: `form`, `language`, `text_status`, `licence_class` (`public_open`, `public_restricted`, `licensed`), `terms` (the office's statements and quote cap), `sha256` | Append-only; `licensed` only on an office row (`knowledge_manifestation_revisions_licensed_is_office`) |
| `knowledge_checks` | That somebody checked a work, edition or copy is still in force, and the `result` | Append-only; target and owner checked by trigger (`knowledge_refuse_cross_owner`) |

RLS: an office reads its own rows and, since 0205, a platform row only as below;
writes are its own rows only (restrictive guards). `scripts/rls-test-db.sh`
verifies 0202 and its down; `bff/base-knowledge/store/repository.integration.spec.ts`
proves isolation with a positive control.

## The platform's base knowledge (migration 0205, ADR-0165)

The same records with `organization_id` NULL. `knowledge_records.country_id`
(platform rows only, ISO 3166-1) is what an office is entitled to;
`knowledge_revisions.change_request_id` is required on a platform revision and
refused on an office one; `knowledge_manifestation_revisions.corpus_file` names a
platform text's base-corpus file and `sha256` the bytes it was proposed with,
which the kit (KC-1) and the indexing job hold the corpus to. `type` widens to `territory` and `authority`,
platform only.

| Table | What a row is | Rules the database holds |
|---|---|---|
| `knowledge_territory_revisions` | A territory: `kind`, `name`, `parents` (0219: `[{id, validFrom?, validTo?}]`, nearest first, half-open; `parent_ids` and `dated_parents` are written beside it for older builds until a contract migration drops them), `aliases`, `valid_from`/`to` | Append-only; platform only |
| `knowledge_authority_revisions` | An authority: `name`, `function_codes`, `seat_territory_id`, `competence_territory_ids` (at least one), `identifiers` | Append-only; platform only |
| `knowledge_change_requests` | One country's proposed change: `status` (`draft` → `submitted` → `approved`/`rejected` → `published` → `rolled_back`), `base_release_seq` | Platform-private (`secure_table(…, 'false')`); a platform revision goes only into a draft (`knowledge_revision_into_draft`) |
| `knowledge_change_requests` (0212 columns) | `origin` (`operator`, `monitor`), and for a monitor's request `source_record_id` and `monitor_finding` (previous and current state, terms changed, `needs[]`) | At most one open (draft, submitted, approved) monitor request per source |
| `knowledge_review_decisions` | A verdict (`accepted`, `edited`, `rejected`) on one claim (`claim_path`) of one revision; `source_checked` when the reviewer checked the cited capture, or the manifestation's text, against its source (0209, 0224) | Insert-only; names a revision of its own request |
| `knowledge_citation_captures` | A page a platform record cites, as captured into a draft change request (0209, ADR-0170): `fetched` through a configured source (`source_id`) or `operator_supplied`; for a fetch, what it went through at fetch time (0224): `source_origin` (`built_in`, `released`, `draft`; NULL on rows stored before) and `source_revision_id` (the source record's revision, for the last two); the bytes' `sha256` and `byte_size`, the `text` KC-6 checks quotes against, `retrieved_at`, `created_by`, `via_client` | Platform-private; insert-only; into a draft only; an approval waits while a revision cites a capture that does not count as fetched (`knowledge_capture_counts_as_fetched`: operator-supplied, or fetched through anything but a built-in source or a source revision released before the fetch by a request two people saw, and not rolled back since) and no verdict marked it `source_checked`; a fetch without a `source_origin` (an older build's) counts only if no record ever configured its source; the revision's author's own `source_checked` verdict is refused |
| `knowledge_source_revisions` | A public source as a platform record (0212, ADR-0174): `config` (the record as `public_sources.source.Source` reads it, fixtures inline), and what the database decides on lifted out: `hosts` (exact names), `data_flow` (`public_only`, `site_keyed`), `monitor_kind`, `monitor_interval_hours`, `protocol`, `format` (no CHECK since 0219: their one list is `ACCESS_TYPES` and `ENGINES` in `packages/public-sources`, generated into `shared/vocabularies.generated.ts` and held by the record's schema on every write), `licence` | Platform-private; insert-only. A published source's hosts are active; a draft's are usable by its own open request for 24 hours (read from these rows, never kept beside them) |
| `knowledge_source_credentials` | A source's key, write-only: Vault object id or a local AES-GCM envelope bound to the platform organization and the row id, `key_hint` (last four), who set it and how they said yes (0212) | Platform-private; one active (`replaced_at` NULL) per source; only a source record holds one |
| `knowledge_source_monitor_states` | What a source's monitor saw last: `checked_at`, `ok_at`, `failure`, `etag`, `sha256`, `version`, `terms_sha256` (0212) | Platform-private; one row per source, updated by the `source-monitor` sweep |
| `knowledge_golden_case_revisions` | A golden case as a platform record (0228, ADR-0165 amendment): `question`, `language` (BCP 47), and as jsonb `context` (the site's territory, project facts, a reference day), `expected` (values, the edition with its role, citations) and `must_not`, with `tags` | Append-only; platform rows only (`organization_id` NULL by CHECK), so no tenant reads one |
| `knowledge_golden_runs` | One run of a country's golden cases: `country_id`, `change_request_id` (NULL for the released cases), `asked_in` (the organization the questions were asked in), `started_by`, `release_seq` (the country's newest stable release at the start), `finished_at` (0228) | Platform-private |
| `knowledge_golden_run_cases` | One case of a run at the revision it was read: `ask_id` and `conversation_id` once asked, then `passed` with `result` (checks, scores, seconds, cost, trace id) or `failure` once settled (0228) | Platform-private; asked before settled, a verdict or a failure and never both, one case per conversation (CHECKs and a unique index) |
| `knowledge_approvals` | A person's yes (`role`, `decision_source` `app`/`elicitation`) | Insert-only; only on a submitted request; never by an author of one of its revisions (`knowledge_approval_four_eyes`); none, alone or not, while `knowledge_sources_unchecked` holds: a revision cites a capture that does not count as fetched, or (0224) a manifestation names a text that does not (`knowledge_text_counts_as_fetched`: `provenance.text.origin` is not `url`, the revision no longer names the fetched file and hash, or the fetch went through a source that `knowledge_source_reviewed` does not accept: a draft's own, or one released by one person alone and not yet confirmed), and nobody but its author and its uploader marked a verdict on it `source_checked` |
| `knowledge_release_moves` | A publish or rollback of one record on `preview` or `stable`, `from`/`to` revision, who, how they said yes | Insert-only; a publish only of an approved request's own revision; a platform head moves only to where the newest stable move points (`knowledge_platform_head_follows_release`), and a platform record is born without a head |
| `knowledge_index_runs` | The indexing of one published text: `requested`, `queued`, or `failed` with `failure`; `handed_at` once it handed the text to the corpus, so a retry does not ingest it again | Platform-private |
| `organization_countries` | A country the platform entitled an office to (`entitled_by`, `decision_source`) | The office reads its own rows; only the platform writes (restrictive guards `false`) |

Reads: an office reads a platform record once it has a head and its country is
one the office is entitled to (`country_id IN (SELECT
knowledge_entitled_countries())`: its home country, an `organization_countries`
row, or `EU` while a member) or a released platform relation reaches it from
one it may read (`id IN (SELECT knowledge_reached_ids())`). Each is one set per
subplan since 0236; 0211's per-row `knowledge_country_entitled` and
`knowledge_reached_by_relation` stay defined as their oracles. A platform
revision or body is readable once `knowledge_revision_released(revision_id)`
(ever released to stable) and its record is. All of these functions are
`SECURITY DEFINER`. `scripts/rls-test-db.sh`
verifies 0205's triggers and its down;
`bff/base-knowledge/platform/platform.integration.spec.ts` proves entitlement,
rollback and the guards with positive controls.
