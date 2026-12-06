-- Tile 3, "Bereiche pro Woche": people who used something in each area, per week, 12 weeks.
SELECT
    toStartOfWeek(f.timestamp, 1) AS `Woche`,
    c.area AS `Bereich`,
    uniq(f.person) AS `Personen`
FROM feature_events AS f
JOIN feature_catalog AS c ON c.feature = f.feature
WHERE f.timestamp > toStartOfWeek(now(), 1) - INTERVAL 12 WEEK AND f.depth != 'visit' AND f.person IS NOT NULL
GROUP BY `Woche`, `Bereich`
ORDER BY `Woche`, `Bereich`
LIMIT 5000
