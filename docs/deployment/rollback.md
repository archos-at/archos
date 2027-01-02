# Rolling back a deploy

The one procedure for putting staging or production back on the build it ran
before.

## When

- A deploy's **Smoke check** step is red. The deploy is live: the app did not
  answer `/api/healthz` or `/api/health` through the ingress after it rolled out.
- The smoke check passed, but something people use broke with the deploy
  (PostHog's `deploy <env> <sha>` annotation dates it against errors).

Roll back first, debug second. A rollback is a deploy of images CI already
passed, through the same gates, and it takes about as long as a deploy.

## The command

Every deploy's job summary has a **Rolling back** section with the tag the stack
ran before that run, as a ready command. Copy it. On staging, which pins images
by digest, that is the tag the last deploy pinned (stack output `deployedTag`):
every image carries it, the ones that did not change included. Without it, the tag is
`sha-` and the full sha of any `develop` commit whose CI push run passed.

Staging:

```bash
gh workflow run deploy.yml --ref develop -f target=staging -f imageTag=sha-<40-hex>
```

Production (it starts at once: a private repository on the Team plan has no approval step):

```bash
gh workflow run deploy.yml --ref develop -f target=prod -f imageTag=sha-<40-hex>
```

Or in the browser: Actions, **Deploy (staging)**, *Run workflow*, branch
`develop`, with `target` and `imageTag` filled in.

What happens: GHCR is checked for every image the stack runs at that tag, the vector-store
floor is checked, the plan is validated (CRD schemas, policy pack), the rollout
runs with the usual surge and readiness soak, and the smoke check runs again.

A deploy whose plan replaces or deletes data is refused before it applies, a
rollback too, since it applies the program `prod` holds. Reverting that program
on `prod` is the safe way out. Only if losing the data is meant:

```bash
gh workflow run deploy.yml --ref develop -f target=prod -f allowStateLoss=true
```

## After a production rollback

A production rollback holds until the next push to `prod`, which applies the tag
`Pulumi.prod.yaml` pins, so that push would roll the broken build out again.
Open a PR to `prod` that pins either the rollback tag or a fixed build, the same
way a promotion does. Until it merges, do not push anything else to `prod`.

A push to `prod` whose pin is older than what prod runs is refused by the prod
downgrade guard (`deploy/pulumi/scripts/prod-downgrade-guard.sh`), so pinning
the rollback tag works only after the rollback itself has run: prod then runs
that tag, and the pin equals it. A dispatch with `imageTag` is never guarded.

Staging needs no follow-up: the next green `develop` commit deploys over it. The
downgrade guard lets only an operator's tag move a service to an older commit,
so the automatic deploy of a commit older than the rollback cannot happen.

## What a rollback cannot undo

A rollback changes the **images**. It keeps the current **program** (what
`deploy/pulumi` deploys) and the data.

- **Database migrations stay applied.** The migration Job
  (`deploy/pulumi/src/app/migrations-job.ts`) runs `drizzle-kit migrate` from
  the frontend image, forward only; the older image finds nothing to apply, and
  the older build runs on the newer schema. That is safe while migrations only
  add (columns with defaults, tables, indexes, compatibility views); one that
  drops or renames something the older build reads breaks it. A pull request
  adding such a migration fails Repo checks (`ci/migration_contract.py`) unless
  it carries the `migration:contract` label, so before rolling back across a
  range, look for merged PRs with that label in it. 0189 is the expand half
  done right: it renamed three tables and kept each old name as a view for a
  release, so a build from before it still runs until the contract migration
  drops the views.
- **Langfuse needs one step before its old version starts.** Its pins are part
  of the program, so revert the pin. The older web pod then exits with
  `no migration found for version <n>` if the newer one ran a ClickHouse
  migration. Set the recorded version back to the last one the older release
  ships (4.101.0 ships 62) right before the revert deploys; the tables, indexes
  and views the newer one added stay, and the next upgrade reapplies them:

  ```bash
  kubectl -n grid exec clickhouse-0 -- sh -c 'clickhouse-client --user "$CLICKHOUSE_USER" --password "$CLICKHOUSE_PASSWORD" -d "$CLICKHOUSE_DB" -q "INSERT INTO schema_migrations (version, dirty, sequence) VALUES (62, 0, toUnixTimestamp64Nano(now64(9)))"'
  ```
- **The program is not rolled back.** For a fault in `deploy/pulumi` itself,
  revert the change on `develop` (staging) or in a PR to `prod`.
- **Not across the Chroma removal.** A backend from before it (ADR-0115) cannot
  run under today's program, and nothing checks for it any more: never pin a tag
  built before 2026-10-18 ([qdrant-runbook.md, "Chroma, retired"](qdrant-runbook.md#chroma-retired)).
- **Not across the move to Hatchet.** An image rollback from a release on
  Hatchet to one before it leaves no scheduler and workers scaled on a backlog
  the old code never writes.
- **The data tier is never replaced.** `protectDataResources` (on in prod) makes
  Pulumi refuse to delete or replace Postgres and the storage StatefulSets.

## Drill

Roll staging back to the commit before develop's head once after any change to
`deploy.yml`, then let the next merge deploy over it. Both runs should be green,
the first with "rolling back" in its log and the second with the newer tag.
