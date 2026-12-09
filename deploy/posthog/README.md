# PostHog automation: `deploy/posthog`

Code that runs inside PostHog rather than in our images. PostHog stores it; this
directory is the copy we review, so a change to a destination is a diff here
first and a save in PostHog second. Nothing applies these files automatically:
paste the source into the destination (PostHog → Data pipelines → Destinations,
or the PostHog MCP `cdp-functions-partial-update`), test it with a real event,
then enable it.

Staging (`app.dev.archos.tech`) and production (`app.archos.tech`; `app.dev.piloti.at` and
`app.piloti.at` until the moves of 2026-11-05 and 2026-11-15) share one
PostHog project (269895). Every destination below therefore works out which
deployment a ticket belongs to before it links to or calls one.

## `support/`: product feedback in PostHog Support

The flow is described in
[`docs/architecture/product-feedback.md`](../../docs/architecture/product-feedback.md).

| File | Destination in PostHog | Trigger | What it does |
|---|---|---|---|
| [`slack-alert.hog`](support/slack-alert.hog) | „Piloti feedback → Slack (per deployment)" `01a16483-aaa2-0000-9400-98b42243aa65` | `product_feedback_ticket_opened`, `product_feedback_reply_sent` (the BFF's server events) | Posts a new report to `#support-tickets` per kind, with the claim button pointing at the event's `app_host`; a reporter's reply goes into the alert's thread. Bugs page `@here` on production only. Never the member's words: the team reads them in the ticket |
| [`claim-update.hog`](support/claim-update.hog) | „Piloti feedback: mark Slack alert claimed" `01a16445-c91c-0000-5f64-2f70e9c0e3b3` | `$conversation_ticket_assigned`, `assignee_type = user` | Rewrites every alert of the ticket, found in the channel history by the ticket id: the claim button goes, „✅ <taken_by> <Name>" appears. No text of the report |
| [`reply-poke.hog`](support/reply-poke.hog) | „Piloti feedback: tell Piloti about a team reply" `01a16498-573f-0000-1b68-8fb6438e0cc0` | `$conversation_message_sent`, `author_type = team` | POSTs `{ ticketId }` to `https://<origin>/api/webhooks/posthog-support`; the host comes from the ticket's `origin:<host>` tag and must be in the `allowed_hosts` input |

**What reaches Slack is in the data-flow register.** Slack is a US processor
([`configs/subprocessors/slack.yaml`](../../configs/subprocessors/slack.yaml)):
ticket numbers, the kind, the deployment, the office's name, a closed-list
reason and links, never the text of a report, a reply or a chat. Since
2026-11-06 the two Slack destinations no longer quote the member's words; paste
both files again to bring the live destinations in line. A new destination, a
new `.hog` file or a new host one of them fetches fails
`scripts/check_data_flow_register.py` until a row names it.

Two things the live runtime does differently from the test runner
(`cdp-functions-invocations-create`), both found the hard way:
`postHogUpdateTicket` runs in a test and silently stops a live run, so no
destination writes to a ticket; and a live run logs nothing of a failure
before its first `print`, so every destination prints each step it completes.
Test a change by sending the real trigger event (the capture API with the
project token) and reading the destination's logs, not only by test-invoking it.

Inputs each destination needs: the Slack integration (`slack_workspace`,
integration 91399) and `channel` (`C0CBG0ZC0TB`) for the two Slack ones;
`default_host` (`app.archos.tech`) for the alert; `assignee_names` (PostHog user
id → display name, optional) for the claim update; `allowed_hosts`
(`["app.archos.tech", "app.dev.archos.tech", "app.piloti.at", "app.dev.piloti.at"]`)
for the poke: a ticket keeps the origin it was opened under, so the former hosts stay.

The two Slack destinations also take `copy` (JSON): every word they post. The
code is English like the rest of the repo and reads `inputs.copy.<key>`; the
German values live in [`support/copy.de.json`](support/copy.de.json), the
way the app keeps its i18n dictionaries. Paste that file into the `copy` input
when it changes. `tests/test_posthog_hog_copy.py` fails German in the `.hog`
code and a key the code reads that the dictionary lacks.

