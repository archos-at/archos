# Backfills: registered, run by the deploy

A stored-data rewrite that a migration cannot do in one transaction (a rename
that must wait until every writer is switched, a Qdrant payload copy) is a
**registered backfill**. The deploy runs every one of them whenever the app or
the backfills change; nobody runs one with `kubectl exec`.

## Register one

One directory under [`apps/workspace/backfills/`](../../apps/workspace/backfills/)
per backfill, named in lower-case words joined by hyphens, with a
`backfill.json` whose first line carries the expiry marker
(`check_legacy_expiry` reads it there, and the loader refuses any other
first line):

```json
{"expires": "drop after release YYYY-Www",
  "kind": "sql",
  "phase": "after-switch",
  "dryRun": "dry-run.sql",
  "apply": "apply.sql"
}
```

| Field | Values |
|---|---|
| `kind` | `sql`: two files beside the manifest. `dryRun` returns one row per store, `store` and `rows`, read-only. `apply` rewrites, as the database owner, outside a transaction (a `DO` block may `COMMIT` per batch). `qdrant`: `command`, the dry run's argv in the backend image (the repository is under `/app`); `command --apply` writes; `command --check` is a dry run that exits 1 while anything is left. `backend`: the same three commands, for a rewrite that needs what only the app database knows (a document's id): the container also gets the backend's metadata database (`SUMMARY_DB`) and its BFF credentials (`FRONTEND_INTERNAL_URL`, `INTERNAL_API_TOKEN`), so it asks the BFF's internal routes, and the file service's address with the web app's token to it (`FILES_URL`, `FILES_TOKEN`: a backfill may adopt objects of the store, which the agent's token may not). Such a route ships with the release it serves, so a `backend` backfill runs `after-switch`. |
| `phase` | `before-readers`: after the migrations and before any workload that reads Postgres or Qdrant rolls out, for a copy the new readers need. `after-switch`: once every app Deployment and StatefulSet has rolled out, for a rewrite of what the old writers still wrote (the stored-name renames). |
| `database` | `sql` only, optional. `app` (the default): the app database, as the owner the migrate Job uses. `jobs`: the Python backend's database, as its direct connection (`LISTEN_DB_URL`), the role that created its tables; a `jobs` backfill skips a table the backend has not created yet. |
| `expires` | `drop after release YYYY-Www`: the contract deletes the directory with the legacy readers. |

Every backfill is idempotent: on dev and prod every registered backfill runs on
every deploy that moves the backend or frontend image or a backfill, and almost
every run finds 0.

## What the deploy does

Pulumi creates one Job per phase that has a backfill
(`deploy/pulumi/src/app/backfills.ts`), `app-backfill-before` and
`app-backfill-after`, on both projects. Each registered backfill is one init
container, in name order, so they run one after another:

- **SQL** in `postgres:17-alpine`, as the owner the migrate Job uses
  (`APP_MIGRATION_DATABASE_URL`), or for `"database": "jobs"` as the backend's
  direct connection under the same variable name, with `statement_timeout=0` and
  `lock_timeout=30s`, through [`run-sql.sh`](../../apps/workspace/backfills/run-sql.sh):
  dry run, apply, dry run again.
- **Qdrant** in the backend image with `QDRANT_URL` and `QDRANT_API_KEY`:
  `command`, `command --apply`, `command --check`. Its pods carry
  `app.kubernetes.io/name: app-backfill`, which the Qdrant network policy admits.
- **Backend** the same way, with the backend's own values of `BACKEND_BACKFILL_ENV`
  (`deploy/pulumi/src/app/backfills.ts`): Qdrant, `SUMMARY_DB`, the BFF credentials, `FILES_URL` and `FILES_TOKEN`.
  The frontend admits it through `allow-same-namespace`, the file service through `files-callers-only`.

The Job runs again whenever the backend or frontend image (its
`deploy/app-images` annotation) or a registered backfill changes. Staging pins
images by digest, so a deploy that rebuilt neither app image skips it. Pulumi awaits it (65 minutes at most; `activeDeadlineSeconds` 60
minutes). A count above 0 after the apply fails the container, the Job (one
retry), and so the deploy: a failed `before-readers` backfill stops the rollout
before any new reader starts; a failed `after-switch` one leaves the release
rolled out and the deploy red.

Each run logs JSON lines, which reach PostHog Logs through the log shipper. The
shipper keeps every line of an `app-backfill-*` pod; it samples other info lines
at 10%:

```json
{"event":"backfill.count","backfill":"agent-document-namespace","phase":"after-switch","store":"permit_records.file_name","before":185,"written":185,"after":0}
{"event":"backfill.done","backfill":"agent-document-namespace","phase":"after-switch","before":185,"written":185,"after":0}
```

A Qdrant backfill logs one `backfill.count` line per collection and step, with
`mode` `dry-run`, `apply` or `check`, in the same compact JSON, so one search for
`"event":"backfill.` finds every line. `backfill.failed` names what was left.

## What CI checks

- `scripts/rls-test-db.sh` runs every registered SQL backfill twice through
  `run-sql.sh` against the migrated schema with every suite's rows: each ends at
  0, and the second run writes nothing. A backfill whose suite seeds legacy rows
  also runs against them, and its first run must write.
- `packages/knowledge-layer/tests/test_registered_qdrant_backfills.py` fails
  while a `qdrant` backfill is registered without a test there that runs its
  three steps twice against a real Qdrant, with legacy points, and checks that
  `--check` fails while one is left; none is registered today.
  `test_registered_backend_backfills.py` does the same for every `backend` one,
  with a legacy metadata row, a legacy point and a stand-in BFF, and checks that
  a refused BFF call stops it.
- `deploy/pulumi/index-backfills.spec.ts`: the order above, the owner
  credential, one container per registered backfill, and that a failure is
  awaited.
