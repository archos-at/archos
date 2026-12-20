-- Tile 4, "Selten genutzt": features one or two offices used in 30 days, with each person's latest session to replay.
-- A server event has no session: the person's latest browser session that day stands in for it.
WITH thin AS (
    SELECT feature
    FROM feature_events
    WHERE timestamp > now() - INTERVAL 30 DAY AND depth != 'visit' AND organization_id != ''
    GROUP BY feature
    HAVING uniq(organization_id) <= 2
)
SELECT
    c.label AS `Funktion`,
    coalesce(names.name, u.organization_id) AS `Büro`,
    u.person AS `Person`,
    u.last_use AS `Zuletzt`,
    nullIf(concat('https://eu.posthog.com/project/269895/replay/', if(u.own_session != '', u.own_session, ifNull(d.latest_session, ''))),
           'https://eu.posthog.com/project/269895/replay/') AS `Aufnahme`
FROM (
    SELECT feature, organization_id, person, max(timestamp) AS last_use,
           argMaxIf(session_id, timestamp, session_id != '') AS own_session
    FROM feature_events
    WHERE timestamp > now() - INTERVAL 30 DAY AND depth != 'visit' AND person IS NOT NULL
      AND feature IN (SELECT feature FROM thin)
    GROUP BY feature, organization_id, person
) AS u
LEFT JOIN (
    SELECT distinct_id, toDate(timestamp) AS day, argMax(session_id, timestamp) AS latest_session
    FROM customer_events
    WHERE timestamp > now() - INTERVAL 30 DAY AND event = '$pageview' AND session_id != ''
    GROUP BY distinct_id, day
) AS d ON d.distinct_id = u.person AND d.day = toDate(u.last_use)
JOIN feature_catalog AS c ON c.feature = u.feature
LEFT JOIN (SELECT id, name FROM workos_organizations) AS names ON names.id = u.organization_id
ORDER BY c.position, `Zuletzt` DESC
LIMIT 5000
