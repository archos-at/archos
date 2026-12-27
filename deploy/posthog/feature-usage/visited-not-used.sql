-- Tile 5, "Besucht, nicht genutzt": per feature with an action to measure, people who opened its page and did nothing there.
SELECT
    c.label AS `Funktion`,
    countIf(p.visited AND NOT p.used) AS `Nur besucht`,
    countIf(p.visited) AS `Seitenbesucher`
FROM (
    SELECT feature, person, countIf(depth = 'visit') > 0 AS visited, countIf(depth != 'visit') > 0 AS used
    FROM feature_events
    WHERE timestamp > now() - INTERVAL 30 DAY AND person IS NOT NULL
    GROUP BY feature, person
) AS p
JOIN feature_catalog AS c ON c.feature = p.feature
WHERE c.has_use_signal
GROUP BY c.position, c.label
HAVING `Seitenbesucher` > 0
ORDER BY c.position
LIMIT 5000
