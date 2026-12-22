# Rolling back a deploy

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

Production (the `production` environment's reviewers approve it, like any prod
deploy):

```bash
gh workflow run deploy.yml --ref develop -f target=prod -f imageTag=sha-<40-hex>
```

## After a production rollback

A production rollback holds until the next push to `prod`, which applies the tag
`Pulumi.prod.yaml` pins, so that push would roll the broken build out again.
Open a PR to `prod` that pins either the rollback tag or a fixed build, the same
way a promotion does. Until it merges, do not push anything else to `prod`.

## What a rollback cannot undo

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

- **Not across the Chroma removal.** A backend from before it (ADR-0115) cannot
  run under today's program, and nothing checks for it any more: never pin a tag
  built before 2026-10-18 ([qdrant-runbook.md, "Chroma, retired"](qdrant-runbook.md#chroma-retired)).
- **Not across the move to Hatchet.** An image rollback from a release on
  Hatchet to one before it leaves no scheduler and workers scaled on a backlog
  the old code never writes (hatchet.md, "Cutover").
