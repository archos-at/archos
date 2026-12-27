# Database schema

The tables, their columns, constraints and relations are the Drizzle schema in
`apps/workspace/bff/db/schema/` and the migrations in
`apps/workspace/migrations/`. Read them there: a table's reason is in the ADR its
migration names. This page holds only what that code cannot say.

Every table of `app` sits inside a row-level-security boundary (ADR-0041): the
application connects as `app_rw`, and a query that loses its `organization_id`
filter returns nothing. A new table needs one `secure_table()` line in its
migration.

## Which database holds a table

One Postgres server holds the three databases below; the file service, Langfuse and the SeaweedFS filer keep
separate ones beside them. A table you cannot find in `app` is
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
the default is `app`).
