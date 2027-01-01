# PostHog automation: `deploy/posthog`

Code that runs inside PostHog rather than in our images. PostHog stores it; this
directory is the copy we review, so a change to a destination is a diff here
first and a save in PostHog second. Nothing applies these files automatically:
paste the source into the destination (PostHog → Data pipelines → Destinations,
or the PostHog MCP `cdp-functions-partial-update`), test it with a real event,
then enable it.

## `support/`: product feedback in PostHog Support

Two things the live runtime does differently from the test runner
(`cdp-functions-invocations-create`), both found the hard way:
`postHogUpdateTicket` runs in a test and silently stops a live run, so no
destination writes to a ticket; and a live run logs nothing of a failure
before its first `print`, so every destination prints each step it completes.
Test a change by sending the real trigger event (the capture API with the
project token) and reading the destination's logs, not only by test-invoking it.

## Slack channels

One channel per question someone acts on. The PostHog Slack app (integration
91399) must be a member of each channel (`/invite @PostHog`), or every post
fails with `not_in_channel`.

## Alerts

**One alert reads either `events` or `posthog.metrics`, never both.** PostHog
keeps them on different clusters: a query over both runs nowhere („Cannot query
tables from different clusters in the same query. Found tables requiring
clusters: Default, Metrics"), and the scheduled check errors, emails „errored"
once and **switches the alert off**. That happened to Product incidents on
2026-11-14, after a SeaweedFS rule was folded into its event rules: from 02:05
nothing it watched could fire. Metric rules go in a metrics alert
(Infrastructure incidents, Platform health), event rules in an events one. Run
the whole query once in the SQL editor before saving it; after saving, read the
alert back (`alert-get`) and check `enabled: true` and that its last check has
no `error`.

**Replay a rule before you change it.** A metric's history stays 30 days:
`python3 deploy/posthog/weekly-report/compact.py deploy/posthog/alerts/<file>.sql '2026-12-14 15:15:00'`
prints the query as it would have run at that UTC time. Run it with
`execute-sql` at a time the rule must fire and at a calm one, and once without
a time. Three properties of the data decide whether a metric rule is right:

- A series ends when any resource attribute changes. `container.id` is one, so a
  restarted container continues in a new series: compare per pod, not per series.
- A scraped series whose pod went away ends with one stored 0, Prometheus'
  staleness marker. It is no reading: ask for several samples, or per pod.
- A counter's series can start at its first increment. `max - min` loses that
  one and counts the closing 0 as the counter's whole life: use `counters`.

An insight does not follow its file: paste the changed query into it. A snoozed
alert runs no checks at all, so everything else it watches is unwatched too.

## Weekly report: `weekly-report/`

To change a tile, edit its file, run `python3 deploy/posthog/weekly-report/compact.py <file>`
for the one-line string, test it with the PostHog MCP's `execute-sql`, then save
it into the insight (`insight-update`, or paste it in the SQL editor).

## Archicad: `cad/`

The dashboard "Archicad" (1245821) and its alert. Each file names its insight and,
for `failure-jump.sql`, its alert. Change a tile as in the weekly report: edit,
`compact.py`, `execute-sql`, then `insight-update`. Each tile keeps its own window
in the SQL rather than `{filters}`: a funnel needs 90 days, version uptake 180, and the
alert compares the last hour with the week before, so the date picker must not move them.

## Views: `views/`

Saved views that put production, and the customer offices, in the data rather
than in each query. An agent reads them by name and their description says what
a row is. Edit the file, then save it with `view-update` (it needs the view's
`latest_history_id` as `edited_history_id`), and re-check that a one-day query
reads only that day in `query_log`: a lambda (`arrayFirst`) or `person_id`
in the view makes PostHog read every row.

The three generated views come from the feature map, [`apps/workspace/bff/features`](../../apps/workspace/bff/features/map.ts)
(`task features` prints it). Change the map, run `task generate`, then paste each changed view with
`view-update`. The type check fails a product event or app route the map does not place, and a
feature that serves no use case; `map.spec.ts` fails a click label no control carries.
