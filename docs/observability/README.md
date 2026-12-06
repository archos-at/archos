# Observability

**Everything the product does is observable.** Langfuse is the store of record
for what the model did: every model call, agent step and quality check is a
trace or a score there ([ADR-0089](../adr/0089-langfuse-is-the-observability-platform-and-everything-is-observable.md)).
PostHog is where that joins everything else: product events, errors, logs,
replays, surveys, support and alerts, with Langfuse's traces and scores
exported into it ([ADR-0100](../adr/0100-posthog-is-the-product-platform-and-langfuse-feeds-it.md)).
This is a priority, not a nice-to-have: we improve the agent from what these two
show, so a model call, an agent step, a quality check or a user-facing action
that neither shows counts as a defect.

| Document | Read it when |
|---|---|
| [`langfuse.md`](langfuse.md) | You are changing the product. The contract: what every trace carries, the score catalogue, what Langfuse is configured with, what your change must do |
| [`analyst-guide.md`](analyst-guide.md) | You are a business analyst or in the Fachbereich and want to read the data: access, vocabulary, which question is answered where, dashboards, the review queue |
| [`error-tracking.md`](error-tracking.md) | You want to know where an exception lands (PostHog error tracking, replacing err2issue per ADR-0100), what each runtime sends, and the volume limits |
| [`langfuse-audit-2026-10.md`](langfuse-audit-2026-10.md) | You want to know what Langfuse offers, what we use, and what is still open |
| [`debug-a-failed-rollout.md`](debug-a-failed-rollout.md) | A deploy timed out or a pod never became Ready: the `query-logs` filters for its events and its container output |
| [`metrics.md`](metrics.md) | You want a number over time: what is measured (the application, the cluster, every service), where each metric comes from, and how to add one ([ADR-0119](../adr/0119-every-metric-goes-to-posthog-through-the-collector.md)) |
| [`querying-product-analytics`](../../skills/querying-product-analytics/SKILL.md) | You or an agent query PostHog: the views `prod_events`, `customer_events` and `website_events` that select production, the product and the website ([`views/`](../../deploy/posthog/views/)), and what the schema does not say. Published in PostHog as the project skill of the same name |
| [`posthog-events.md`](posthog-events.md) | You are adding or reading a PostHog product event: every browser and server event, its properties and the line that sends it, and the rules each follows |
| [`org-spend-in-posthog.md`](org-spend-in-posthog.md) | You want an office's LLM spend, its limits or the platform's total cost in PostHog: where the numbers come from, the views and dashboards, and how to ask the PostHog MCP |
| [`posthog-migration.md`](posthog-migration.md) | You are working on the PostHog switch ([ADR-0100](../adr/0100-posthog-is-the-product-platform-and-langfuse-feeds-it.md)): what goes where, the free-tier budget, the checklist only a person can do |

The deployment side (Langfuse's workloads, its access gates, retention) is
[ADR-0044](../adr/0044-langfuse-durable-llm-observability.md) and
[`deployment/kubernetes.md`](../deployment/kubernetes.md) § Langfuse. The Aspire
dashboard ([ADR-0029](../adr/0029-aspire-dashboard-telemetry.md)) is retired:
LLM traces are read in Langfuse; the BFF's request traces (where a page or a
route spent its time, linked to the session replay), WARN+ logs (with their
text withheld: tag, severity and code location only, `transform/posthog_redact`)
and every metric in PostHog; and the collector (`deployment/kubernetes.md` §9) is what
feeds both. The split is by tier: the Next.js spans go to PostHog only, the
agent's to Langfuse only (ADR-0029 Amendment 6).
