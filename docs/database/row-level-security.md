# Row-level security in `app`

Postgres enforces tenant isolation underneath the application, so a repository
that forgets `WHERE organization_id = …` returns **no rows** instead of another
tenant's. Rationale and the boundary's limits: **[ADR-0041](../adr/0041-row-level-security-for-tenant-isolation.md)**.

This page is the working reference: what to do when you add a table, what to do
when something returns nothing, and how to run it locally.

---

## The shape of it

```
getUserSession()          ← the one funnel every authenticated path passes through
    │                       publishes { organizationId, userId } into AsyncLocalStorage
    ▼
lib/db (the chokepoint)   ← wraps client.unsafe() and client.begin(), the only two
    │                       ways drizzle reaches Postgres. Applies the settings to
    │                       every statement, inside its own transaction.
    ▼
Postgres as app_rw   ← one policy per table:
                            organization_id = current_setting('grid.organization_id')
```

No repository changed. No query changed. A query with no context throws
`MissingTenantContextError` before it is sent, and would match zero rows if it
somehow were.

### The three roles

| Role | Who uses it | RLS | May do |
|---|---|---|---|
| the table owner (`aiq`) | drizzle migrations | **exempt** (owner) | DDL + DML |
| `app_rw` | BFF, bff-jobs, purger | **enforced** | DML on granted tables |
| `app_platform` | deliberate cross-tenant work | **bypassed** | DML on granted tables |

The owner is exempt deliberately: with `FORCE ROW LEVEL SECURITY` a migration
that backfills data would silently update zero rows and report success.

A fourth login exists on clusters deployed by Pulumi and is not an application
role: `keda_scaler`. The worker tiers scale on Hatchet's backlog (ADR-0150), so
the login that counts it lives on the background-work cluster
(`background-work-pg`), with SELECT on the few columns of Hatchet's queue
tables the count reads (`backgroundWorkGrantsSql`,
`deploy/pulumi/src/data/background-work-pg.ts`) and no tenant table at all. On
the app cluster the `keda_scaler` role and the extra `FOR SELECT` policy it had
on `bff_job_queue` are what the claim queues left behind, kept until the
cutover drains them ([`docs/deployment/hatchet.md`](../deployment/hatchet.md)).
Nothing in Pulumi grants them any more.

`app_platform` is `NOLOGIN`. It is reached only by `SET LOCAL ROLE`, which
means a cross-tenant read shows up as `current_user` in `pg_stat_activity` and
the query log. Role attributes are not inherited, so `app_rw`'s membership
grants nothing until it explicitly steps up.

---

## Adding a table

Two lines, and the build tells you if you forget.

1. Declare it in `src/lib/db/schema/` as usual.
2. In the same migration that creates it, put it inside the boundary:

```sql
-- Tenant data: the row carries its own organization.
SELECT secure_table('my_table', 'organization_id = current_org()');

-- A child table with no organization_id: resolve through the parent.
SELECT secure_table('my_child_table',
  'EXISTS (SELECT 1 FROM projects p WHERE p.id = project_id AND p.organization_id = current_org())');

-- Platform-wide configuration: every tenant reads it, only the platform writes it.
SELECT secure_platform_table('my_platform_table');
```

`secure_table` enables RLS, installs the single `tenant_isolation`
policy and grants DML — three statements that must agree, so they are one call.

If you skip it, `rls-coverage.spec.ts` fails by name:

```
These tables are outside the tenant boundary. Add a secure_table() line
for each one to a migration: expected [ 'my_table' ] to deeply equal []
```

There is deliberately **no `ALTER DEFAULT PRIVILEGES`**. An unsecured table is
not readable-by-everyone; it is not readable at all, and you get
`permission denied for table my_table`. The safe default is worth the line.

> **One policy per table.** Two permissive policies OR together, so a second one
> silently *widens* the first. The coverage spec asserts exactly one.

