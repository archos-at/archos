-- Tile 8, "Funktionen": every feature a customer used last week, against the week before.
-- Scope as in scorecard.sql: last complete week, customer offices only (feature_events is built on customer_events).
WITH
    toStartOfWeek(now(), 1) AS week_end,
    week_end - INTERVAL 7 DAY AS week_start,
    week_start - INTERVAL 7 DAY AS previous_start
SELECT
    c.area AS `Bereich`,
    c.label AS `Funktion`,
    uniqIf(f.person, f.timestamp >= week_start) AS `Personen`,
    uniqIf(f.organization_id, f.timestamp >= week_start AND f.organization_id != '') AS `Büros`,
    uniqIf(f.person, f.timestamp < week_start) AS `Personen Vorwoche`,
    multiIf(uniqIf(f.person, f.timestamp < week_start) = 0, 'neu',
            uniqIf(f.person, f.timestamp >= week_start) = 0, 'nicht mehr',
            '') AS `Hinweis`
FROM feature_events AS f
JOIN feature_catalog AS c ON c.feature = f.feature
WHERE f.timestamp >= previous_start AND f.timestamp < week_end AND f.depth != 'visit' AND f.actor = 'person'
GROUP BY c.position, c.area, c.label
ORDER BY c.position
LIMIT 500
