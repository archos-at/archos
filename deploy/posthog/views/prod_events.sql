-- Production's events, every kind: browser, server, agent and the Langfuse export.
-- Staging shares the project; this is the one place that tells them apart.
-- Every event names its Pulumi stack in `deployment` (`prod`, `dev`) from the deploy
-- that added it; the host lists below only place the events from before that deploy.
-- Production changed host on 2026-11-15 (app.piloti.at to app.archos.tech).
SELECT
    e.uuid AS uuid,
    e.event AS event,
    e.timestamp AS timestamp,
    -- distinct_id is the person (the app identifies everyone by their user id).
    -- No person_id: PostHog resolves it through a join, and the outer time filter
    -- then reads every row.
    e.distinct_id AS distinct_id,
    e.`$session_id` AS session_id,
    e.properties AS properties,
    -- The clicked element and its ancestors, with their data-attr labels (feature_events reads them).
    e.elements_chain AS elements_chain,
    coalesce(
        e.properties.app_host,
        e.properties.$host,
        -- Langfuse observations name their stack in a tag, from 2026-11-17. A regex,
        -- not arrayFirst: a lambda here stops the outer time filter narrowing the scan.
        nullIf(extract(coalesce(e.properties.langfuse_tags, ''), 'app_host:([a-z0-9.-]+)'), '')
    ) AS app_host,
    coalesce(
        e.properties.deployment,
        nullIf(extract(coalesce(e.properties.langfuse_tags, ''), 'deployment:([a-z0-9_-]+)'), ''),
        multiIf(
            app_host IN ('app.archos.tech', 'app.piloti.at'), 'prod',
            app_host IN ('app.dev.archos.tech', 'app.dev.piloti.at'), 'dev',
            NULL
        )
    ) AS deployment,
    -- Langfuse rows name the office in a tag (`org:<id>`), the same regex way as app_host.
    coalesce(
        e.properties.organization_id,
        nullIf(e.`$group_0`, ''),
        nullIf(extract(coalesce(e.properties.langfuse_tags, ''), 'org:(org_[A-Za-z0-9]+)'), '')
    ) AS organization_id,
    -- The marketing website shares the project and the `deployment` property:
    -- its browser events carry its host, its server event `website_enquiry` the
    -- service. Everything else is the product.
    multiIf(
        app_host IN ('archos.tech', 'www.archos.tech'), 'website',
        e.properties.service = 'website', 'website',
        'app'
    ) AS surface
FROM events AS e
WHERE deployment = 'prod'