> **`secure_table` grants DML again.** Calling it on a table that revoked a
> privilege gives the privilege back: re-run the `REVOKE` after it (0269 does
> for `message_restricted_use`).

### Rows one person reads

Some rows belong to a person inside the organization, and their policy adds
that person to the organization's predicate (ADR-0193):

| Rows | Who reads them | Migration |
|---|---|---|
| „Meine Ablage“: `documents` and `project_folders` with `owner_user_id`, their versions and search rows | the owner | 0263 |
| a chat without a project (`conversations.project_id IS NULL`), and since 0308 a private one in a project (`visibility = 'private'`), and what hangs on it: `messages`, `conversation_reads`, `conversation_restricted_folders`, `conversation_source_projects`, `message_restricted_use`, `answer_contexts`, `agent_asks`, `answer_feedback`, and its own attachments (`documents`, `upload_batches` of scope `session`) | its creator, a person with a grant on it in `resource_shares` | 0269, 0308 |
| `personal_memory` | its person | 0229 |

A context with no person (`app.user_id` empty) reads none of these, unless it
names itself a system reader: `withSystemReader(organizationId, reader, …)`
with a reader from `SYSTEM_READERS` (`bff/db/tenant-context.ts`), which sets
`app.system_reader` only when no person is in the context. An internal route
the agent host calls, a job or a sweep that has to act for such a row names
its reader; one that acts for a verified person passes that person's
`userId` instead, which reads no more than they may. Inside a person's
request `withSystemReader` keeps the person; an action that person was
authorized for and that must reach every chat of a project, not only theirs,
runs as its reader in place of them with `withSystemReaderInsteadOfPerson`,
after the authorization (purging a folder from the bin now, a member leaving a
project, deleting a project; 0308).

A legal hold is asked of `legal_hold_blocks`, which reads past these policies
(SECURITY DEFINER) within the organization it is asked about, and refuses a
tenant context that asks about another. A hold has to fail closed whoever asks:
run as its caller, it answered „not held“ for a private chat the caller cannot
read (0308). A child table asks
`personal_conversation_hidden(conversation_id)` or `personal_document_hidden(document_id)`,
SECURITY DEFINER functions that read past the parent's policy.

A hidden row reads as missing, so code that treats a missing row as „new“ or
„unrestricted“ asks `personalConversationHidden` (`bff/conversations/repository.ts`)
before it does: the turn's audience (`readConversationAudience`), the scope of
a turn (`collection-scope-request.ts`), the egress checks
(`personalShelfUseOf`, `drewOnOtherProjects`) and the memory check
(`requireConversationKeepsMemory`) refuse instead.

### Append-only tables

Refuse changes with a trigger, and refuse DELETE to the runtime role with a
privilege, not with `current_user`. `grid_document_quarantine_decisions_guard`
(0119) lets only `grid_app_platform` delete by testing `current_user`, and that
works because the table has no foreign keys. A foreign-key cascade runs as the
owner of the table it cascades into, so on a table with an FK from `projects`
the same test sees the owner during a project purge and refuses it (checked on
PostgreSQL 16, 2026-10-22). On such a table, `REVOKE DELETE … FROM app_rw`
(the owner's cascades and the platform role's sweeps keep working) and let the
trigger refuse UPDATE only.

A delete guard may still ask about the PARENT. Inside the cascade from a
deleted row, the child's `BEFORE DELETE` trigger no longer sees that row
(PostgreSQL 16, checked 2026-10-22). `inbound_mail_decisions` (0196) uses this:
a decision the audit trail has not taken yet is refused deletion while
`EXISTS (SELECT 1 FROM projects WHERE id = OLD.project_id)`, so a retention
sweep or a thread's cascade waits for the audit, and a project purge, which
deletes the project row first, still goes through. A trigger's refusal names
its rule with `RAISE … USING CONSTRAINT = '<name>'`; `psql` prints that name
only under `\set VERBOSITY verbose`, which is how `scripts/rls-test-db.sh`
asserts it.

---

## Writing code that touches the database