The older workflow „Piloti feedback → Slack" (`01a163d8-dfc6-0000-3e2d-82d9d653bc47`)
posted from PostHog's own `$conversation_message_received`, which cannot say
which deployment a ticket came from, so its claim button always pointed at
production. It also posted every report a second time, to `#posthog-inbox`.
Archived on 2026-10-27, after the per-deployment destination was seen posting
the same reports to `#support-tickets`.

## `website/`: enquiries from the website's forms

| File | Destination in PostHog | Trigger | What it does |
|---|---|---|---|
| [`enquiry-slack.hog`](website/enquiry-slack.hog) | „Website enquiry → Slack" `01a1f320-80b7-0000-21fc-d17970947d39` | `website_enquiry` with `outcome` `sent` or `send_failed` (the website's server event, `apps/website/src/lib/enquiry-analytics.ts`) | Posts to `#website-anfragen` that the contact or demo form brought an enquiry and to check `kontakt@`, or that one could not be mailed. Marks a non-prod deployment with 🧪. Never a name, address or message: the event carries none |

Inputs: `slack_workspace` (integration 91399), `channel` (`C0CKACPEL84`), `inbox` (`kontakt@archos.tech`) and `copy`, from [`website/copy.de.json`](website/copy.de.json).

## Slack channels

One channel per question someone acts on. The PostHog Slack app (integration
91399) must be a member of each channel (`/invite @PostHog`), or every post
fails with `not_in_channel`.

| Channel | ID | The question it answers | What posts there |
|---|---|---|---|
| `#alerts-prod` | `C0CCG0Z1EKF` | Is production broken? | The „Platform health (prod)" alert; error-tracking spikes (`01a15d7e-e622-0000-12c9-4226994d613e`) and upstream outages, created and reopened (`01a159e8-d931-0000-1e37-d70888119726`, `01a159e8-dc54-0000-ef13-a9083eabd27c`): each posts the issue's title, which is the exception message |
| `#support-tickets` | `C0CBG0ZC0TB` | Does a member wait for us? | New reports and replies (`support/`), the 24-hour reminder |
| `#answer-quality` | `C0CCKAS3TRC` | Where did Piloti answer badly? | Thumbs-down votes with a reason |
| `#archos-metrics` (`#piloti-metrics` until 2026-10-30) | `C0CDFLKKYRE` | What does it cost, and how is the week going? | The „Costs and budgets (prod)" alert, the Monday report |
| `#website-anfragen` | `C0CKACPEL84` | Did someone write to us through the website? | New enquiries and failed sends (`website/`) |
| `#posthog-inbox` | `C0CAHK8EYAF` | | Nothing any more: every destination moved to the channels above on 2026-10-27 |

## Alerts

The plan allows five insight alerts, so each alert covers one area. Its
insight computes one row per rule internally, then folds them into **one
row**: `rule` lists every rule that fired, joined with ` | ` („Keine Regel
verletzt" when none did), and `breach` counts them. An alert emails its
subscribers on **every** check while it fires, not once: Infrastructure
incidents fired on 113 hourly checks in the two weeks to 2026-11-26, and each
one mailed. A rule must clear as soon as what it watches has recovered.

Keep the result to one row. A scheduled check of an `any_row` alert over a
multi-row result errored on every run with only „This alert encountered an
error" (2026-10-27; the same query ran fine in the SQL editor, and
`alert-simulate` refuses `any_row` alerts, so nothing shows the real error).
Fold a new rule in with the same wrapper:
`SELECT … FROM (SELECT rule AS r, breach AS b FROM (<the per-rule rows>))`.
The inner columns are renamed because ClickHouse refuses an outer
`countIf(breach > 0)` over an inner `breach` alias.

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

