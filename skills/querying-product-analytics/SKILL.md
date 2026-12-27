---
name: querying-product-analytics
description: Use when querying this product's data in PostHog.
---

# Querying the product's data

Staging and production share PostHog project 269895.

- **Events:** query `prod_events`, `customer_events` for customer numbers about the product (our own offices and the website left out), or `website_events` for the marketing website (`archos.tech`), in place of `events`. `surface` on `prod_events` is `app` or `website`. Langfuse rows take their office from the trace's `org:` tag; one without the tag keeps no office and stays in `customer_events`. Their `properties` is JSON text: `JSONExtractString(properties, 'key')`. On raw `events`, the `deployment` property (`prod`, `dev`) names the stack from 2026-11-17.
- **Metrics:** `deployment.environment.name="prod"`. **Logs:** `resource_attributes['deployment.environment.name'] = 'prod'`, from 2026-11-17; the message text is withheld by design.
- **Features:** which features offices use is `feature_events` (one row per use, click or visit; `uniq(person)`, `uniq(organization_id)`) joined to `feature_catalog` (every feature, measured or not); the agent's tool calls are `agent_tool_events`. `feature_events.part` names the part of a feature that was used. All built from `apps/workspace/bff/features` (`task features` prints it).
- **Answers:** `answer_finished` counts every turn. `answer_completed` counts only answers someone watched in the browser.
- **LLM spend** is in the `piloti_*` views; `$ai_*` events are empty.
- **Request counts** come from a histogram's `_count` series: `increase({__name__="http.server.request.duration_count", "deployment.environment.name"="prod"}[24h])`.
- **Feature flags** live in WorkOS.