**Authenticated requests need nothing.** `getUserSession()` already published
the context — routes, server components and server actions alike.

**Everything else states its scope:**

```ts
import { withTenant, withPlatformAccess, withOptionalTenant } from '@/lib/db/tenant-context'

// One organization. For callers with no session (internal routes, workers).
await withTenant({ organizationId, userId }, () => repository.list(organizationId))

// Genuinely cross-tenant. The reason is required and shows up in review.
await withPlatformAccess('nightly retention sweep across all organizations', () => …)

// The column is nullable and this row may belong to no tenant.
await withOptionalTenant(organizationId, 'telemetry from a session with no org', () => …)
```

Internal routes must declare where their tenant comes from — it does not
compile otherwise:

```ts
// The handler parses the organization out of its payload and opens the scope:
export const POST = internalApiRoute('Label', handler, {
  tenancy: { fromPayload: 'body.organizationId' },
})

// …or the route genuinely serves no single tenant, and the factory opens an
// audited platform scope for it:
export const GET = internalApiRoute('Label', handler, {
  tenancy: { crossTenant: 'why this serves no single tenant' },
})
```

> **Await inside the scope.** `withTenant` awaits your callback for you, so
> `withTenant(scope, () => db.select().from(projects))` is correct — a drizzle
> query builder is lazy and would otherwise execute after the scope closed.

---

## When something returns nothing

Symptoms map to causes almost one-to-one.

| Symptom | Cause | Fix |
|---|---|---|
| `MissingTenantContextError` | Code path never established a scope | Wrap it in `withTenant` / `withPlatformAccess` |
| `permission denied for table X` | Table not in the boundary, or a tenant writing a `platform_*` table | Add `secure_table('X', …)`; platform writes go through `withPlatformAccess` |
| `new row violates row-level security policy` | The row's organization ≠ the active one | Usually correct behaviour — check which tenant you meant |
| Query returns `[]`, no error | Right context, wrong tenant — or a `NULL` `organization_id` row | `SELECT current_org();` inside the same transaction |
| A worker or internal route finds no personal chat or personal document it was sent | It runs with no person and names no system reader | `withSystemReader` with a reader from `SYSTEM_READERS`, or the verified person's `userId` ([Rows one person reads](#rows-one-person-reads)) |
| A worker goes quiet, ticks look healthy | Lost its `SET LOCAL ROLE` step-up | See `workers/platform-scope.js`; both workers have specs asserting it |

Confirm what the database thinks it is answering as:

```sql
BEGIN;
  SELECT set_config('grid.organization_id', 'org_123', true);
  SELECT current_user, current_org();
COMMIT;
```

---

## Running it locally

The unit-level guard needs no database:

```bash
cd apps/workspace && bun run test:specs ./bff/db/rls-coverage.spec.ts
```

The isolation suite needs a real Postgres, because the claim is that the
*database* refuses. It connects as `app_rw`; connecting as the owner would
pass every assertion while proving nothing.

```bash
task db:test:rls          # throwaway cluster, full migration chain, then the suites
```

The same cluster also runs the other suites whose claims are about SQL rather
than the boundary — the BIM query suites and the memory service's
consolidation suite (`memory-service.integration.spec.ts`). The list is
`scripts/rls-test-db-suites.txt`, one step and one spec per line, in the order
the script runs them; a new database-backed spec is added there, under the step
it belongs to (`integration-suite-coverage.spec.ts` fails one that is missing).

After the suites, the script checks single migrations, each with its down, on a
database of its own. A new section gets that database from `migrate_until <db>
<tag>` or `migrate_before <db> <tag>`, which clone a template the script
migrates once and only moves forward. Never write a loop that replays the
journal for one section: those replays were 90 of the run's 150 seconds before
the template replaced them, and the cost grew with every migration.

or against your own database:

```bash
export PGPASSWORD=...   # the password you gave app_rw
export TEST_DATABASE_URL="postgres://app_rw:$PGPASSWORD@localhost:5432/app"
bun run test:specs ./bff/db/tenant-isolation.integration.spec.ts
```