| Alert | Insight (Slack destination) | Checked | Rules |
|---|---|---|---|
| Platform health (prod) | `tqqimEor` (`01a17ea5-0076-0000-c725-3cd6187d926a`) | hourly | Its SQL is [`alerts/platform-health.sql`](alerts/platform-health.sql). Metrics only, production only. The five per-area health tables of `docs/observability/metrics.md`, merged, plus „production sends no metrics at all", which the old heartbeat could not see: it only noticed a service that sent and then stopped. Off from 2026-11-05 to 2026-11-17: it fired four hours on two failed kopia maintenance pods whose Job had succeeded on retry, and from 2026-11-14 its query no longer ran (it read past PostHog's 139.7 GiB per-query limit), so it did not see prod's SeaweedFS reach 95 %. Back on since 2026-11-17: a Job's pod counts only when Pending for a whole hour, and every label join reads a `metric_series` subquery cut to the rule's hours, which took a check from 75 GiB to 0.3 GiB Two rows for the file service (Hintergrundjobs: a queued document waiting 30+ min for 15 min, a breaker open in half the samples of 15 min) added 2026-12-09, **not yet pasted** into `tqqimEor` and `cc8ZCJlX`; thresholds in [`metrics.md`](../../docs/observability/metrics.md#health-rows-for-the-file-service) |
| Support: feedback ticket waiting 24h+ (prod) | `gsIfpLwh` (`01a17ea5-03eb-0000-0596-3dccfc406539`) | hourly | A prod ticket, contact allowed, where the reporter spoke last more than 24 h and less than 7 days ago. Read from `$conversation_message_*` events: PostHog emits no event when a ticket is resolved, so a ticket resolved without a reply stays listed until its 7 days pass |
| Product incidents (prod) | `xWv00W5B` (no Slack destination: it emails its subscriber) | hourly | Its SQL is [`alerts/product-incidents.sql`](alerts/product-incidents.sql): edit the file, then paste it into the insight. **Not yet pasted:** the file's `[Antworten]` rule reads the chat host's `answer_finished`; paste it only once `SELECT count() FROM events WHERE event = 'answer_finished' AND properties.app_host IN ('app.piloti.at', 'app.archos.tech')` is above zero, or every question reads as unanswered. Events only. 402s from a provider, `MissingTenantContextError`, failed or hour-long ingests, blocked budgets, unanswered chat questions, and `[Projekt-E-Mail]` on **every** stack, dev included: three or more deliveries on one host in an hour refused for a reason of ours (not an unknown address, a switched-off office or an oversized mail), counted per host with every cause in the text, and a host whose first refusal is six or more hours old, that refused within the last hour and accepted none since. The rule names the `stage` and `error` the webhook records. Added 2026-11-14, after dev refused every delivery to one office for two days and nothing looked: the sending server retries a refused mail silently, so the sender never learns either. Two more `[Projekt-E-Mail]` rules added 2026-11-19, **not yet pasted** into the insight: a single refusal for `misconfigured`, `body_truncated`, `body_overlong`, `bad_digest` or `cap_reached`, per host and reason; and a host that took mail (`inbound_mail_received` or `_dropped`) on three of the last seven days and none for 24 h, the only rule that sees a Worker or route that never calls. Paste the whole file into `xWv00W5B` (the `[Antworten]` caveat above still holds) and read the alert back with `alert-get` Two `[Ingest]` rules added 2026-12-09, **not yet pasted**: one reason failing 3 or more different documents in an hour (the file's own content and the spent allowance excluded), and `bytes_missing` for one document, wherever it was found (the file service, a declaration or the copy job, named in the rule's text by `settled_by`); the overall `[Ingest]` rule leaves `allowance_spent` out of its failures; thresholds in [`metrics.md`](../../docs/observability/metrics.md#health-rows-for-the-file-service) |
| Infrastructure incidents | `qBCjesPb` (no Slack destination: it emails its subscriber) | hourly | Its SQL is [`alerts/infrastructure-incidents.sql`](alerts/infrastructure-incidents.sql). Metrics only, on **every** stack. Its label joins read `metric_series` subqueries cut to the rule's hours and metric names: 0.025 GiB a check (2026-12-09), against 16 GiB joined bare (2026-11-17). `[Objektspeicher]` from SeaweedFS's own metrics: a disk over 85 % full, a collection whose volumes the volume server made read-only for low disk space (every write into it answers 500), or a disk that fills within 14 days at the pace of the last 7 (`in N Tagen voll`, used now against used 7 days ago; added 2026-12-09 instead of growing the volume on its own, so a leak shows before it costs a bigger disk). `[Jobs]` a job whose latest finished run within 26 h failed: runs are grouped by name with the CronJob's minute suffix, a Pulumi Job's 8-hex suffix and `-deploy` stripped, so `housekeeping-base-corpus-deploy-<hash>` counts as a run of `housekeeping-base-corpus` and one deploy's `grid-app-migrate` is followed by the next. `qdrant-snapshot` failed daily on dev and prod and its retries filled prod's object store. Until 2026-11-26 one failed run fired for 26 h even when the next run succeeded: a single 500 from `housekeeping-ghost-jobs` during a dev rollout mailed every hour while 80 later runs passed. Added 2026-11-14; it took the slot of the retired „data stores degraded" alert, whose rules Platform health already holds |
| Costs and budgets (prod) | `1GfF4oj1` (`01a17ea5-06b2-0000-a138-a2d2cd892bc5`) | hourly | An office at 90 %+ of its monthly budget or blocked by it; today's LLM cost above 25 USD and above twice the 14-day daily average; Claude chat reading under 20 % of its input from the prompt cache over 24 h (it read 0 % for a month until 2026-10-27, `packages/agent/src/agent/common/prompt_caching.py`). Cost equals price on the price list today, so a negative-margin rule would never fire |

## Destinations outside `support/`

| File | Destination in PostHog | Trigger | What it does |
|---|---|---|---|
| none: PostHog's Slack template with its inputs set | „Piloti answers: thumbs-down with a reason or a note → Slack (prod)" `01a17e99-0271-0000-4f5a-8c22030a5fd0` | `answer_feedback_submitted` with `verdict = down`, `$host` one of `app.archos.tech`, `app.piloti.at`, and `reason` set or `has_comment = true`; `answer_feedback_note_added` with `verdict = down` on the same hosts (a note written after a reason already sent the vote) | Posts to `#answer-quality`: the reason (or „ohne Grund"), „📝 mit Notiz" when there is one, the office, the page, the conversation, message and Langfuse trace ids, and buttons to the office's down-votes of the last 7 days in Platform → Answer quality (`?view=ratings&verdict=down&org=…`), the trace on `langfuse.archos.tech` and the person's replays. A later note posts its own „📝 Notiz zur abgelehnten Antwort". The note's words never reach PostHog: read them in Answer quality, or through the platform door's `platform-answer-feedback-get` (ADR-0160, amendment of 2026-12-02). A thumbs-down with neither reason nor note does not post: on its own it says too little to act on. Changed 2026-12-02 after a „Sonstiges" vote whose note said what broke reached Slack as a bare reason |
| [`surveys/chat-message-count.hog`](surveys/chat-message-count.hog) | „Piloti: count chat messages per person (NPS audience)" `01a17ea6-7a0c-0000-b8fe-252e2147be8c` | `chat_message_sent` | Sets the person property `chat_messages_total`, which the NPS survey targets (≥ 15) |

## Surveys and reports

| What | When | Audience |
|---|---|---|
| CSAT „nach Export" | 3 s after `report_exported` | 30 % of people, once per 30 days across surveys |
| NPS „power users" | 5 s after `chat_message_sent` | `chat_messages_total` ≥ 15, once per 90 days |
| „Wochenbericht" (subscription 65637) | Mondays 07:00 UTC | The dashboard „Wochenbericht (prod)" to `#archos-metrics`, with an AI summary on top: [`weekly-report/`](#weekly-report-weekly-report) |

## Weekly report: `weekly-report/`

Dashboard „Wochenbericht (prod)" (`/dashboard/1100370`), eight SQL insights
tagged `weekly-report`. Subscription 65637 posts them to `#archos-metrics`
every Monday: the summary and the first table in the message, the rest in its
thread. Every number is the saved SQL of this directory; only the summary's
sentences are written by a model, from those tables
(`summary_prompt_guide` on the subscription says how).

| File | Insight | Shows |
|---|---|---|
| [`scorecard.sql`](weekly-report/scorecard.sql) | `rvzHraLt` | One row per measure, last week against the week before |
| [`offices.sql`](weekly-report/offices.sql) | `TgGUEd5Z` | Each active customer office: people, chat, exports, documents, votes, cost, share of its monthly budget |
| [`chat-by-day.sql`](weekly-report/chat-by-day.sql) | `LyAsHs9M` | Chat messages per day and office, four weeks (stacked bars) |
| [`answer-quality.sql`](weekly-report/answer-quality.sql) | `VSrTWj6H` | Six weeks of answers, failed share, votes and the reasons given |
| [`cost-by-day.sql`](weekly-report/cost-by-day.sql) | `5CuIFWDG` | LLM cost per day and office, four weeks (stacked bars) |
| [`tickets.sql`](weekly-report/tickets.sql) | `kowfW0f0` | Feedback tickets opened last week and their state today |
| [`errors.sql`](weekly-report/errors.sql) | `B5kRwMbF` | The ten error-tracking issues with the most events, new ones marked |
| [`features.sql`](weekly-report/features.sql) | `OCzZQnM5` | Every feature a customer person used last week against the week before, `neu` and `nicht mehr` marked (from `feature_events`) |

What every query shares, as the `WITH` block at its top:

- **The week** is the last complete one, Monday to Sunday in the project's
  time zone (`toStartOfWeek(now(), 1)` is its end), so the dashboard reads the
  same on Monday morning and on Thursday.
- **Production is two properties.** A browser event carries `$host` and no
  `app_host`; a server event carries `app_host` and no `$host`. A filter on one
  of them silently drops the other half. The Python services carry `app_host`
  (`POSTHOG_APP_HOST`) since the deploy of 2026-11-17; their earlier events carry
  neither and report `environment = production` on both stacks, so those cannot
  be told apart by deployment.
- **Customers** are every office except `internal_offices`, the same ids as the
  project's „internal and test" filter (Settings → Project). A new internal
  office is added in both places. Cost is the exception: it is the platform's
  bill, internal offices included.
- **Cost and budgets come from the ledger's events**, `llm_usage_hourly` and
  `organization_budget_snapshot`, not from the spend views built on them: a file
  here may not carry the product's name (`brand-names` hook), and the views do.
- **An active person** has a browser event on production with an
  `organization_id`. Server events are personless (one distinct id per event),
  so a count of people over them counts events.

To change a tile, edit its file, run `python3 deploy/posthog/weekly-report/compact.py <file>`
for the one-line string, test it with the PostHog MCP's `execute-sql`, then save
it into the insight (`insight-update`, or paste it in the SQL editor).

It replaced the AI-prompt subscription „Piloti Wochenbericht" (58130, paused
on 2026-11-10; a paused subscription still uses one of the plan's five slots, so delete it once nobody
wants it back). That kind lets a model write its own SQL on every run. Its
one delivery, on 2026-11-09, filtered every event on `app_host`: chat
messages, exports and votes read 0 (they were 94, 21 and 6), „active people"
was a count of 2 955 server events, and a daily budget warning was reported as
80 % of a monthly budget. A report whose numbers must be right is saved
insights; a model may summarise them, never query for them.

## Views: `views/`

Saved views that put production, and the customer offices, in the data rather
than in each query. An agent reads them by name and their description says what
a row is. Edit the file, then save it with `view-update` (it needs the view's
`latest_history_id` as `edited_history_id`), and re-check that a one-day query
reads only that day in `query_log`: a lambda (`arrayFirst`) or `person_id`
in the view makes PostHog read every row.

| File | View |
|---|---|
| [`prod_events.sql`](views/prod_events.sql) | `prod_events`: every production event, staging left out, with `deployment`, `app_host`, `organization_id` and `surface` (`app`, or `website` for `archos.tech` and the website's server event) |
| [`customer_events.sql`](views/customer_events.sql) | `customer_events`: the product's events (`surface = app`) without the platform's own offices. Until 2026-12-01 it held the website too, so a people count over `$pageview` or `$autocapture` read before then is inflated by website visitors |
| [`website_events.sql`](views/website_events.sql) | `website_events`: the marketing website's events (`surface = website`) |
| [`feature_events.sql`](views/feature_events.sql) | `feature_events`: one row per use, labelled click or visit of a feature by a customer office, with `actor` and `place`. Generated |
| [`feature_catalog.sql`](views/feature_catalog.sql) | `feature_catalog`: one row per feature, measured or not. Generated |
| [`agent_tool_events.sql`](views/agent_tool_events.sql) | `agent_tool_events`: one row per tool the in-product agent called, with its feature. Generated |

The three generated views come from [`configs/product-features.yaml`](../../configs/product-features.yaml)
through `scripts/generate_feature_views.py` (`task generate`). Change the YAML, regenerate,
then paste each changed view with `view-update`. `tests/test_feature_map.py` fails a product
event, catalogue row, app route or click label the YAML does not place.

## Feature usage: `feature-usage/`

Dashboard „Funktionsnutzung (prod)" (`/dashboard/1169555`), SQL insights tagged
`feature-usage`, all over the last 30 days of customer offices:

| File | Insight | Shows |
|---|---|---|
| [`features.sql`](feature-usage/features.sql) | `C7HznzLO` | One row per feature, used or not, measured or not: people, offices, page visitors, uses, last use, the missing event |
| [`feature-by-office.sql`](feature-usage/feature-by-office.sql) | `jpzHddVk` | Who uses what: office × feature |
| [`areas-by-week.sql`](feature-usage/areas-by-week.sql) | `J11Vcg0e` | People per area and week, 12 weeks |
| [`thin-features.sql`](feature-usage/thin-features.sql) | `xKN4fOot` | Features one or two offices used, each person's latest session to replay |
| [`visited-not-used.sql`](feature-usage/visited-not-used.sql) | `G1rsF8v1` | People who opened a feature's page and did nothing there |
| [`agent-tools.sql`](feature-usage/agent-tools.sql) | `VhjCGooO` | The in-product agent's tool calls by feature |
| [`doors.sql`](feature-usage/doors.sql) | `hHy5J3Oc` | Who acted: a person, the agent, an office's own agent, the system |
| [`unmapped.sql`](feature-usage/unmapped.sql) | `x8vsBLt3` | Events, pages and agent tools the feature map does not place: each row is a line to add. Generated |

A count of people is `uniq(person)`: the person is the WorkOS user id, and an
office-level event (a mail received, a norm recognised) has none, so it counts
for the office only. Read counts, not shares: the base is a few dozen people.

## Website analytics: `website/analytics/`

Dashboard „Website (archos.tech)" (`/dashboard/1169572`), SQL insights tagged
`website`, over `website_events`:

| File | Insight | Shows |
|---|---|---|
| [`visitors-by-week.sql`](website/analytics/visitors-by-week.sql) | `XWs6r9ug` | Visitors, sessions and pageviews per week |
| [`pages.sql`](website/analytics/pages.sql) | `41Fb4QP0` | Pages by visitors, with scroll depth on leaving |
| [`sources.sql`](website/analytics/sources.sql) | `lfC8PAmF` | Referring domain or UTM source, with forms sent |
| [`enquiry-steps.sql`](website/analytics/enquiry-steps.sql) | `0IBAKUag` | Demo and contact page visitors, forms sent, enquiries mailed: counts, not rates |
| [`clicks.sql`](website/analytics/clicks.sql) | `8puFDWis` | Links followed, videos played |

The conversion goals (demo form, contact form, a click to sign in) are in
[`project/settings.json`](project/settings.json). `website_enquiry` is no goal: it
has no person or session; it stays the true count on the dashboard.

## Project settings: `project/`

[`project/settings.json`](project/settings.json) is the reviewed copy of the
project settings nothing else in the repo holds: the „internal and test" filter,
path cleaning, cookieless mode, the replay triggers, conversion goals. Every
production session of 10 s or more is recorded (from 2026-12-01; it was a 25 %
sample), so a feature only one or two offices use has a recording to watch. Change the file, apply it
with the PostHog MCP's `project-settings-update` (or Settings → Project), then
read it back with `project-get` and set `read_back` to the date. The filter
leaves out staging and local hosts, the internal cohort and the platform's own
offices; it does not leave out the website (from 2026-12-01), so Web Analytics
with the filter on shows `archos.tech`. An insight over `$pageview` that counts
product users therefore names the app host itself (`$host` is `app.archos.tech`,
or `app.piloti.at` for visits before 2026-11-15), as the tiles of „Product —
Activation & usage" (dashboard 1013298) do. The office ids are also in
`views/customer_events.sql` and `weekly-report/`: change all three together.

## Skills

The project skill `querying-product-analytics`, which PostHog serves to every agent on
its MCP (`learn project:querying-product-analytics`), has its source in
[`../../skills/querying-product-analytics/SKILL.md`](../../skills/querying-product-analytics/SKILL.md),
where apm also installs it for coding agents. After editing it, publish it with
`skill-update`: the body without the frontmatter, the description from it.

## Announcements

In-app announcements (a window or a banner, for a new guideline or a model
switch) are PostHog product tours, created in the PostHog UI. How to send one,
target it and read its reach: [`announcements.md`](announcements.md).
