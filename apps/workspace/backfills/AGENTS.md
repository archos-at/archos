# Registered backfills: `apps/workspace/backfills`

The deploy runs every one on every deploy.

- `phase` is `before-readers` for a copy new readers need, `after-switch` for a rewrite of what old writers still write. An `after-switch` failure leaves the release rolled out and the deploy red.
- `database` defaults to `app`; a table of the Python backend is in `jobs` ([`schema.md`](../../../docs/database/schema.md)). Querying the wrong one finds no rows, not an error.
- Read a run's counts in PostHog Logs: search `"event":"backfill.` for its `backfill.count` lines.