---

## Deploying

Migrations and runtime use **different credentials**:

| Variable | Role | Set on |
|---|---|---|
| `APP_DATABASE_URL` | `app_rw` | frontend, bff-jobs, purger |
| `APP_MIGRATION_DATABASE_URL` | the table owner (`aiq`) | the `migrate` service (compose) / the migration Job (Kubernetes) |

`drizzle.config.ts` prefers the migration URL and falls back to the runtime one,
so a local checkout pointed at a throwaway database still works with one
variable.

- **Compose** — `deploy/compose/init-db.sql` creates the roles, but ONLY when
  Postgres initialises a fresh data directory. On an upgraded stack it never
  runs, so `scripts/ensure-rls-roles.mjs` creates them and syncs
  `app_rw`'s password from `APP_DATABASE_URL` — one source of truth,
  no manual step. It runs in the one-shot `migrate` service **before**
  `drizzle-kit migrate`, because migration 0030 asserts the roles and aborts
  without them. `frontend`, `purger` and `bff-jobs` all wait on that
  service via `depends_on: service_completed_successfully`.
  `APP_RUNTIME_PASSWORD` only substitutes into the compose DSNs; the role's
  password follows the DSN, not the variable.
- **Kubernetes** — CloudNativePG owns the roles declaratively via the Cluster's
  `managed.roles`, reconciling them (including `app_rw`'s password, from
  the `pg-runtime-credentials` Secret) on every pass. That is why the roles are
  not created by the migration: only the operator runs as superuser, and
  `BYPASSRLS` cannot be granted by a role that lacks it. `ensure-rls-roles.mjs`
  does not run there — the frontend Deployment overrides the image CMD.
  `pgRuntimePassword` is **required, with no fallback**. It used to default to
  `pgAppPassword`, on the reasoning that what bounds `app_rw` is its
  *privileges* rather than password distinctness. That reasoning was wrong:
  Postgres authenticates by (role, password), so sharing one let a holder of the
  runtime DSN log in as the schema owner — who is exempt from every policy. An
  existing stack must set and rotate it before the next deploy.
- **Roles are provisioned by the deployment, not by the migration.** They are
  cluster-level objects, and creating `app_platform` needs the creator to
  hold `BYPASSRLS` itself — Postgres refuses to let a role hand out an attribute
  it lacks:

  ```
  ERROR:  permission denied to create role
  DETAIL: Only roles with the BYPASSRLS attribute may create roles with the
          BYPASSRLS attribute.
  ```

  Giving the migration role `BYPASSRLS` to get around that would be exactly
  backwards — it is the one credential that must never be able to ignore the
  policies. So each deployment provisions the three roles where it already has
  admin rights (`managed.roles` on the CloudNativePG Cluster, `init-db.sql` for
  compose, `scripts/rls-test-db.sh` locally), and **migration 0030 asserts they
  exist**, failing with a hint rather than half-applying the boundary.

### Rolling back

Point `APP_DATABASE_URL` back at the credential that OWNS the tables —
`aiq` in compose and Kubernetes, i.e. the same value as
`APP_MIGRATION_DATABASE_URL`. (Not `app_owner`: that role owns
nothing outside the test harness and holds no grants, so pointing at it is an
outage, not a rollback.) RLS does not apply
to a table's owner, so enforcement stops immediately with no schema change and
no downtime — useful as a break-glass step while a missed code path is fixed.
`0031_row_level_security.down.sql` removes the policies entirely; it leaves the
roles alone, since dropping a role a live deployment is connected as would take
the deployment with it.

---

## What this does not defend against

Settings are unprivileged. Anyone holding the `app_rw` credential can set
`grid.organization_id` to any value and read any tenant. **RLS defends against
application bugs, not against a compromised application or a stolen
credential.** Least privilege still bounds the damage — no DDL, no other
database, no writes to platform configuration — but do not describe this
boundary as more than it is.
